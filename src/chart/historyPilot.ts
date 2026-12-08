import { useEffect, useMemo, useRef, useState } from 'react';
import { barsForTimeframe, nextTimeframeStart } from './demoBars.ts';
import type { Bar } from './demoBars.ts';
import type { HistoryNeed } from './chartView.ts';
import { HISTORY_INITIAL_BARS, HISTORY_SEARCH, HISTORY_SYMBOLS, historyIntervalOf, historyIntervalsFor, historySymbolFor,
  historyTimeframesFor, isHistorySeries, isHistorySymbol } from './historyUniverse.ts';
import type { HistoryInterval, HistoryTimeframe } from './historyUniverse.ts';

export const historyPilot = import.meta.env?.EAGLE_HISTORY_PILOT === true;
export const historySymbols = HISTORY_SYMBOLS;
export { HISTORY_SEARCH as historySearch };
export { historyIntervalOf, historyIntervalsFor, historySymbolFor, historyTimeframesFor, isHistorySeries, isHistorySymbol };
export type { HistoryTimeframe };
/** A symbol of the history universe (HISTORY_SYMBOLS); about two thousand, so it is not a union of literals. */
export type HistorySymbol = string;
export type { HistoryInterval };
type SeriesKey = `${HistorySymbol}|${HistoryInterval}`;

/**
 * A stretch of one series with no bar missing in [from, to): `from` is -Infinity where the history starts and `to` is
 * Infinity for the stretch that ends at the newest bar (the head, renewed when a new session closes).
 */
export type Segment = { from: number; to: number; bars: Bar[] };
/** What the cache lacks for a need: the head of the series, or up to `bars` bars before `before` (and after `after`). */
export type RangeRequest = { before: number; bars: number; after?: number };
export type HistoryPlan = { segment?: Segment; request?: 'head' | RangeRequest; limited: boolean };

// Series kept in the browser: the 17 pilot assets in 1D and 1h, measured against 24 on 03/12/2026; with the catalog,
// any 34 series. Past it, the least recently used series go first; a series shown by a mounted chart is never removed.
const DEFAULT_MAX_SERIES = 34;
const DEFAULT_MAX_BARS = 25_000;
const MAX_ANSWERED_RANGES = 64;
const MAX_REQUEST_BARS = 5000; // MAX_RANGE_BARS of the service
const PREFETCH = { '1D': { threshold: 60, reserve: 160 }, '1h': { threshold: 45, reserve: 120 } } as const;
let maxSeries = DEFAULT_MAX_SERIES;
let maxBars = DEFAULT_MAX_BARS;
// `revision`: the service's adjustment revision of the bars held (when it stores history); bars of two revisions never meet.
type CachedSeries = { expiresAt: number; segments: Segment[]; answered: Set<string>; revision?: number };
// From the least to the most recently used. `expiresAt` applies to the head; older stretches belong to closed sessions.
const series = new Map<SeriesKey, CachedSeries>();
const inFlight = new Map<string, Promise<void>>();
// Charts showing a series, told when any of them loads part of it (for example after a Retry).
const listeners = new Map<SeriesKey, Map<() => void, () => HistoryNeed | undefined>>();
let fetches = 0;
let evictions = 0;
let receivedBars = 0;
let revisionResets = 0;
// Requests of this page, newest last: for the measurements of what was fetched and what came from the cache.
const log: { series: string; request: string; received: number; ms: number }[] = [];
export const emptyBars: Bar[] = [];

const keyOf = (symbol: HistorySymbol, interval: HistoryInterval): SeriesKey => `${symbol}|${interval}`;
const head = (segments: readonly Segment[]) => segments.find(segment => segment.to === Infinity);
const fresh = (key: SeriesKey) => (series.get(key)?.expiresAt ?? 0) > Date.now() && !!head(series.get(key)!.segments);

/** Bars at or before `time`. */
function countUntil(bars: readonly Bar[], time: number) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function coversStudyWindow(bars: readonly Bar[], auxiliary: readonly Bar[] | undefined, need: HistoryNeed, daily = false) {
  const end = need.end === null ? bars.length : countUntil(bars, need.end);
  const first = bars[Math.max(0, end - Math.ceil(need.bars))];
  const last = bars[end - 1];
  if (!last || !first || !auxiliary?.length) return false;
  const start = daily ? Math.floor(first.time / 86400) * 86400 : first.time;
  const stop = daily ? Math.floor(last.time / 86400) * 86400 : last.time;
  return auxiliary[0].time <= start && auxiliary.at(-1)!.time >= stop;
}

