import { historyPilot, metricHistoryHead } from '../chart/historyPilot.ts';
import { observeDailyRevision, onDailyRevision } from '../chart/dailyRevision.ts';
import { watchFieldNames } from '../dashboard/watchFormula.ts';
import { useEffect, useMemo, useState } from 'react';
import type { Bar } from '../chart/barAggregation.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { watchAliases, watchMetricId } from './formulaKey.ts';
import type { AliasDemand, watchSummary } from './watchAliases.ts';
import { day } from './inputs.ts';
import { METRIC_DAILY_BARS } from './historyDepth.ts';
import type { MetricInputs, MetricValues } from './inputs.ts';
import { financialResultsFromInputs } from './reportedResults.ts';

type Snapshot = {
  values: MetricValues; asOf: string;
  // Keep the profile independent of the life of a Watchlist close. A new
  // quote or an invalidation can then update the row without reloading it.
  withClose?: (price: number | undefined) => MetricValues;
};
const requests = new Map<string, { until: number; pending: Promise<Snapshot> }>();
const profiles = new Map<string, { until: number; pending: Promise<Partial<MetricInputs> | undefined> }>();
const ttl = 5 * 60_000;
const tradingDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });
let spy: { until: number; response: Promise<unknown> } | undefined;

function initialHistory(symbol: string, interval: '1D' | '1m') {
  return historyPilot ? metricHistoryHead(symbol, interval).catch(() => undefined)
    : get('/api/chart-history', { symbol, interval });
}

function spyHistory() {
  if (!spy || spy.until < Date.now()) {
    spy = { until: Date.now() + ttl, response: initialHistory('SPY', '1D') };
  }
  return spy.response as Promise<{ bars?: Bar[] } | undefined>;
}

async function get(path: string, params: Record<string, string>) {
  try {
    const response = await fetch(path + '?' + new URLSearchParams(params), { signal: AbortSignal.timeout(45_000) });
    if (!response.ok) return;
    const body = await response.json();
    // The snapshots here ask for the newest daily window, unlike a chart
    // scroll. A successful range response may still end before the session.
    if (path === '/api/chart-history' && params.interval === '1D' &&
      (body?.complete === false || body?.stale || response.headers.get('X-Eagle-History-Cache') === 'stale' ||
        response.headers.get('X-Eagle-History-TTL') === '0' ||
        (body?.session && body.bars?.at(-1)?.time !== Date.parse(body.session) / 1000))) return;
    return body;
  } catch {
    return undefined;
  }
}

