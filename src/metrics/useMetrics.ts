import { metricSources } from './metricSources.ts';
import { delivered, observing } from '../monitor/delivery.ts';
import { type SourceId, type Health } from '../monitor/catalog.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { historyPilot, metricHistoryHead, useChartHistory } from '../chart/historyPilot.ts';
import { dailyRevision, observeDailyRevision, onDailyRevision } from '../chart/dailyRevision.ts';
import { watchFieldNames } from '../dashboard/watchFormula.ts';
import { useEffect, useMemo, useState } from 'react';
import type { Bar } from '../chart/barAggregation.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { watchAliases, watchMetricId } from './formulaKey.ts';
import type { AliasDemand, watchSummary } from './watchAliases.ts';
import { day, knownPeriods } from './inputs.ts';
import type { CompanyData } from '../dashboard/marketData.ts';
import { METRIC_DAILY_BARS } from './historyDepth.ts';
import type { FinancialPeriod, MetricInputs, MetricValues } from './inputs.ts';
import { financialResultsFromInputs } from './reportedResults.ts';

type Snapshot = {
  delivery?: Evidence;
  values: MetricValues; asOf: string;
  latestAnnual?: FinancialPeriod;
  // Keep the profile independent of the life of a Watchlist close. A new
  // quote or an invalidation can then update the row without reloading it.
  withClose?: (price: number | undefined) => MetricValues;
};

function companyDetails(input: Partial<MetricInputs>, cutoff: string): CompanyData {
  const profile = input.profile;
  const website = profile?.website;
  const funds = knownPeriods(input.ownership, cutoff, true).filter((row): row is FinancialPeriod & { fundCount: number } =>
    typeof row.fundCount === 'number' && Number.isSafeInteger(row.fundCount) && row.fundCount >= 0);
  return {
    history: typeof profile?.description === 'string' ? profile.description : undefined,
    ceo: typeof profile?.ceo === 'string' ? profile.ceo : undefined,
    websites: typeof website === 'string' ? [website] : undefined,
    fundCounts: Object.fromEntries(funds.slice(0, 5).map(row => [row.date, row.fundCount])),
  };
}

// A pending read has no benchmark yet. A settled read with no usable close has null.
type Benchmark = { latest?: Bar | null; page: Promise<{ bars?: Bar[] } | undefined> };
type Version = { revision: number; benchmark?: Bar | null };
const requests = new Map<string, { until: number; pending: Promise<Snapshot>; version: Version }>();
const profiles = new Map<string, { until: number; pending: Promise<Partial<MetricInputs> | undefined> }>();
const ttl = 5 * 60_000;
const tradingDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });
let fallbackSpy: { until: number; response: Benchmark['page'] } | undefined;

function initialHistory(symbol: string, interval: '1D' | '1m') {
  return historyPilot ? metricHistoryHead(symbol, interval).catch(() => undefined)
    : get('/api/chart-history', { symbol, interval });
}

function spyHistory() {
  if (historyPilot) return initialHistory('SPY', '1D');
  if (!fallbackSpy || fallbackSpy.until <= Date.now()) {
    fallbackSpy = { until: Date.now() + ttl, response: initialHistory('SPY', '1D') };
  }
  return fallbackSpy.response;
}

type Evidence = Partial<Record<SourceId, Health>>;
function reportEvidence(panel: string, signals: Evidence) {
  for (const source of Object.keys(signals) as SourceId[]) delivered(source, panel, signals[source]);
}
// Keep provenance separate from the metric inputs and from user-saved state.
const evidence = new WeakMap<object, Evidence>();
function observeProfile(data: object, tags?: string | null) {
  const sources: Evidence = {};
  for (const { source, state, dated } of metricSources(data, tags)) {
    sources[source] = dated || state === 'stale' ? state : 'partial';
  }
  evidence.set(data, sources);
}