/** Adds a stretch, joining it with every stretch it overlaps or touches; on the same time the added bar wins. */
export function mergeSegment(segments: readonly Segment[], added: Segment): Segment[] {
  let merged = added;
  const rest: Segment[] = [];
  for (const segment of segments) {
    if (segment.to < merged.from || merged.to < segment.from) {
      rest.push(segment);
      continue;
    }
    const byTime = new Map(segment.bars.map(bar => [bar.time, bar]));
    for (const bar of merged.bars) byTime.set(bar.time, bar);
    merged = { from: Math.min(segment.from, merged.from), to: Math.max(segment.to, merged.to),
      bars: [...byTime.values()].sort((a, b) => a.time - b.time) };
  }
  return [...rest, merged].sort((a, b) => a.from - b.from);
}

/**
 * The stretch that shows a need and what is still missing for it. The need ends at the newest bar (`end` null) or at
 * a date; the bars before it come from the stretch that holds that date, and only the missing older ones are asked
 * for, up to the next stretch the cache already holds (`after`). `limited`: the history starts before the need is met.
 */
export function planHistory(segments: readonly Segment[], need: HistoryNeed, headFresh = true,
  isAnswered: (request: RangeRequest) => boolean = () => false): HistoryPlan {
  const wanted = Math.max(1, Math.ceil(need.bars));
  const end = need.end;
  const containing = end === null ? head(segments) : segments.find(segment => segment.from <= end && end < segment.to);
  const previous = (time: number) => segments.filter(segment => segment.to <= time).at(-1);
  const range = (request: RangeRequest, segment: Segment | undefined, limited: boolean): HistoryPlan =>
    isAnswered(request) ? { segment, limited } : { segment, request, limited: false };
  if (!containing) {
    if (end === null) return { request: 'head', limited: false };
    // A date past the closed sessions: once answered, the stretch before it is what there is.
    return range({ before: end + 1, bars: Math.min(MAX_REQUEST_BARS, wanted), after: previous(end)?.bars.at(-1)?.time },
      previous(end), false);
  }
  const have = end === null ? containing.bars.length : countUntil(containing.bars, end);
  const renew = end === null && !headFresh ? 'head' as const : undefined;
  if (have >= wanted) return { segment: containing, request: renew, limited: false };
  if (containing.from === -Infinity) return { segment: containing, request: renew, limited: true };
  const before = containing.bars[0]?.time ?? containing.from;
  return range({ before, bars: Math.min(MAX_REQUEST_BARS, wanted - have), after: previous(before)?.bars.at(-1)?.time }, containing, true);
}

function remember(key: SeriesKey, value: CachedSeries) {
  series.delete(key);
  series.set(key, value);
}

function barCount(segments: readonly Segment[]) {
  return segments.reduce((sum, segment) => sum + segment.bars.length, 0);
}

function retainedBars() {
  return [...series.values()].reduce((sum, entry) => sum + barCount(entry.segments), 0);
}

function protectedSegments(key: SeriesKey, entry: CachedSeries) {
  let retained: Segment[] = [];
  for (const getNeed of listeners.get(key)?.values() ?? []) {
    const need = getNeed();
    if (!need) continue;
    const { segment } = planHistory(entry.segments, need, fresh(key), request => entry.answered.has(requestId(key, request)));
    if (!segment) continue;
    const end = need.end === null ? segment.bars.length : countUntil(segment.bars, need.end);
    // Keep the normal opening window for a live view, including when a new panel has yet to measure its plot.
    const initial = key.endsWith('|1D') ? HISTORY_INITIAL_BARS['1D'] : HISTORY_INITIAL_BARS['1h'];
    const start = Math.max(0, end - Math.max(Math.ceil(need.bars), need.end === null ? initial : 0));
    if (start === 0 && end === segment.bars.length) {
      retained = mergeSegment(retained, segment);
    } else if (end > start) {
      const bars = segment.bars.slice(start, end);
      retained = mergeSegment(retained, { from: start === 0 ? segment.from : bars[0].time,
        to: end === segment.bars.length ? segment.to : need.end! + 1, bars });
    }
  }
  return retained;
}