function metricProfile(symbol: string) {
  const cached = profiles.get(symbol);
  if (cached && cached.until > Date.now()) return cached.pending;
  if (profiles.size >= 300) profiles.delete(profiles.keys().next().value!);
  const pending = get('/api/metric-inputs', { symbol }) as Promise<Partial<MetricInputs> | undefined>;
  profiles.set(symbol, { until: Date.now() + ttl, pending });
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
  const params = detailed && ticker ? { symbol: ticker, interval: '1D', before: String(Math.floor(Date.now() / 1000) + 86_400), bars: String(METRIC_DAILY_BARS) } : undefined;
  const [daily, benchmark, intraday, profile, live, { evaluateMetrics }] = await Promise.all([
    params ? get('/api/chart-history', params) : ticker ? initialHistory(ticker, '1D') : undefined,
    ticker ? spyHistory() : undefined,
    detailed && ticker && !isCryptoSymbol(ticker) ? initialHistory(ticker, '1m') : undefined,
    metricProfile(symbol),
    detailed && ticker ? get('/api/chart-live', { symbols: ticker }) : undefined,
    import('./evaluate.ts'),
  ]);
  if (params && ticker && daily && !observeDailyRevision(ticker, daily.revision ?? 0)) throw Error('Stale daily metric history.');
  const bars = barsFrom(daily);
  const asOf = tradingDay.format(new Date());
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

type AliasEntry = { asOf: string; summary: ReturnType<typeof watchSummary>; close?: Promise<Bar | undefined> };
const summaries = new Map<string, { until: number; pending: Promise<AliasEntry> }>();
const maxSummaries = 5_000;
onDailyRevision(symbol => {
  if (symbol === 'SPY') {
    spy = undefined;
    requests.clear(); // SPY is the shared benchmark for relative metrics.
  }
  for (const key of requests.keys()) {
    if (historySymbolFor(key.split(':')[0]) === symbol) requests.delete(key);
  }
  for (const ticker of summaries.keys()) if (historySymbolFor(ticker) === symbol) summaries.delete(ticker);
});
let aliasesModule: Promise<typeof import('./watchAliases.ts')> | undefined;
async function aliasSnapshot(symbol: string, demand: AliasDemand, projected: boolean): Promise<Snapshot> {
  const { watchSummary, needsDailyClose, watchAliasValues } = await (aliasesModule ??= import('./watchAliases.ts'));
  let cached = summaries.get(symbol);
  if (!cached || cached.until <= Date.now()) {
    if (cached) summaries.delete(symbol);
    if (summaries.size >= maxSummaries) summaries.delete(summaries.keys().next().value!);
    const asOf = tradingDay.format(new Date());
    const pending = metricProfile(symbol).then(data => ({ asOf, summary: watchSummary({ ...data, symbol, asOf }) }));
    cached = { until: Date.now() + ttl, pending };
    summaries.set(symbol, cached);
  }
  const item = await cached.pending;
  if (projected) {
    // Missing/expired rows must never fall back to a price embedded in an old profile.
    const summary = { ...item.summary, price: undefined };
    return { asOf: item.asOf, values: watchAliasValues(summary),
      withClose: close => watchAliasValues(summary, close) };
  }
  const ticker = needsDailyClose(item.summary, demand) ? historySymbolFor(symbol) : undefined;
  if (ticker) {
    item.close ??= get('/api/chart-history', { symbol: ticker, interval: '1D', bars: '1',
      before: String(Math.floor(Date.now() / 1000) + 86_400) }).then(response => {
        if (!response || !observeDailyRevision(ticker, response.revision ?? 0)) return;
        return barsFrom(response)?.at(-1);
      });
  }
  const latest = ticker ? await item.close : undefined;
  const summary = ticker && !latest ? { ...item.summary, price: undefined } : item.summary;
  return { values: watchAliasValues(summary, latest?.close), asOf: latest ? day(latest.time) : item.asOf };
}

function getSnapshot(symbol: string, detailed: boolean | AliasDemand, projected: boolean) {
  if (typeof detailed === 'string') {
    const full = requests.get(symbol + ':full');
    if (!projected && full && full.until > Date.now()) return full.pending;
    return aliasSnapshot(symbol, detailed, projected).catch(() => {
      summaries.delete(symbol);
      return { values: {}, asOf: '' };
    });
  }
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

export function catalogDemand(formulas: readonly (string | undefined)[], custom?: Record<string, string>, projected = false): boolean | AliasDemand {
  // Several saved studies can share the same inputs. Visit each formula once,
  // including when looking at an old workspace with circular references.
  const pending = formulas.filter((formula): formula is string => !!formula);
  const visited = new Set<string>();
  const ids = new Set<string>();
  while (pending.length) {
    const expression = pending.pop()!.replace(/^metric:/i, '');
    for (const token of watchFieldNames(expression)) {
      if (visited.has(token)) continue;
      visited.add(token);
      if (custom && Object.hasOwn(custom, token)) pending.push(custom[token]);
      else {
        const id = watchMetricId(token);
        if (id) ids.add(id);
      }
    }
  }
  if (!ids.size) return false;
  for (const id of ids) {
    if (projected && id === 'LAB-10103') continue;
    if (!Object.values(watchAliases).some(known => known === id)) return true;
  }
  const cap = ids.has(watchAliases.MARKET_CAP);
  const dividends = ids.has(watchAliases.DIVIDEND_YIELD);
  return cap && dividends ? 'both' : cap ? 'capitalization' : dividends ? 'dividends' : 'profile';
}

export function formulaUsesCatalog(formula: string | undefined, custom?: Record<string, string>): boolean {
  return !!catalogDemand([formula], custom);
}

export function useMetricSnapshots(symbols: readonly string[], detailed: boolean | AliasDemand = false, projected = false) {
  const list = symbols.join(',');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!list) return;
    const tracked = new Set(list.split(',').map(historySymbolFor));
    return onDailyRevision(symbol => {
      if (tracked.has(symbol) || (symbol === 'SPY' && typeof detailed === 'boolean')) refresh(value => value + 1);
    });
  }, [list, detailed]);
  const key = revision + ':' + detailed + ':' + projected + ':' + list;
  const [state, set] = useState<{ key: string; snapshots: Record<string, Snapshot> }>({ key: '', snapshots: {} });
  useEffect(() => {
    if (!list) return;
    const tickers = list.split(',');
    let active = true;
    async function populate() {
      const results: Record<string, Snapshot> = {};
      let rendered = 0;
      for (let start = 0; active && start < tickers.length; start += 3) {
        const batch = tickers.slice(start, start + 3);
        const responses = await Promise.all(batch.map(ticker => getSnapshot(ticker, detailed, projected)));
        if (!active) return;
        for (const [i, ticker] of batch.entries()) results[ticker] = responses[i];
        // Avoid copying and rendering the entire Screener after every three cached symbols.
        if (!start || start + batch.length === tickers.length || Date.now() - rendered >= 100) {
          rendered = Date.now();
          set({ key, snapshots: { ...results } });
        }
      }
    }
    void populate();
    return () => { active = false; };
  }, [key, list, detailed, projected]);
  return useMemo(() => state.key === key ? state.snapshots : {}, [state, key]);
}
