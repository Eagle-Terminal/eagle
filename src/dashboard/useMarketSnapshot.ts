import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Bar } from '../chart/barAggregation.ts';
import type { MetricValues } from '../metrics/inputs.ts';

export type DailyRow = { symbol: string; asOf: string; market: 'us' | 'crypto'; state: 'ready' | 'short' | 'missing' | 'gapped';
  bars: Bar[]; version: string | null; depth: number; metrics?: MetricValues };
type Reply = { schema: number; at: number; cutoff: { us: string; crypto: string }; rows: DailyRow[] };
type Snapshot = { rows: Record<string, DailyRow>; error: boolean; cutoff?: Reply['cutoff'] };
const empty: Snapshot = { rows: {}, error: false };
const requests = new Map<string, { consumers: number; controller: AbortController; pending: boolean; until: number; weight: number; promise: Promise<Snapshot> }>();
// Allow one full catalog snapshot without evicting it for a secondary panel.
const MAX_RETAINED_BARS = 900_000;
const TTL = 60_000;
const LIMIT = 64;
const LONG_WINDOW = 420;

export async function fetchDailySnapshot(symbols: readonly string[], metrics: readonly string[], at: number,
  fetcher: typeof fetch = fetch, metricSymbols: readonly string[] = symbols, signal?: AbortSignal, extended: readonly string[] = []): Promise<Snapshot> {
  const members = [...new Set(symbols)].sort();
  const requestedMetrics = new Set(metricSymbols);
  const groups = [{ symbols: members.filter(s => metrics.length && requestedMetrics.has(s)), ids: metrics },
    { symbols: members.filter(s => !metrics.length || !requestedMetrics.has(s)), ids: [] }];
  // The endpoint accepts at most 20,000 bars per request. Keep unrelated panels at 260 sessions.
  const longer = new Set(extended);
  const batches = groups.flatMap(group => [260, LONG_WINDOW].flatMap(bars => {
    const limit = Math.min(LIMIT, Math.floor(20_000 / bars));
    const selected = group.symbols.filter(symbol => longer.has(symbol) === (bars === LONG_WINDOW));
    return Array.from({ length: Math.ceil(selected.length / limit) }, (_, i) =>
      ({ symbols: selected.slice(i * limit, (i + 1) * limit), ids: group.ids, bars }));
  }));
  const rows: Record<string, DailyRow> = {};
  let cutoff: Reply['cutoff'] | undefined, error = false, conflict = false, i = 0;
  async function worker() {
    while (!signal?.aborted && !conflict && i < batches.length) {
      const { symbols: batch, ids, bars } = batches[i++];
      try {
        const response = await fetcher('/api/market-daily?' + new URLSearchParams({
          symbols: batch.join(','), at: String(at), bars: String(bars), metrics: ids.join(','), format: 'tuple',
        }), { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000) });
        if (!response.ok) throw new Error('Daily query failed');
        const result: Reply = await response.json();
        if (result.schema !== 1 || result.at !== at || !result.cutoff || !Array.isArray(result.rows) ||
          result.rows.length !== batch.length || new Set(result.rows.map(row => row.symbol)).size !== batch.length ||
          result.rows.some(row => !batch.includes(row.symbol) || row.asOf !== result.cutoff[row.market] ||
            !['ready', 'short', 'missing', 'gapped'].includes(row.state) || !Array.isArray(row.bars))) throw new Error('Invalid snapshot');
        if ('format' in result && result.format === 'tuple') {
          for (const row of result.rows) row.bars = row.bars.map(tuple => {
            if (!Array.isArray(tuple) || tuple.length !== 6 || !tuple.every(Number.isFinite)) throw new Error('Invalid OHLCV');
            const [time, open, high, low, close, volume] = tuple;
            return { time, open, high, low, close, volume };
          });
        }
        if (cutoff && (cutoff.us !== result.cutoff.us || cutoff.crypto !== result.cutoff.crypto)) { conflict = true; throw new Error('Cutoff changed'); }
        cutoff = result.cutoff;
        for (const row of result.rows) rows[row.symbol] = row;
      } catch { error = true; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, batches.length) }, worker));
  return conflict || signal?.aborted ? { rows: {}, error: true } : { rows, cutoff, error };
}

function load(key: string, symbols: string[], ids: string[], metricSymbols: string[], extended: string[], refresh: boolean) {
  const saved = requests.get(key);
  if (saved && (saved.pending || (!refresh && saved.until > Date.now()))) { requests.delete(key); requests.set(key, saved); return saved; }
  requests.delete(key);
  const weight = symbols.length * 260 + extended.length * (LONG_WINDOW - 260);
  while (requests.size && (requests.size >= 4 || weight + [...requests.values()].reduce((sum, entry) => sum + entry.weight, 0) > MAX_RETAINED_BARS))
    requests.delete(requests.keys().next().value!);
  const controller = new AbortController();
  const promise = fetchDailySnapshot(symbols, ids, Date.now(), fetch, metricSymbols, controller.signal, extended);
  const item = { consumers: 0, controller, pending: true, until: 0, weight, promise };
  requests.set(key, item);
  promise.then(() => { item.pending = false; item.until = Date.now() + TTL; });
  promise.then(result => { if (result.error && requests.get(key)?.promise === promise) requests.delete(key); });
  return item;
}

/** One bounded, closed-session collection per dashboard. Publish only after all batches settle. */
export function useMarketSnapshot(symbols: readonly string[], metricIds: readonly string[], metricSymbols: readonly string[] = symbols,
  extended: readonly string[] = []) {
  const key = JSON.stringify([[...new Set(symbols)].sort(), [...new Set(metricIds)].sort().slice(0, 64), [...new Set(metricSymbols)].sort(),
    [...new Set(extended)].sort()]);
  const [state, set] = useState<{ key: string; value: Snapshot }>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  useEffect(() => {
    const [members, ids, metricMembers, longer]: [string[], string[], string[], string[]] = JSON.parse(key);
    if (!members.length) return;
    let active = true;
    const item = load(key, members, ids, metricMembers, longer, attempt > 0);
    item.consumers++;
    void item.promise.then(value => { if (active) set({ key, value }); });
    return () => {
      active = false;
      item.consumers--;
      // Allow a sibling or a StrictMode remount to subscribe before cancelling the shared work.
      queueMicrotask(() => {
        if (item.consumers || !item.pending) return;
        if (requests.get(key) === item) requests.delete(key);
        item.controller.abort();
      });
    };
  }, [key, attempt]);
  const result = state?.key === key ? state.value : empty;
  return useMemo(() => {
    const bars: Record<string, Bar[]> = {}, metrics: Record<string, MetricValues> = {};
    for (const [symbol, row] of Object.entries(result.rows)) {
      if (row.state === 'ready' || row.state === 'short') { bars[symbol] = row.bars; metrics[symbol] = row.metrics ?? {}; }
    }
    const failedSymbols = state?.key === key ? (JSON.parse(key)[0] as string[]).filter(s => !bars[s]) : [];
    return { ...result, bars, metrics, failedSymbols, loading: state?.key !== key && symbols.length > 0, retry };
  }, [result, key, state?.key, symbols.length, retry]);
}
