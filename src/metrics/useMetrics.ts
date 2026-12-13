import { useEffect, useMemo, useState } from 'react';
import type { Bar } from '../chart/barAggregation.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { metricIdFromFormula } from './formulaKey.ts';
import { day } from './inputs.ts';
import type { MetricInputs, MetricValues } from './inputs.ts';

type Snapshot = { values: MetricValues; asOf: string };
const requests = new Map<string, { until: number; pending: Promise<Snapshot> }>();
const ttl = 5 * 60_000;
let spy: { until: number; response: Promise<unknown> } | undefined;

function spyHistory() {
  if (!spy || spy.until < Date.now()) {
    spy = { until: Date.now() + ttl, response: get('/api/chart-history', { symbol: 'SPY', interval: '1D' }) };
  }
  return spy.response as Promise<{ bars?: Bar[] } | undefined>;
}

async function get(path: string, params: Record<string, string>) {
  try {
    const response = await fetch(path + '?' + new URLSearchParams(params), { signal: AbortSignal.timeout(45_000) });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

function barsFrom(payload: { bars?: Bar[] } | undefined): Bar[] | undefined {
  return Array.isArray(payload?.bars) ? payload.bars : undefined;
}

async function load(symbol: string, detailed: boolean): Promise<Snapshot> {
  const ticker = historySymbolFor(symbol);
  const params = detailed && ticker ? { symbol: ticker, interval: '1D', before: String(Math.floor(Date.now() / 1000) + 86_400), bars: '1600' } : undefined;
  const [daily, benchmark, intraday, profile, live, { evaluateMetrics }] = await Promise.all([
    ticker ? get('/api/chart-history', params ?? { symbol: ticker, interval: '1D' }) : undefined,
    ticker ? spyHistory() : undefined,
    detailed && ticker && !isCryptoSymbol(ticker) ? get('/api/chart-history', { symbol: ticker, interval: '1m' }) : undefined,
    get('/api/metric-inputs', { symbol }) as Promise<Partial<MetricInputs> | undefined>,
    detailed && ticker ? get('/api/chart-live', { symbols: ticker }) : undefined,
    import('./evaluate.ts'),
  ]);
  const bars = barsFrom(daily);
  const asOf = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(new Date());
  const latest = bars?.at(-1);
  const sessionBars = ticker ? barsFrom(live?.symbols?.[ticker]) : undefined;
  const intradayByTime = new Map((barsFrom(intraday) ?? []).map(bar => [bar.time, bar]));
  for (const bar of sessionBars ?? []) intradayByTime.set(bar.time, bar);
  const inputs: MetricInputs = { ...profile, symbol, asOf, bars,
    profile: { ...profile?.profile, benchmarkId: profile?.benchmark?.length ? profile.profile?.benchmarkId : 'SPY',
      regularClosed: profile?.profile?.regularClosed ?? (latest ? day(latest.time) === asOf : undefined),
      livePrice: sessionBars?.at(-1)?.close ?? profile?.profile?.livePrice },
    intraday: [...intradayByTime.values()].sort((a, b) => a.time - b.time),
    benchmark: profile?.benchmark ?? barsFrom(benchmark),
  };
  return { values: evaluateMetrics(inputs), asOf: latest ? day(latest.time) : asOf };
}

function getSnapshot(symbol: string, detailed: boolean) {
  const key = symbol + (detailed ? ':full' : ':list');
  const entry = requests.get(key);
  if (entry && entry.until > Date.now()) return entry.pending;
  if (requests.size >= 300) requests.delete(requests.keys().next().value!);
  const pending = load(symbol, detailed).catch(() => {
    requests.delete(key);
    return { values: {}, asOf: '' };
  });
  requests.set(key, { until: Date.now() + ttl, pending });
  return pending;
}

export function formulaUsesCatalog(formula: string | undefined, custom?: Record<string, string>, visited = new Set<string>()): boolean {
  if (visited.size >= 20) return false;
  for (const token of formula?.toUpperCase().match(/[A-Z_][A-Z_\d]*/g) ?? []) {
    if (custom && Object.hasOwn(custom, token) && !visited.has(token)) {
      visited.add(token);
      if (formulaUsesCatalog(custom[token], custom, visited)) return true;
      visited.delete(token);
    } else if (metricIdFromFormula(token)) {
      return true;
    }
  }
  return false;
}

export function useMetricSnapshots(symbols: readonly string[], detailed = false) {
  const key = symbols.join(',');
  const [state, set] = useState<{ key: string; snapshots: Record<string, Snapshot> }>({ key: '', snapshots: {} });
  useEffect(() => {
    if (!key) return;
    const tickers = key.split(',');
    let active = true;
    async function populate() {
      const results: Record<string, Snapshot> = {};
      while (active && tickers.length) {
        const batch = tickers.splice(0, 3);
        const responses = await Promise.all(batch.map(ticker => getSnapshot(ticker, detailed)));
        if (!active) return;
        for (const [i, ticker] of batch.entries()) results[ticker] = responses[i];
        set({ key, snapshots: { ...results } });
      }
    }
    void populate();
    return () => { active = false; };
  }, [key, detailed]);
  return useMemo(() => state.key === key ? state.snapshots : {}, [state, key]);
}