function evict() {
  let total = retainedBars();
  for (const [key, entry] of series) {
    if (series.size <= maxSeries && total <= maxBars) return;
    if (listeners.get(key)?.size) continue;
    series.delete(key);
    total -= barCount(entry.segments);
    evictions++;
  }
  // Mounted charts keep their visible windows and warm-up. Only that live demand can exceed the cache budget.
  for (const [key, entry] of series) {
    if (total <= maxBars) return;
    const segments = protectedSegments(key, entry);
    const removed = barCount(entry.segments) - barCount(segments);
    if (removed <= 0) continue;
    series.set(key, { ...entry, segments, answered: new Set() });
    total -= removed;
    evictions++;
    listeners.get(key)?.forEach((_, receive) => receive());
  }
}

const requestId = (key: SeriesKey, request: 'head' | RangeRequest) => request === 'head' ? key :
  `${key}|${request.before}|${request.after ?? ''}|${request.bars}`;

function load(key: SeriesKey, request: 'head' | RangeRequest): Promise<void> {
  const id = requestId(key, request);
  // Two views approaching the same boundary can use the same page. Re-plan any remaining bars once it arrives.
  const pendingId = request === 'head' ? id : requestId(key, { ...request, bars: 0 });
  const pending = inFlight.get(pendingId);
  if (pending) return pending;
  const [symbol, interval] = key.split('|');
  const params = new URLSearchParams({ symbol, interval });
  if (request !== 'head') {
    params.set('before', String(request.before));
    params.set('bars', String(request.bars));
    if (request.after !== undefined) params.set('after', String(request.after));
  }
  fetches++;
  const startedAt = performance.now();
  const promise = fetch('/api/chart-history?' + params, { signal: AbortSignal.timeout(20_000) }).then(async response => {
    if (!response.ok) throw new Error('Chart history unavailable');
    const body: { bars: Bar[]; reachedStart?: boolean; coveredUntil?: number; after?: number; revision?: number } = await response.json();
    const { bars, revision } = body;
    let current = series.get(key);
    // A new split adjustment: everything held of the series goes, and the charts ask again for what they show.
    if (current && revision !== undefined && current.revision !== undefined && current.revision !== revision) {
      current = undefined;
      revisionResets++;
    }
    const segments = current?.segments ?? [];
    const segment: Segment = request === 'head' ?
      { from: body.reachedStart ? -Infinity : bars[0]?.time ?? Infinity, to: Infinity, bars } :
      { from: body.reachedStart ? request.after ?? -Infinity : bars[0]?.time ?? body.coveredUntil ?? request.before,
        to: body.coveredUntil ?? request.before, bars };
    const next = mergeSegment(segments, segment);
    const answered = current?.answered ?? new Set<string>();
    if (request !== 'head') {
      answered.add(id);
      if (answered.size > MAX_ANSWERED_RANGES) answered.delete(answered.values().next().value!);
    }
    const expiresAt = request === 'head' ? Date.now() + Number(response.headers.get('X-Eagle-History-TTL')) : current?.expiresAt ?? 0;
    receivedBars += bars.length;
    log.push({ series: key, request: request === 'head' ? 'head' : `before ${request.before}${request.after ? ' after ' + request.after : ''} bars ${request.bars}`,
      received: bars.length, ms: Math.round(performance.now() - startedAt) });
    if (log.length > 200) log.shift();
    remember(key, { expiresAt, segments: next, answered, revision: revision ?? current?.revision });
    evict();
    listeners.get(key)?.forEach((_, listener) => listener());
  }).finally(() => inFlight.delete(pendingId));
  inFlight.set(pendingId, promise);
  return promise;
}

/** Tells this component when any chart loads part of the given series, and keeps them out of the eviction. */
const recentNeed: HistoryNeed = { end: null, bars: 1 };