async function get(path: string, params: Record<string, string>) {
  try {
    const response = await eagleFetch(path + '?' + new URLSearchParams(params), { signal: AbortSignal.timeout(45_000) });
    if (!response.ok) return;
    const body = await response.json();
    if (path === '/api/metric-inputs' && body && typeof body === 'object') {
      observeProfile(body, response.headers?.get?.('X-Eagle-Metric-Sources'));
    }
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
  const [state, setState] = useState<{ symbol: string; results: ReturnType<typeof financialResultsFromInputs> & { company: CompanyData }; delivery?: Evidence }>();
  useEffect(() => {
    if (!symbol) return;
    let active = true;
    void metricProfile(symbol).then(data => {
      if (!active || !data) return;
      const cutoff = new Date().toISOString().slice(0, 10);
      setState({ symbol, delivery: evidence.get(data), results: {
        ...financialResultsFromInputs(data, cutoff), company: companyDetails(data, cutoff),
      } });
    });
    return () => { active = false; };
  }, [symbol]);
  useEffect(() => {
    if (state?.symbol === symbol && state.delivery) reportEvidence('fundamentals', state.delivery);
  }, [symbol, state]);
  return state?.symbol === symbol ? state.results : undefined;
}

function barsFrom(payload: { bars?: Bar[] } | undefined): Bar[] | undefined {
  return Array.isArray(payload?.bars) ? payload.bars : undefined;
}

async function load(symbol: string, detailed: boolean, version: Version, spy?: Benchmark): Promise<Snapshot> {
  const ticker = historySymbolFor(symbol);
  const params = detailed && ticker ? { symbol: ticker, interval: '1D', before: String(Math.floor(Date.now() / 1000) + 86_400), bars: String(METRIC_DAILY_BARS) } : undefined;
  const [daily, benchmark, intraday, profile, live, { evaluateMetrics }] = await Promise.all([
    params ? get('/api/chart-history', params) : ticker ? initialHistory(ticker, '1D') : undefined,
    ticker && spy ? spy.page.then(data => {
      version.benchmark = barsFrom(data)?.at(-1) ?? null;
      if (ticker === 'SPY') version.revision = dailyRevision(ticker);
      return data;
    }) : undefined,
    detailed && ticker && !isCryptoSymbol(ticker) ? initialHistory(ticker, '1m') : undefined,
    metricProfile(symbol),
    detailed && ticker ? get('/api/chart-live', { symbols: ticker }) : undefined,
    import('./evaluate.ts'),
  ]);
  if (params && ticker && daily) {
    // Publish the version on this request before notifying subscribers. Their
    // refresh can join the request that supplied the adjusted bars.
    version.revision = daily.revision ?? 0;
    if (!observeDailyRevision(ticker, version.revision)) throw Error('Stale daily metric history.');
  }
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
  const delivery: Evidence = { ...(profile && evidence.get(profile)) };
  if (ticker) delivery[isCryptoSymbol(ticker) ? 'crypto' : 'stocks'] = latest ? 'ok' : 'partial';
  return { delivery, values: evaluateMetrics(inputs), latestAnnual: knownPeriods(inputs.annual, asOf, true)[0],
    asOf: latest ? day(latest.time) : asOf };
}

type AliasEntry = {
  delivery?: Evidence;
  asOf: string; summary: ReturnType<typeof watchSummary>;
  close?: { revision: number; pending: Promise<Bar | undefined> };
};
const summaries = new Map<string, { until: number; pending: Promise<AliasEntry> }>();
const maxSummaries = 5_000;
let aliasesModule: Promise<typeof import('./watchAliases.ts')> | undefined;
async function aliasSnapshot(symbol: string, demand: AliasDemand, projected: boolean): Promise<Snapshot> {
  const { watchSummary, needsDailyClose, watchAliasValues } = await (aliasesModule ??= import('./watchAliases.ts'));
  let cached = summaries.get(symbol);
  if (!cached || cached.until <= Date.now()) {
    if (cached) summaries.delete(symbol);
    if (summaries.size >= maxSummaries) summaries.delete(summaries.keys().next().value!);
    const asOf = tradingDay.format(new Date());
    const pending = metricProfile(symbol).then(data => ({ asOf, delivery: data && evidence.get(data), summary: watchSummary({ ...data, symbol, asOf }) }));
    cached = { until: Date.now() + ttl, pending };
    summaries.set(symbol, cached);
  }
  const item = await cached.pending;
  if (projected) {
    // Missing/expired rows must never fall back to a price embedded in an old profile.
    const summary = { ...item.summary, price: undefined };
    let values: MetricValues | undefined;
    const withClose = (close?: number) => close === undefined
      ? values ??= watchAliasValues(summary) : watchAliasValues(summary, close);
    return { delivery: item.delivery, asOf: item.asOf, get values() { return withClose(); }, withClose };
  }
  const ticker = needsDailyClose(item.summary, demand) ? historySymbolFor(symbol) : undefined;
  if (ticker && item.close?.revision !== dailyRevision(ticker)) {
    const pending = get('/api/chart-history', { symbol: ticker, interval: '1D', bars: '1',
      before: String(Math.floor(Date.now() / 1000) + 86_400) }).then(response => {
        if (!response || item.close?.pending !== pending) return;
        const revision = response.revision ?? 0;
        if (revision < dailyRevision(ticker)) return;
        item.close.revision = revision;
        if (!observeDailyRevision(ticker, revision)) return;
        return barsFrom(response)?.at(-1);
      });
    item.close = { revision: dailyRevision(ticker), pending };
  }
  const latest = ticker ? await item.close?.pending : undefined;
  const summary = ticker && !latest ? { ...item.summary, price: undefined } : item.summary;
  return { delivery: item.delivery, values: watchAliasValues(summary, latest?.close), asOf: latest ? day(latest.time) : item.asOf };
}

function getSnapshot(symbol: string, detailed: boolean | AliasDemand, projected: boolean, spy?: Benchmark) {
  const ticker = historySymbolFor(symbol);
  const revision = ticker ? dailyRevision(ticker) : 0;
  const key = symbol + (detailed ? ':full' : ':list');
  const entry = projected && typeof detailed === 'string' ? undefined : requests.get(key);
  if (entry && entry.until > Date.now() && entry.version.revision === revision &&
    (spy?.latest === undefined || entry.version.benchmark === undefined || entry.version.benchmark === spy.latest)) return entry.pending;
  if (typeof detailed === 'string') {
    return aliasSnapshot(symbol, detailed, projected).catch(() => {
      summaries.delete(symbol);
      return { values: {}, asOf: '' };
    });
  }
  if (requests.size >= 300) requests.delete(requests.keys().next().value!);
  const version: Version = { revision };
  const pending = load(symbol, detailed, version, spy).catch(() => {
    if (requests.get(key)?.pending === pending) requests.delete(key);
    return { values: {}, asOf: '' };
  });
  requests.set(key, { until: Date.now() + ttl, pending, version });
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

export function useMetricSnapshots(symbols: readonly string[], detailed: boolean | AliasDemand = false, projected = false, panel?: string) {
  const list = symbols.join(',');
  // Follow the same expiry, recovery and adjustment notifications as the chart.
  // An older page prepended to the series leaves its last bar unchanged.
  const needsSpy = typeof detailed === 'boolean' && symbols.some(historySymbolFor);
  const spy = useChartHistory(needsSpy && historyPilot ? 'SPY' : undefined, '1D');
  const latest = needsSpy && historyPilot ? (spy.incomplete ? null : spy.bars?.at(-1) ?? null) : undefined;
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!list) return;
    const tracked = new Set(list.split(',').map(historySymbolFor));
    return onDailyRevision(symbol => {
      if (tracked.has(symbol)) refresh(value => value + 1);
    });
  }, [list]);
  const key = revision + ':' + detailed + ':' + projected + ':' + list;
  const [state, set] = useState<{ key: string; latest?: Bar | null; snapshots: Record<string, Snapshot> }>();
  useEffect(() => {
    if (!list) return;
    const tickers = list.split(',');
    // Share failures as well as successes across batches. A later mount can
    // retry through the chart without a second five-minute negative cache.
    const benchmark = needsSpy ? { latest, page: spy.error ? Promise.resolve(undefined) : spyHistory() } : undefined;
    let active = true;
    async function populate() {
      const results: Record<string, Snapshot> = {};
      let rendered = 0;
      for (let start = 0; active && start < tickers.length; start += 3) {
        const batch = tickers.slice(start, start + 3);
        const responses = await Promise.all(batch.map(ticker => getSnapshot(ticker, detailed, projected, benchmark)));
        if (!active) return;
        for (const [i, ticker] of batch.entries()) results[ticker] = responses[i];
        // Avoid copying and rendering the entire Screener after every three cached symbols.
        if (!start || start + batch.length === tickers.length || Date.now() - rendered >= 100) {
          rendered = Date.now();
          set({ key, latest, snapshots: { ...results } });
        }
      }
    }
    void populate();
    return () => { active = false; };
  }, [key, list, detailed, projected, needsSpy, latest, spy.error]);
  useEffect(() => {
    if (!panel || !observing() || state?.key !== key || state.latest !== latest) return;
    for (const snapshot of Object.values(state.snapshots)) {
      if (snapshot.delivery) reportEvidence(panel, snapshot.delivery);
    }
  }, [panel, state, key, latest]);
  return useMemo(() => state?.key === key && state.latest === latest ? state.snapshots : {}, [state, key, latest]);
}
