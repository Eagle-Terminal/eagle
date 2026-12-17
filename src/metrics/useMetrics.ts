import { useEffect, useMemo, useState } from 'react';
import type { Bar } from '../chart/barAggregation.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { metricIdFromFormula } from './formulaKey.ts';
import { day } from './inputs.ts';
import type { MetricInputs, MetricValues } from './inputs.ts';
import { financialResultsFromInputs } from './reportedResults.ts';

type Snapshot = { values: MetricValues; asOf: string };
const requests = new Map<string, { until: number; pending: Promise<Snapshot> }>();
const profiles = new Map<string, { until: number; pending: Promise<Partial<MetricInputs> | undefined> }>();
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

export function metricProfile(symbol: string, asOf?: string) {
  const key = symbol + '|' + (asOf ?? 'latest');
  const cached = profiles.get(key);
  if (cached && cached.until > Date.now()) return cached.pending;
  if (profiles.size >= 300) profiles.delete(profiles.keys().next().value!);
  const pending = get('/api/metric-inputs', { symbol, ...(asOf ? { asOf } : {}) }) as Promise<Partial<MetricInputs> | undefined>;
  profiles.set(key, { until: Date.now() + ttl, pending });
  return pending;
}

export function useFinancialResults(symbol: string | null) {
  const [state, setState] = useState<{ symbol: string; results: ReturnType<typeof financialResultsFromInputs> }>();
  useEffect(() => {
    if (!symbol) return;
    let active = true;
    void metricProfile(symbol).then(data => {
      if (active && data) setState({ symbol, results: financialResultsFromInputs(data, new Date().toISOString().slice(0, 10)) });
    });
    return () => { active = false; };
  }, [symbol]);
  return state?.symbol === symbol ? state.results : undefined;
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
    metricProfile(symbol),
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

type ClosedDailyInput = { symbol: string; asOf: string; bars: readonly Bar[]; version: string | null };
const screenRequests = new Map<string, { until: number; pending: Promise<MetricValues> }>();
type Observation = Partial<MetricInputs> & { observation?: { version: string } };
export async function researchBatch(symbols: string[], asOf: string, fetcher: typeof fetch = fetch): Promise<Record<string, Observation>> {
  if (!symbols.length) return {};
  try {
    const response = await fetcher('/api/metric-inputs?' + new URLSearchParams({ symbols: symbols.join(','), asOf }),
      { signal: AbortSignal.timeout(25000) });
    if (response.status === 413 && symbols.length > 1) {
      const mid = Math.ceil(symbols.length / 2);
      return { ...await researchBatch(symbols.slice(0, mid), asOf, fetcher), ...await researchBatch(symbols.slice(mid), asOf, fetcher) };
    }
    if (!response.ok) return {};
    const data = await response.json();
    if (data.asOf !== asOf || !data.rows) return {};
    return Object.fromEntries(symbols.flatMap(s => data.rows[s]?.observation?.version && data.rows[s].observation.cut === asOf ? [[s, data.rows[s]]] : []));
  } catch { return {}; }
}
function screenSnapshot(symbol: string, ids: readonly string[], input: ClosedDailyInput, benchmark: ClosedDailyInput | undefined, source?: Observation) {
  const key = JSON.stringify([symbol, ids, input.asOf, input.version, benchmark?.version, source?.observation?.version]);
  const cached = screenRequests.get(key);
  if (cached && cached.until > Date.now()) return cached.pending;
  if (screenRequests.size >= 300) screenRequests.delete(screenRequests.keys().next().value!);
  const pending = import('./evaluate.ts').then(({ createMetricEvaluator }) => {
    const evaluate = createMetricEvaluator({ ...source, symbol, bars: input.bars, asOf: input.asOf,
      benchmark: benchmark?.asOf === input.asOf ? benchmark.bars : undefined,
      profile: { ...source?.profile, benchmarkId: 'SPY', regularClosed: true, livePrice: undefined },
      intraday: undefined, universe: undefined });
    return Object.fromEntries(ids.flatMap(id => {
      const value = evaluate(id);
      return value === undefined ? [] : [[id, value]];
    }));
  }).catch(() => { screenRequests.delete(key); return {}; });
  screenRequests.set(key, { until: Date.now() + ttl, pending });
  return pending;
}

/** Additional catalog fields use the very same closed bars and cutoff as the dashboard.
 * Only requested non-price inputs call the profile provider; intraday views retain the detailed chart path. */
export function useDailyMetricDetails(symbols: readonly string[], ids: readonly string[],
  inputs: Readonly<Record<string, ClosedDailyInput>>, profile: boolean) {
  const members = symbols.filter(symbol => {
    const key = historySymbolFor(symbol);
    return key && inputs[key]?.version && inputs[key].bars.length;
  });
  const key = JSON.stringify([ids, profile, members.map(symbol => [symbol, inputs[historySymbolFor(symbol)!].version]), inputs.SPY?.version]);
  const [state, set] = useState<{ key: string; values: Record<string, MetricValues> }>();
  useEffect(() => {
    if (!ids.length || !members.length) return;
    let active = true;
    const values: Record<string, MetricValues> = {};
    const groups = new Map<string, string[]>();
    for (const ticker of members) {
      const asOf = inputs[historySymbolFor(ticker)!].asOf;
      if (!groups.has(asOf)) groups.set(asOf, []);
      groups.get(asOf)!.push(ticker);
    }
    const batches = [...groups].flatMap(([asOf, list]) => Array.from({ length: Math.ceil(list.length / 32) },
      (_, i) => ({ asOf, symbols: list.slice(i * 32, i * 32 + 32) })));
    let next = 0;
    async function worker() {
      while (active && next < batches.length) {
        const { asOf, symbols } = batches[next++];
        const observations = profile ? await researchBatch(symbols, asOf) : {};
        for (const symbol of symbols) {
          if (!active) return;
          values[symbol] = await screenSnapshot(symbol, ids, inputs[historySymbolFor(symbol)!], inputs.SPY, observations[symbol]);
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, members.length) }, worker)).then(() => {
      if (active) set({ key, values });
    });
    return () => { active = false; };
  }, [key, inputs]);
  return useMemo(() => state?.key === key ? state.values : {}, [state, key]);
}