function useSeriesListeners(keys: readonly SeriesKey[], need: HistoryNeed | undefined = recentNeed) {
  const [, render] = useState(0);
  const wantedWindow = useRef(need);
  wantedWindow.current = need;
  const id = keys.join(',');
  useEffect(() => {
    if (!id) return;
    let active = true;
    const receive = () => { if (active) render(value => value + 1); };
    const subscriptions = (id.split(',') as SeriesKey[]).map(key => {
      const subscribers = listeners.get(key) ?? new Map();
      listeners.set(key, subscribers.set(receive, () => wantedWindow.current));
      const cached = series.get(key);
      if (cached) remember(key, cached);
      return [key, subscribers] as const;
    });
    return () => {
      active = false;
      for (const [key, subscribers] of subscriptions) {
        subscribers.delete(receive);
        if (!subscribers.size && listeners.get(key) === subscribers) listeners.delete(key);
      }
      // Series no chart shows any more become candidates for removal.
      evict();
    };
  }, [id]);
}

/**
 * Newest bars (the head) of several series of one interval, by symbol. Each series has one shared request and is reused
 * while its session holds; when any chart loads it, every chart showing it receives the bars.
 */
export function useHistorySeries(symbols: readonly HistorySymbol[], interval?: HistoryInterval) {
  const keys = interval ? [...new Set(symbols)].map(symbol => keyOf(symbol, interval)) : [];
  const id = keys.join(',');
  useSeriesListeners(keys);
  const [failed, setFailed] = useState<{ id: string; keys: SeriesKey[] }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    let active = true;
    setFailed(undefined);
    for (const key of id.split(',') as SeriesKey[]) {
      if (fresh(key)) continue;
      // Success reaches this chart through the listeners, like every other chart showing the series.
      void load(key, 'head').catch(() => {
        if (active) setFailed(current => ({ id, keys: [...current?.id === id ? current.keys : [], key] }));
      });
    }
    return () => { active = false; };
  }, [id, attempt]);
  const next: Partial<Record<HistorySymbol, Bar[]>> = {};
  for (const key of keys) {
    const loaded = head(series.get(key)?.segments ?? [])?.bars;
    if (loaded) next[key.split('|')[0] as HistorySymbol] = loaded;
  }
  // The same object while the series are unchanged, so charts redraw only when bars arrive.
  const previous = useRef(next);
  const same = Object.keys(next).length === Object.keys(previous.current).length &&
    Object.entries(next).every(([symbol, value]) => previous.current[symbol as HistorySymbol] === value);
  if (!same) previous.current = next;
  const bars = previous.current;
  const errors = failed?.id === id ? failed.keys : [];
  return {
    bars,
    // A failed series that another chart has loaded since then is no longer an error.
    error: errors.some(key => !head(series.get(key)?.segments ?? [])),
    retry: () => setAttempt(value => value + 1),
  };
}

/** Newest bars of one series, or undefined while they load or after they failed. */
export function useChartHistory(symbol?: HistorySymbol, interval?: HistoryInterval) {
  const { bars, error, retry } = useHistorySeries(symbol ? [symbol] : [], symbol ? interval : undefined);
  return { bars: symbol ? bars[symbol] : undefined, error, retry };
}

/**
 * Bars of one series for a view: the stretch that holds the need, completed with what the cache lacks, one request at
 * a time. While a request is out the bars already held stay on screen (`loading`); `limited` tells that the history
 * starts before the need is met, and `atHead` that the stretch ends at the newest bar.
 */
export function useChartRange(symbol?: HistorySymbol, interval?: HistoryInterval, need?: HistoryNeed, prefetch = false, prefetchScale = 1) {
  const key = symbol && interval ? keyOf(symbol, interval) : undefined;
  useSeriesListeners(key ? [key] : [], need);
  useEffect(() => evict(), [key, need?.end, need?.bars]);
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const entry = key ? series.get(key) : undefined;
  const wasAnswered = (range: RangeRequest) => !!key && !!entry?.answered.has(requestId(key, range));
  const segments = entry?.segments ?? [];
  const plan = key && need ? planHistory(segments, need, fresh(key), wasAnswered) : undefined;
  const segment = plan?.segment;
  let request = plan?.request;
  if (prefetch && interval && need && segment && request !== 'head' && !plan?.limited &&
    (need.end === null || segment.from <= need.end && need.end < segment.to)) {
    const policy = { threshold: PREFETCH[interval].threshold * prefetchScale, reserve: PREFETCH[interval].reserve * prefetchScale };
    const have = need.end === null ? segment.bars.length : countUntil(segment.bars, need.end);
    if (have <= need.bars + policy.threshold && retainedBars() + policy.reserve <= maxBars) {
      request = planHistory(segments, { ...need, bars: need.bars + policy.reserve }, true, wasAnswered).request ?? request;
    }
  }
  const id = key && request ? requestId(key, request) : undefined;
  const required = !!plan?.request;
  useEffect(() => {
    if (!key || !id || !request || failure === id) return;
    let active = true;
    void load(key, request).catch(() => { if (active) setFailure(id); });
    return () => { active = false; };
    // The request is described by its id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, id, attempt]);
  return {
    bars: plan?.segment?.bars,
    atHead: plan?.segment?.to === Infinity,
    // The dates the stretch covers with no bar missing: [from, to).
    from: plan?.segment?.from,
    to: plan?.segment?.to,
    loading: required && !!id && failure !== id,
    limited: !!plan?.limited,
    error: required && !!id && failure === id,
    retry: () => { setFailure(undefined); setAttempt(value => value + 1); },
  };
}

// Grouped bars of a cached stretch, by the stretch's bar array: recomputed only when the stretch changes.
const groupedStretches = new WeakMap<readonly Bar[], { id: string; bars: Bar[] }>();
function groupedStretch(segment: Segment, timeframe: HistoryTimeframe) {
  const id = `${timeframe}|${segment.from}|${segment.to}`;
  const cached = groupedStretches.get(segment.bars);
  if (cached?.id === id) return cached.bars;
  const bars = groupDaily(segment.bars, timeframe, segment.from, segment.to);
  groupedStretches.set(segment.bars, { id, bars });
  return bars;
}

/**
 * Bars of several series for the same need on a daily timeframe, by symbol: the relative-strength benchmarks of a chart.
 * Like useChartRange, each series takes the stretch that holds the need from the browser cache and asks the service
 * only for what that stretch lacks; grouped timeframes group the benchmark's daily bars like the chart's.
 */
export function useBenchmarkRanges(symbols: readonly HistorySymbol[], timeframe?: HistoryTimeframe, need?: HistoryNeed) {
  const days = weekdaysPerBar(timeframe);
  const interval = timeframe && historyIntervalOf(timeframe);
  const sourceNeed = useMemo(() => !need || !days ? need : dailyNeed(need, timeframe!), [days, timeframe, need]);
  const keys = interval && sourceNeed ? [...new Set(symbols)].map(symbol => keyOf(symbol, interval)) : [];
  useSeriesListeners(keys, sourceNeed);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const plans = keys.map(key => {
    const entry = series.get(key);
    return [key, planHistory(entry?.segments ?? [], sourceNeed!, fresh(key), range => !!entry?.answered.has(requestId(key, range)))] as const;
  });
  const requests = plans.flatMap(([key, plan]) => plan.request ? [{ key, request: plan.request, id: requestId(key, plan.request) }] : []);
  const ids = requests.map(item => item.id).join(',');
  useEffect(() => {
    let active = true;
    for (const { key, request, id } of requests) {
      if (failed.has(id)) continue;
      void load(key, request).catch(() => { if (active) setFailed(current => new Set(current).add(id)); });
    }
    return () => { active = false; };
    // The requests are described by their ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  const next: Partial<Record<HistorySymbol, Bar[]>> = {};
  for (const [key, { segment }] of plans) {
    if (!segment?.bars.length) continue;
    next[key.split('|')[0]] = days ? groupedStretch(segment, timeframe!) : segment.bars;
  }
  // The same object while the series are unchanged, so charts redraw only when bars arrive.
  const previous = useRef(next);
  const same = Object.keys(next).length === Object.keys(previous.current).length &&
    Object.entries(next).every(([symbol, value]) => previous.current[symbol] === value);
  if (!same) previous.current = next;
  return previous.current;
}

/** Newest bars a grouped timeframe opens with, besides the visible ones and the indicators' warm-up. */
export const HISTORY_RECENT_BARS = 300;
// Most weekdays in one period of each grouped timeframe: the daily bars a period can hold, at most.
const WEEKDAYS: Partial<Record<HistoryTimeframe, number>> = {
  '2D': 2, '3D': 3, '1W': 5, '2W': 10, '1M': 23, '2M': 45, '3M': 66, '6M': 132, '12M': 262,
};
/** Daily bars a period of the timeframe can hold, at most; undefined for timeframes with series of their own. */
export const weekdaysPerBar = (timeframe: HistoryTimeframe | undefined) => timeframe && WEEKDAYS[timeframe];

/**
 * The daily bars behind a need of a grouped timeframe: up to the end of the period that holds `end`, with as many
 * days as the periods can hold, plus one period to replace a first period cut by the edge of the loaded stretch.
 */
export function dailyNeed(need: HistoryNeed, timeframe: HistoryTimeframe): HistoryNeed {
  const days = weekdaysPerBar(timeframe) ?? 1;
  return { end: need.end === null ? null : nextTimeframeStart(need.end, timeframe) - 1, bars: (Math.ceil(need.bars) + 1) * days };
}

/**
 * Groups a stretch of daily bars covering [from, to) into the timeframe's periods. A period the stretch cuts is left
 * out, so a bar never changes when older or newer days arrive: the first one unless the stretch starts with the
 * history or on the period's first day, the last one unless the stretch reaches the end of the period. At the head
 * (to = Infinity) the current period shows the closed sessions it has so far.
 */
export function groupDaily(daily: readonly Bar[], timeframe: HistoryTimeframe, from: number, to: number): Bar[] {
  const grouped = barsForTimeframe(daily as Bar[], timeframe);
  if (timeframe === '1D' || timeframe === '1h' || !grouped.length) return grouped;
  const start = from <= grouped[0].time ? 0 : 1;
  const end = to === Infinity || to >= nextTimeframeStart(grouped.at(-1)!.time, timeframe) ? grouped.length : grouped.length - 1;
  return grouped.slice(start, Math.max(start, end));
}

/**
 * Bars of one chart timeframe for a view. 1D and 1h are stored series; the longer daily timeframes group the same
 * symbol's daily bars, so every timeframe shares one daily series, one cache and the same requests to the service.
 * `daily` holds the daily bars behind grouped bars.
 */
export function useTimeframeRange(symbol?: HistorySymbol, timeframe?: HistoryTimeframe, need?: HistoryNeed, prefetch = false) {
  const days = weekdaysPerBar(timeframe);
  const sourceNeed = useMemo(() => !need || !days ? need : dailyNeed(need, timeframe!), [days, timeframe, need]);
  const range = useChartRange(symbol, timeframe && historyIntervalOf(timeframe), sourceNeed, prefetch, days ?? 1);
  const bars = useMemo(() => !days || !range.bars || range.from === undefined || range.to === undefined ? range.bars :
    groupDaily(range.bars, timeframe!, range.from, range.to), [days, timeframe, range.bars, range.from, range.to]);
  return { ...range, bars, daily: days ? range.bars : undefined };
}

/** Browser cache figures, for tests and measurements. */
export function historyCacheStats() {
  const segments = [...series.values()].flatMap(item => item.segments);
  return {
    series: series.size, maxSeries, maxBars, fetches, evictions, receivedBars, revisionResets,
    inUse: [...series.keys()].filter(key => listeners.get(key)?.size).length,
    bars: segments.reduce((sum, item) => sum + item.bars.length, 0), keys: [...series.keys()],
    segments: Object.fromEntries([...series].map(([key, item]) => [key, item.segments.map(segment =>
      ({ from: segment.from, to: segment.to, bars: segment.bars.length, first: segment.bars[0]?.time, last: segment.bars.at(-1)?.time }))])),
    log: log.slice(),
  };
}

/** Sets the browser cache size, or restores the default, and optionally empties it (tests and measurements). */
export function configureHistoryCache({ maxSeries: limit = DEFAULT_MAX_SERIES, maxBars: barLimit = DEFAULT_MAX_BARS, reset = false } = {}) {
  maxSeries = limit;
  maxBars = barLimit;
  if (reset) {
    series.clear();
    log.length = 0;
    fetches = 0;
    evictions = 0;
    receivedBars = 0;
    revisionResets = 0;
  }
  evict();
}
