import { baseline } from '../eagleTimings.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { dailyRevision, observeDailyRevision, onDailyRevision, resetDailyRevisions } from './dailyRevision.ts';
import { HEADS_PER_REQUEST, headBatch, type HeadBatch } from './historyHeads.ts';
import { panelRequest } from './panelRequests.ts';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { groupDailyBars, exchangeChartTime, nextTimeframeStart } from './barAggregation.ts';
import type { Bar } from './barAggregation.ts';
import type { HistoryNeed } from './chartView.ts';
import { HISTORY_INITIAL_BARS, HISTORY_SEARCH, historyIntervalOf, historyIntervalsFor, historySymbolFor,
  historyTimeframesFor, isHistorySeries, isHistorySymbol, isIntradayBase } from './historyUniverse.ts';
import type { HistoryInterval, HistoryTimeframe } from './historyUniverse.ts';
import { INTRADAY_BASES, basePerBar, groupClock, intradayBase, intradayMinutes, intradayNeed, intradayStretch, isIntradayTimeframe, sameBar, sessionLimits } from './intraday.ts';
import type { IntradayTimeframe, SessionMode } from './intraday.ts';
import { liveStatus, retryLiveSession, useLiveSessions, withLiveSession, withProvisionalDaily } from './liveSession.ts';
import type { LiveSession } from './liveSession.ts';

export const historyPilot = import.meta.env?.EAGLE_HISTORY_PILOT === true;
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
/**
 * What the cache lacks for a need: the head of the series, or up to `bars` bars before `before` (and after `after`).
 * `background`: bars beyond the view, asked ahead; the service serves them after the open charts.
 */
export type RangeRequest = { before: number; bars: number; after?: number; background?: boolean };
export type HistoryPlan = { segment?: Segment; request?: 'head' | RangeRequest; limited: boolean };

// Series kept in the browser: the 17 pilot assets in 1D and 1h, measured against 24 on 03/12/2026; with the catalog
// and the intraday bases, 150,000 bars (about 15 MB; a 12h chart of 300 sessions holds 9,600 bars of 30m). The bars are
// what takes memory: with a limit of 60 series, leaving a dashboard of 100 assets dropped 40 of them, of 500 bars each,
// to ask for them again on the way back. Past a limit, the least recently used series go first; a series shown by a
// mounted chart is never removed.
const DEFAULT_MAX_SERIES = 300;
const DEFAULT_MAX_BARS = 150_000;
const MAX_ANSWERED_RANGES = 64;
const MAX_REQUEST_BARS = 5000; // MAX_RANGE_BARS of the service
// A load may wait for the service's budget of Alpaca pages per minute before its own pages: up to a minute.
const HISTORY_TIMEOUT_MS = 90_000;
// Bars of the series asked ahead of a view that follows the user's scroll: in chart bars, scaled to the series' bars.
const PREFETCH: Record<HistoryInterval, { threshold: number; reserve: number }> = {
  '1D': { threshold: 60, reserve: 160 }, '1h': { threshold: 45, reserve: 120 },
  '1m': { threshold: 45, reserve: 120 }, '5m': { threshold: 45, reserve: 120 }, '30m': { threshold: 45, reserve: 120 },
};
let maxSeries = DEFAULT_MAX_SERIES;
let maxBars = DEFAULT_MAX_BARS;
// `revision`: the service's adjustment revision of the bars held (when it stores history); bars of two revisions never meet.
type CachedSeries = { incomplete?: boolean; trimmed?: boolean; expiresAt: number; segments: Segment[]; answered: Set<string>; revision?: number };
// From the least to the most recently used. `expiresAt` applies to the head; older stretches belong to closed sessions.
const series = new Map<SeriesKey, CachedSeries>();
const inFlight = new Map<string, Promise<void>>();
// Withdraws a series' requests in flight once no chart shows it (the service then drops the pages nobody waits for).
const cancels = new Map<string, AbortController>();
function cancelUnwatched(key: SeriesKey) {
  if (listeners.get(key)?.size) return;
  for (const [id, cancel] of cancels) {
    if (id !== key && !id.startsWith(key + '|')) continue;
    cancels.delete(id);
    inFlight.delete(id); // A chart opening the series again starts its own request.
    cancel.abort();
  }
}
// Charts showing a series, told when any of them loads part of it (for example after a Retry).
const listeners = new Map<SeriesKey, Map<() => void, () => HistoryNeed | undefined>>();
let fetches = 0;
let evictions = 0;
let receivedBars = 0;
// How long a page of older bars takes to arrive: a slow one counts at once and is forgotten little by little.
const DEFAULT_LEAD_MS = 400;
let lead = DEFAULT_LEAD_MS;
/** The ms to expect from asking for older bars to having them, the wait at the service included. */
export const historyLead = () => lead;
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

// The stored daily series normally ends yesterday when today's minutes arrive.
// Pine needs the current day for alignment, but releases it only at its session close.
export function pineLiveDaily(bars: readonly Bar[], stored: readonly Bar[], need: HistoryNeed, live: LiveSession) {
  const daily = withProvisionalDaily(stored, live);
  if (!coversStudyWindow(bars, daily, need, true)) return emptyBars;
  const end = need.end;
  return end === null ? daily : daily.filter(bar => bar.time <= end);
}

/** Two ordered lists as one; on the same time the bar of `added` wins. Older pages do not overlap and are only placed first. */
function joinBars(held: Bar[], added: Bar[]) {
  if (!held.length || !added.length) return held.length ? held : added;
  if (added.at(-1)!.time < held[0].time) return added.concat(held);
  if (held.at(-1)!.time < added[0].time) return held.concat(added);
  const byTime = new Map(held.map(bar => [bar.time, bar]));
  for (const bar of added) byTime.set(bar.time, bar);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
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
    merged = { from: Math.min(segment.from, merged.from), to: Math.max(segment.to, merged.to), bars: joinBars(segment.bars, merged.bars) };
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
    const initial = 'supplemental' in need ? 0 : HISTORY_INITIAL_BARS[key.split('|')[1] as HistoryInterval];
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
    const initial = HISTORY_INITIAL_BARS[key.split('|')[1] as HistoryInterval];
    const trimmed = entry.trimmed || (head(segments)?.bars.length ?? 0) < Math.min(initial,head(entry.segments)?.bars.length ?? 0);
    series.set(key, { ...entry, trimmed, segments, answered: new Set() });
    total -= removed;
    evictions++;
    listeners.get(key)?.forEach((_, receive) => receive());
  }
}

const requestId = (key: SeriesKey, request: 'head' | RangeRequest) => request === 'head' ? key :
  `${key}|${request.before}|${request.after ?? ''}|${request.bars}`; // A background request is the same range.

/**
 * A failed history request and its reason: the service's code (alpaca-http-429, timeout...), `http-<status>` without
 * one, `network` when nothing answered, `timeout` past HISTORY_TIMEOUT_MS, and `cancelled` when no chart waited for it.
 */
export class HistoryLoadError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super('Chart history unavailable');
    this.reason = reason;
  }
}

async function failureOf(response: Response) {
  let reason = `http-${response.status}`;
  try {
    const body = await response.json() as { reason?: unknown };
    if (typeof body?.reason === 'string' && /^[a-z0-9-]{1,40}$/.test(body.reason)) reason = body.reason;
  } catch { /* the status is the reason */ }
  return reason;
}

// Quiet loads someone else came to wait for: they are told like any other.
const awaited = new Set<string>();

/**
 * The size a head request may ask for: only an intraday base, above its default head and within one request.
 * Undefined otherwise, for the plain head.
 */
export const validHeadBars = (interval: unknown, bars: number | undefined) =>
  isIntradayBase(interval) && bars !== undefined && Number.isSafeInteger(bars) &&
    bars > HISTORY_INITIAL_BARS[interval] && bars <= MAX_REQUEST_BARS ? bars : undefined;

/**
 * `quiet`: the bars go to the cache and the charts are not told yet (showHistory). `batch`: the request that brings this head.
 * `headBars`: a head larger than the default (validHeadBars); a request already in flight is shared and the rest planned
 * after it.
 */
function load(key: SeriesKey, request: 'head' | RangeRequest, quiet = false, batch?: HeadBatch, headBars?: number): Promise<void> {
  const id = requestId(key, request);
  // Two views approaching the same boundary can use the same page. Re-plan any remaining bars once it arrives.
  const pendingId = request === 'head' ? id : requestId(key, { ...request, bars: 0 });
  const pending = inFlight.get(pendingId);
  if (pending) {
    if (!quiet) awaited.add(pendingId);
    return pending;
  }
  const [symbol, interval] = key.split('|');
  const params = new URLSearchParams({ symbol, interval });
  const headHint = request === 'head' ? validHeadBars(interval, headBars) : undefined;
  if (headHint) params.set('headBars', String(headHint));
  if (request !== 'head') {
    params.set('before', String(request.before));
    params.set('bars', String(request.bars));
    if (request.after !== undefined) params.set('after', String(request.after));
    if (request.background) params.set('priority', 'background');
  }
  fetches++;
  const startedAt = performance.now();
  const cancel = new AbortController();
  const signal = AbortSignal.any([AbortSignal.timeout(HISTORY_TIMEOUT_MS), cancel.signal]);
  const promise = (batch ? batch.get(symbol, signal) : eagleFetch('/api/chart-history?' + params, { signal })).catch((error: unknown) => {
    throw new HistoryLoadError(cancel.signal.aborted ? 'cancelled' : (error as Error)?.name === 'TimeoutError' ? 'timeout' : 'network');
  }).then(async response => {
    const receivedAt = Date.now();
    // A series with no bar at all: its head is empty, and the chart says so until the service's TTL ends.
    const empty = !response.ok && request === 'head' && response.status === 404 && await failureOf(response.clone()) === 'no-bars';
    if (!response.ok && !empty) throw new HistoryLoadError(await failureOf(response));
    const body: { bars: Bar[]; complete?: boolean; reachedStart?: boolean; coveredUntil?: number; after?: number; revision?: number } =
      empty ? { bars: [], reachedStart: true } : await response.json();
    const { bars, revision } = body;
    if (interval === '1D' && !empty && !observeDailyRevision(symbol, revision ?? 0)) {
      throw new HistoryLoadError('stale-revision');
    }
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
    // A definitive empty head must not revive the preceding session's bars.
    const next = request === 'head' && !bars.length ? [segment] : mergeSegment(segments, segment);
    const answered = current?.answered ?? new Set<string>();
    if (request !== 'head') {
      answered.add(id);
      if (answered.size > MAX_ANSWERED_RANGES) answered.delete(answered.values().next().value!);
    }
    const ttl = Number(response.headers.get('X-Eagle-History-TTL') ?? 30_000);
    // Expired heads may still be useful as history. Never expose them as a
    // current quote, or loop through a zero-duration renewal in the chart.
    const now = Date.now();
    const valid = Number.isSafeInteger(ttl) && receivedAt + ttl > now;
    const expiresAt = request === 'head' ? (valid ? receivedAt + ttl : now + 30_000) : current?.expiresAt ?? 0;
    receivedBars += bars.length;
    const elapsed = performance.now() - startedAt;
    if (request !== 'head') lead = Math.min(10_000, Math.max(elapsed, lead * 0.7 + elapsed * 0.3));
    log.push({ series: key, request: request === 'head' ? 'head' : `before ${request.before}${request.after ? ' after ' + request.after : ''} bars ${request.bars}`,
      received: bars.length, ms: Math.round(performance.now() - startedAt) });
    if (log.length > 200) log.shift();
    // Range pages never certify the newest session. Preserve the head's status
    // when an older page is merged into the chart.
    const incomplete = request === 'head'
      ? !valid || body.complete === false || response.headers.get('X-Eagle-History-Cache') === 'stale'
      : current?.incomplete;
    remember(key, { expiresAt, incomplete, trimmed: request !== 'head' && current?.trimmed, segments: next, answered, revision: revision ?? current?.revision });
    evict();
    if (!quiet || awaited.has(pendingId)) showHistory([key]);
  }).finally(() => {
    if (inFlight.get(pendingId) === promise) awaited.delete(pendingId);
    if (inFlight.get(pendingId) === promise) inFlight.delete(pendingId);
    if (cancels.get(pendingId) === cancel) cancels.delete(pendingId);
  });
  inFlight.set(pendingId, promise);
  cancels.set(pendingId, cancel);
  return promise;
}

// The service may notice an adjustment while serving another consumer.
// Wait for the current load to publish its own revision before invalidating.
onDailyRevision((symbol, revision) => {
  const key = keyOf(symbol, '1D');
  queueMicrotask(() => {
    const current = series.get(key);
    if (current && (current.revision ?? 0) >= revision) return;
    if (current) series.delete(key);
    listeners.get(key)?.forEach((_, receive) => receive());
    if (listeners.get(key)?.size) {
      const reload = () => {
        const native = [...listeners.get(key)?.values() ?? []].some(getNeed => {
          const need = getNeed();
          return need && !('supplemental' in need);
        });
        if (native && !fresh(key)) void load(key, 'head').catch(() => {});
      };
      const prior = inFlight.get(key);
      if (prior) void prior.then(reload, reload);
      else reload();
    }
  });
});

// Metric consumers of the initial page can join a chart load without
// subscribing to the live stream or opening a second HTTP request.
export async function metricHistoryHead(symbol: HistorySymbol, interval: HistoryInterval) {
  const key = keyOf(symbol, interval);
  // Keep the head pinned while the metrics consumer awaits it, even when
  // a chart for the same ticker is closed or a large screen is open.
  const subscribers = listeners.get(key) ?? new Map();
  const receive = () => {};
  listeners.set(key, subscribers.set(receive, () => recentNeed));
  try {
    if (!fresh(key) || series.get(key)?.trimmed) await load(key, 'head');
    const page = head(series.get(key)?.segments ?? []);
    if (page && fresh(key) && !series.get(key)?.incomplete) return { bars: page.bars.length <= HISTORY_INITIAL_BARS[interval]
      ? page.bars : page.bars.slice(-HISTORY_INITIAL_BARS[interval]) };
  } finally {
    subscribers.delete(receive);
    if (!subscribers.size && listeners.get(key) === subscribers) listeners.delete(key);
    evict();
  }
}

/**
 * Loads up to `bars` newest bars of a series no chart shows yet, through the same cache and requests as the charts'. It
 * does not pin the series; `wanted` is read before each request, and `withdrawHistory` stops the one in flight.
 * `headBars`: the size of the head of a series with nothing cached, when the chart to come already tells it.
 */
export async function preloadHistory(symbol: HistorySymbol, interval: HistoryInterval, bars: number, wanted: () => boolean,
  headBars?: number) {
  const key = keyOf(symbol, interval);
  // The head, and the older bars a grouped timeframe or a long warm-up adds to it.
  for (let request = 0; request < 3 && wanted(); request++) {
    const entry = series.get(key);
    const missing = entry?.trimmed ? 'head' : planHistory(entry?.segments ?? [], { end: null, bars }, fresh(key),
      range => !!entry?.answered.has(requestId(key, range))).request;
    if (!missing) return;
    await load(key, missing === 'head' ? missing : { ...missing, background: true }, false, undefined,
      entry?.segments.length ? undefined : headBars);
  }
}

/** Tells the charts that bars loaded quietly are in the cache. */
export function showHistory(keys: Iterable<string>) {
  for (const key of keys) listeners.get(key as SeriesKey)?.forEach((_, listener) => listener());
}

/**
 * Asks for older bars of a series on screen: `bars` before the chart time `time`, less those the cache already holds.
 * Undefined when nothing is missing, the history starts there, or the bars of the open charts already fill the cache:
 * the series no chart shows make room for them. The charts are told by showHistory.
 */
export function extendHistory(symbol: HistorySymbol, interval: HistoryInterval, time: number, bars: number, background: boolean) {
  const key = keyOf(symbol, interval);
  const entry = series.get(key);
  if (!entry) return;
  const { request } = planHistory(entry.segments, { end: time, bars: bars + 1 }, true, range => entry.answered.has(requestId(key, range)));
  if (!request || request === 'head') return;
  const inUse = [...series].reduce((sum, [id, { segments }]) => sum + (listeners.get(id)?.size ? barCount(segments) : 0), 0);
  const room = maxBars - inUse;
  if (room <= 0) return;
  return load(key, { ...request, bars: Math.min(request.bars, room), ...(background && { background }) }, true);
}

/** Withdraws the requests in flight of a series, unless a chart or another consumer waits for it. */
export const withdrawHistory = (symbol: HistorySymbol, interval: HistoryInterval) => cancelUnwatched(keyOf(symbol, interval));

// Stretches asked of SQLite only (`source=stored`), by series and start: each is asked once per page.
const storedAsked = new Set<string>();
let storedFetches = 0;

/**
 * Bars a chart may show beyond its need when the service already stores them: up to `bars` before `before`, read from
 * SQLite only, never from Alpaca. Whatever arrives joins the stretch that starts at `before`.
 */
function loadStored(key: SeriesKey, before: number, bars: number) {
  const id = `${key}|${before}`;
  if (storedAsked.has(id)) return;
  storedAsked.add(id);
  if (storedAsked.size > 256) storedAsked.delete(storedAsked.values().next().value!);
  const [symbol, interval] = key.split('|');
  const params = new URLSearchParams({ symbol, interval, before: String(before), bars: String(Math.min(MAX_REQUEST_BARS, bars)), source: 'stored' });
  storedFetches++;
  const startedAt = performance.now();
  void eagleFetch('/api/chart-history?' + params, { signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS) }).then(async response => {
    if (!response.ok) return;
    const body: { bars: Bar[]; reachedStart?: boolean; revision?: number } = await response.json();
    const current = series.get(key);
    log.push({ series: key, request: `stored before ${before} bars ${params.get('bars')}`, received: body.bars.length, ms: Math.round(performance.now() - startedAt) });
    if (log.length > 200) log.shift();
    // Bars of another adjustment, or a series dropped meanwhile: the chart keeps what it has.
    if (!current || !body.bars.length || body.revision !== undefined && current.revision !== undefined && body.revision !== current.revision) return;
    receivedBars += body.bars.length;
    const segments = mergeSegment(current.segments, { from: body.reachedStart ? -Infinity : body.bars[0].time, to: before, bars: body.bars });
    remember(key, { ...current, segments });
    evict();
    listeners.get(key)?.forEach((_, listener) => listener());
  }).catch(() => {});
}

/** Tells this component when any chart loads part of the given series, and keeps them out of the eviction. */
const recentNeed: HistoryNeed = { end: null, bars: 1 };

const GATHER_MS = 100;

function useSeriesListeners(keys: readonly SeriesKey[], need: HistoryNeed | ((key: SeriesKey) => HistoryNeed | undefined) = recentNeed, gathered = false) {
  const [, render] = useState(0);
  const wantedWindow = useRef(need);
  wantedWindow.current = need;
  const id = keys.join(',');
  useEffect(() => {
    if (!id) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined, late = false;
    const update = () => { if (active) render(value => value + 1); };
    // A list of many series shows the first one at once and the others in groups, not a render of its panels for each.
    // A batch brings many at the same moment as the bars of a chart: as a transition, the panels let the chart draw first.
    const show = gathered ? () => startTransition(update) : update;
    const receive = !gathered ? show : () => {
      if (timer !== undefined) { late = true; return; }
      show();
      timer = setTimeout(function next() {
        timer = late ? setTimeout(next, GATHER_MS) : undefined;
        if (late) { late = false; show(); }
      }, GATHER_MS);
    };
    const subscriptions = (id.split(',') as SeriesKey[]).map(key => {
      const subscribers = listeners.get(key) ?? new Map();
      listeners.set(key, subscribers.set(receive, () => {
        const window = wantedWindow.current;
        return typeof window === 'function' ? window(key) : window;
      }));
      const cached = series.get(key);
      if (cached) remember(key, cached);
      return [key, subscribers] as const;
    });
    return () => {
      active = false;
      clearTimeout(timer);
      for (const [key, subscribers] of subscriptions) {
        subscribers.delete(receive);
        if (!subscribers.size && listeners.get(key) === subscribers) listeners.delete(key);
        // After the commit: a chart that only re-subscribes (same series, new effect) keeps the request.
        setTimeout(() => cancelUnwatched(key));
      }
      // Series no chart shows any more become candidates for removal.
      evict();
    };
  }, [id, gathered]);
}

/**
 * Newest bars (the head) of several series of one interval, by symbol. Each series has one shared request and is reused
 * while its session holds; when any chart loads it, every chart showing it receives the bars.
 */
export function useHistorySeries(symbols: readonly HistorySymbol[], interval?: HistoryInterval, concurrency = Infinity, retainedBars = 1) {
  const keys = interval ? [...new Set(symbols)].map(symbol => keyOf(symbol, interval)) : [];
  const id = keys.join(',');
  useSeriesListeners(keys, { end: null, bars: retainedBars }, keys.length > concurrency);
  const [failed, setFailed] = useState<{ id: string; keys: SeriesKey[] }>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    // Let an explicit retry recheck only unfinished heads. The service still
    // enforces the upstream cooldown for the missing session.
    if (!id) return;
    for (const key of id.split(',') as SeriesKey[]) {
      const current = series.get(key);
      if (current && (current.incomplete || head(current.segments)?.bars.length === 0)) current.expiresAt = 0;
    }
    setAttempt(value => value + 1);
  }, [id]);
  useEffect(() => {
    if (!id) return;
    let active = true;
    setFailed(undefined);
    const missing = (key: SeriesKey) => !fresh(key) || !!series.get(key)?.trimmed;
    const queue = (id.split(',') as SeriesKey[]).filter(missing);
    // More series than may be asked at once go together in a few requests (historyHeads.ts), the next one leaving while
    // the last series of the previous are still on their way: a slow series holds none of the others back.
    const together = queue.length > concurrency;
    const size = together ? HEADS_PER_REQUEST : 1, limit = together ? HEADS_PER_REQUEST : concurrency;
    let next = 0, loading = 0;
    function pump() {
      while (active && next < queue.length && loading < limit) {
        const keys = queue.slice(next, next += size).filter(missing);
        const asked = keys.filter(key => !inFlight.has(key) && isHistorySeries(key.split('|')[0], interval));
        const batch = together ? headBatch(asked.map(key => key.split('|')[0]), interval!) : undefined;
        loading += keys.length;
        // Success reaches this chart through the listeners, like every other chart showing the series.
        for (const key of keys) void load(key, 'head', false, asked.includes(key) ? batch : undefined).catch(() => {
          if (active) setFailed(current => ({ id, keys: [...current?.id === id ? current.keys : [], key] }));
        }).finally(() => { loading--; pump(); });
      }
    }
    pump();
    return () => { active = false; };
  }, [id, attempt, concurrency]);
  const next: Partial<Record<HistorySymbol, Bar[]>> = {};
  const incompleteSymbols: HistorySymbol[] = [];
  let nextExpiry = Infinity;
  const now = Date.now();
  for (const key of keys) {
    const entry = series.get(key);
    if (!entry) continue;
    const loaded = head(entry.segments)?.bars;
    if (!loaded) continue;
    const symbol = key.split('|')[0];
    next[symbol] = loaded;
    if (entry.incomplete || entry.expiresAt <= now) incompleteSymbols.push(symbol);
    if (entry.expiresAt > now) nextExpiry = Math.min(nextExpiry, entry.expiresAt);
  }
  // An old close leaves filters as soon as its validity ends, including
  // while a refresh is pending or unavailable. Charts keep their candles.
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const renew = () => {
      if (!document.hidden && Date.now() >= nextExpiry) setAttempt(value => value + 1);
    };
    const timer = setTimeout(renew, Math.min(Math.max(0, nextExpiry - Date.now()), 2 ** 31 - 1));
    document.addEventListener('visibilitychange', renew);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', renew);
    };
  }, [nextExpiry]);
  // The same object while the series are unchanged, so charts redraw only when bars arrive.
  const previous = useRef(next);
  const same = Object.keys(next).length === Object.keys(previous.current).length &&
    Object.entries(next).every(([symbol, value]) => previous.current[symbol as HistorySymbol] === value);
  if (!same) previous.current = next;
  const bars = previous.current;
  const errors = (failed?.id === id ? failed.keys : []).filter(key => !fresh(key));
  return {
    bars,
    // A failed series that another chart has loaded since then is no longer an error.
    error: errors.length > 0,
    failedSymbols: errors.map(key => key.split('|')[0]),
    incompleteSymbols,
    retry,
  };
}

/** Newest bars of one series, or undefined while they load or after they failed. */
export function useChartHistory(symbol?: HistorySymbol, interval?: HistoryInterval) {
  const { bars, error, retry, incompleteSymbols } = useHistorySeries(symbol ? [symbol] : [], symbol ? interval : undefined);
  return { bars: symbol ? bars[symbol] : undefined, error, retry, incomplete: incompleteSymbols.length > 0 };
}

// Supplemental series are snapshots, not chart views. Share the native cache and
// in-flight pages, but don't subscribe each requested asset to the live service.
export type StoredRange = { symbol: HistorySymbol; interval: HistoryInterval; bars: number };
// Share the queued job itself. Otherwise a second panel that gets a slot after
// the first finishes could repeat a failed or immediately expired request.
const queued = new Map<string, { viewers: (() => boolean)[]; task: Promise<Segment | undefined> }>();
function sharedSnapshot(key: SeriesKey, bars: number, active: () => boolean, force: boolean) {
  const id = key + '|' + bars + '|' + (key.endsWith('|1D') ? dailyRevision(key.split('|')[0]) : 0);
  const existing = queued.get(id);
  if (existing) {
    existing.viewers.push(active);
    return existing.task;
  }
  const viewers = [active];
  const task = loadSnapshot(key, bars, () => viewers.some(viewing => viewing()), force)
    .catch(() => undefined).finally(() => queued.delete(id));
  queued.set(id, { viewers, task });
  return task;
}

async function loadSnapshot(key: SeriesKey, bars: number, active: () => boolean, force: boolean) {
  return panelRequest(async () => {
    if (!active()) return;
    if (force || !fresh(key)) await load(key, 'head');
    const need = { end: null, bars };
    // At most three older pages of 5,000 bars. A sparse response must not
    // turn a single panel refresh into an unbounded chain of small requests.
    for (let page = 0; active(); page++) {
      const entry = series.get(key);
      if (!entry) return;
      const plan = planHistory(entry.segments, need, true, range => entry.answered.has(requestId(key, range)));
      if (!plan.request || plan.request === 'head' || page === 3) return plan.segment;
      try { await load(key, { ...plan.request, background: true }); }
      catch {
        // Only keep the previous window when the failure is unrelated to a
        // new adjustment. A late prefix must never resurrect invalid bars.
        return active() && series.get(key) === entry ? plan.segment : undefined;
      }
    }
  });
}

// The caller groups equal series and memoizes the request list. Publish only a
// coherent batch: resolving an older set of symbols cannot replace a newer one.
export function useStoredRanges(ranges: readonly StoredRange[]) {
  const keys = useMemo(() => ranges.map(({ symbol, interval }) => keyOf(symbol, interval)), [ranges]);
  // Pin each requested window independently. One deep series in a broad screen
  // must not pin that same depth for every other asset already in the cache.
  const needs = useMemo(() => new Map(keys.map((key, i) => [key, { end: null, bars: ranges[i].bars, supplemental: true }])), [keys, ranges]);
  useSeriesListeners(keys, key => needs.get(key));
  const [attempt, setAttempt] = useState<{ ranges?: readonly StoredRange[]; force?: ReadonlySet<number> }>({});
  const retry = useCallback((force: ReadonlySet<number>) => {
    if (force.size) setAttempt({ ranges, force });
  }, [ranges]);
  // A quote can announce a split before these candles are reloaded. Retire
  // old windows immediately, even when reloading the adjusted series fails.
  const versions = ranges.map(r => r.interval === '1D' ? dailyRevision(r.symbol) : 0).join(',');
  const [batch, setBatch] = useState<{ ranges: readonly StoredRange[]; versions: string; attempt: typeof attempt; segments: (Segment | undefined)[] }>();
  useEffect(() => {
    if (!ranges.length) { setBatch(undefined); return; }
    let active = true;
    const pending = ranges.map(({ bars }, i) =>
      sharedSnapshot(keys[i], bars, () => active, attempt.ranges === ranges && !!attempt.force?.has(i)));
    void Promise.all(pending).then(segments => {
      if (active) setBatch({ ranges, versions, attempt, segments });
    });
    return () => { active = false; };
  }, [keys, ranges, attempt, versions]);
  const segments = batch?.ranges === ranges && batch.versions === versions && batch.attempt === attempt ? batch.segments : undefined;
  // Follow refreshes from another chart and the service TTL. No polling in
  // hidden tabs or if an error / missing TTL leaves no future expiration.
  const changed = segments?.some((segment, i) => fresh(keys[i]) && head(series.get(keys[i])!.segments) !== segment);
  useEffect(() => {
    if (!segments || typeof window === 'undefined') return;
    const refresh = () => {
      if (!document.hidden && (changed || keys.some(key => !fresh(key)))) setAttempt({});
    };
    if (changed) refresh();
    const now = Date.now();
    const next = Math.min(...keys.map(key => series.get(key)?.expiresAt ?? 0).filter(time => time > now));
    const timer = Number.isFinite(next) ? setTimeout(refresh, Math.min(next - now + 100, 2 ** 31 - 1)) : undefined;
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [keys, segments, changed]);
  // A full-length window can still end before the last closed session.
  // Keep the window for studies but expose its status separately to the SDK.
  const unavailable = segments?.flatMap((segment, i) => {
    const entry = series.get(keys[i]);
    return !segment || !entry || entry.incomplete || !fresh(keys[i]) || head(entry.segments) !== segment ? [i] : [];
  }).join(',') ?? '';
  const incomplete = useMemo<ReadonlySet<number>>(() =>
    new Set(unavailable ? unavailable.split(',').map(Number) : []), [unavailable]);
  return { segments, loading: !!ranges.length && !segments, retry, incomplete };
}

/**
 * Bars of one series for a view: the stretch that holds the need, completed with what the cache lacks, one request at
 * a time. While a request is out the bars already held stay on screen (`loading`); `limited` tells that the history
 * starts before the need is met, and `atHead` that the stretch ends at the newest bar.
 */
export function useChartRange(symbol?: HistorySymbol, interval?: HistoryInterval, need?: HistoryNeed, prefetch = false, prefetchScale = 1,
  storedTarget = 0, block?: ScrollBlock, sizedHead = false) {
  const key = symbol && interval ? keyOf(symbol, interval) : undefined;
  useSeriesListeners(key ? [key] : [], need);
  useEffect(() => evict(), [key, need?.end, need?.bars]);
  const [failure, setFailure] = useState<{ id: string; reason: string }>();
  const [attempt, setAttempt] = useState(0);
  const entry = key ? series.get(key) : undefined;
  const wasAnswered = (range: RangeRequest) => !!key && !!entry?.answered.has(requestId(key, range));
  const segments = entry?.segments ?? [];
  const plan = key && need ? planHistory(segments, need, fresh(key), wasAnswered) : undefined;
  const segment = plan?.segment;
  let request = plan?.request;
  // With a scroll block, the bars the view lacks come first, alone; the block ahead follows once they are shown.
  if (prefetch && interval && need && segment && request !== 'head' && !(block && request) && !plan?.limited &&
    (need.end === null || segment.from <= need.end && need.end < segment.to)) {
    const policy = block ?? { threshold: PREFETCH[interval].threshold * prefetchScale, reserve: PREFETCH[interval].reserve * prefetchScale };
    const have = need.end === null ? segment.bars.length : countUntil(segment.bars, need.end);
    if (have <= need.bars + policy.threshold && retainedBars() + policy.reserve <= maxBars) {
      const ahead = planHistory(segments, { ...need, bars: need.bars + policy.reserve }, true, wasAnswered).request;
      if (ahead) request = ahead === 'head' ? ahead : { ...ahead, background: true };
    }
  }
  const id = key && request ? requestId(key, request) : undefined;
  // A failure holds for every size of the same page: a gesture that only widens it does not ask a failing service again.
  const page = key && request ? requestId(key, request === 'head' ? request : { ...request, bars: 0 }) : undefined;
  const required = !!plan?.request;
  // Once the need is met at the head, the bars up to `storedTarget` that SQLite already holds join it, without Alpaca.
  const storedBefore = segment?.to === Infinity && !required && segment.from !== -Infinity && segment.bars.length < storedTarget ? segment.from : undefined;
  const storedMissing = storedBefore === undefined ? 0 : storedTarget - segment!.bars.length;
  useEffect(() => {
    if (key && storedBefore !== undefined && storedMissing > 0) loadStored(key, storedBefore, storedMissing);
    // Asked once per start of the stretch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, storedBefore]);
  // A view of the head renews it when its session ends (a new session is stored), without waiting for a gesture.
  const expiresAt = segment?.to === Infinity ? entry?.expiresAt : undefined;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => setAttempt(value => value + 1), Math.min(Math.max(0, expiresAt - Date.now()) + 100, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  useEffect(() => {
    if (!key || !id || !page || !request || failure?.id === page) return;
    let active = true;
    // A cold intraday head of a known view asks at once for all the view needs, when that is above the default.
    const headBars = sizedHead && !segment && need!.end === null ? validHeadBars(interval, Math.ceil(need!.bars)) : undefined;
    void load(key, request, false, undefined, headBars).catch((error: unknown) => {
      if (active) setFailure({ id: page, reason: error instanceof HistoryLoadError ? error.reason : 'unavailable' });
    });
    return () => { active = false; };
    // The request is described by its id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, id, attempt]);
  return {
    bars: plan?.segment?.bars,
    atHead: plan?.segment?.to === Infinity,
    incomplete: !!key && segment?.to === Infinity && (!!entry?.incomplete || !fresh(key)),
    // The dates the stretch covers with no bar missing: [from, to).
    from: plan?.segment?.from,
    to: plan?.segment?.to,
    loading: required && !!page && failure?.id !== page,
    limited: !!plan?.limited,
    error: required && !!page && failure?.id === page,
    // What failed, while `error`: the reason and the request, "head" or "before <date>" (the older bars of a scroll).
    failure: required && !!page && failure?.id === page ? { reason: failure.reason, range: request === 'head' ? 'head' :
      `before ${new Date(request!.before * 1000).toISOString().slice(0, 10)}` } : undefined,
    retry: () => {
      if (key && segment?.to === Infinity && entry?.incomplete && series.get(key) === entry) entry.expiresAt = 0;
      setFailure(undefined);
      setAttempt(value => value + 1);
    },
  };
}

/**
 * The bars of a timeframe from a stretch of its stored series [from, to): the intraday bases grouped by session in the
 * mode, the daily bars grouped by period. At the head they are followed by the session in progress while the stored
 * history lacks it: its minutes on the intraday timeframes, its provisional daily bar on the daily ones.
 */
export function timeframeBars(stored: readonly Bar[], timeframe: HistoryTimeframe, mode: SessionMode, from: number, to: number,
  live?: LiveSession): { bars: Bar[]; daily?: Bar[] } {
  if (isIntradayTimeframe(timeframe)) {
    const base = INTRADAY_BASES[intradayBase(timeframe)];
    const bars = to === Infinity ? withLiveSession(stored, live, minutes => base === 1 ? minutes : groupClock(minutes, base)) : stored;
    return { bars: intradayStretch(bars, intradayMinutes(timeframe), mode, from, to) };
  }
  const daily = (to === Infinity ? withProvisionalDaily(stored, live) : stored) as Bar[];
  if (timeframe === '1D') return { bars: daily, daily };
  return { bars: groupDaily(daily, timeframe, from, to, mode), daily };
}

// Reuse the plotted data when a live reply only advances the clock or repeats the same bars.
const groupedStretches = new WeakMap<readonly Bar[], { id: string; live?: LiveSession; result: ReturnType<typeof timeframeBars> }>();
function groupedStretch(segment: Segment, timeframe: HistoryTimeframe, mode: SessionMode, live?: LiveSession) {
  const id = `${timeframe}|${mode}|${segment.from}|${segment.to}`;
  const cached = groupedStretches.get(segment.bars);
  if (cached?.id === id) {
    const previous = cached.live;
    const unchanged = isIntradayTimeframe(timeframe)
      ? previous?.bars === live?.bars || !previous?.bars.length && !live?.bars.length
      : sameBar(previous?.previous, live?.previous) && sameBar(previous?.provisional, live?.provisional);
    if (unchanged) return cached.result;
  }
  const result = timeframeBars(segment.bars, timeframe, mode, segment.from, segment.to, live);
  groupedStretches.set(segment.bars, { id, live, result });
  return result;
}

/** The stored-series need behind a need of a timeframe, and how much more of the series a chart bar takes. */
export function sourceNeed(need: HistoryNeed, timeframe: HistoryTimeframe, mode: SessionMode): { need: HistoryNeed; scale: number } {
  if (isIntradayTimeframe(timeframe)) return { need: intradayNeed(need, timeframe, mode), scale: basePerBar(timeframe, mode) };
  const days = weekdaysPerBar(timeframe, mode);
  return days ? { need: dailyNeed(need, timeframe, mode), scale: days } : { need, scale: 1 };
}

export type ScrollBlock = { threshold: number; reserve: number };

/**
 * The block a historical scroll asks ahead, in bars of the series behind the timeframe: twice the visible candles,
 * asked once less than one screen of them is left beyond the view (and its warm-up). A request carries at most 5000
 * bars, so a larger block arrives in several.
 */
export function scrollBlock(visible: number, timeframe: HistoryTimeframe, mode: SessionMode): ScrollBlock {
  const { scale } = sourceNeed({ end: null, bars: 1 }, timeframe, mode);
  return { threshold: Math.ceil(visible * scale), reserve: Math.ceil(2 * visible * scale) };
}

/**
 * Bars of several series for the same need and timeframe, by symbol: the relative-strength benchmarks of a chart.
 * Like useChartRange, each series takes the stretch that holds the need from the browser cache and asks the service
 * only for what that stretch lacks; its bars are grouped like the chart's, with the session in progress.
 */
export function useBenchmarkRanges(symbols: readonly HistorySymbol[], timeframe?: HistoryTimeframe, need?: HistoryNeed, mode: SessionMode = 'regular') {
  const interval = timeframe && historyIntervalOf(timeframe);
  const stored = useMemo(() => need && timeframe ? sourceNeed(need, timeframe, mode).need : undefined, [timeframe, need, mode]);
  const unique = [...new Set(symbols)];
  const keys = interval && stored ? unique.map(symbol => keyOf(symbol, interval)) : [];
  useSeriesListeners(keys, stored);
  const sessions = useLiveSessions(keys.length ? unique : []);
  const sourceNeedOf = stored;
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const plans = keys.map(key => {
    const entry = series.get(key);
    return [key, planHistory(entry?.segments ?? [], sourceNeedOf!, fresh(key), range => !!entry?.answered.has(requestId(key, range)))] as const;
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
    const symbol = key.split('|')[0];
    next[symbol] = groupedStretch(segment, timeframe!, mode, sessions.get(symbol)).bars;
  }
  // The same object while the series are unchanged, so charts redraw only when bars arrive.
  const previous = useRef(next);
  const same = Object.keys(next).length === Object.keys(previous.current).length &&
    Object.entries(next).every(([symbol, value]) => previous.current[symbol] === value);
  if (!same) previous.current = next;
  return previous.current;
}

/**
 * The need of a relative-strength benchmark: the chart's need, widened to the dates of the chart bars it covers. An
 * asset with minutes or days without trades has fewer bars than its benchmark over the same dates; counting bars alone
 * would leave the benchmark short of the first bars the chart needs. The bars a liquid benchmark has from the first of
 * those bars to the last one are counted by session (Regular or Extended, early closes included); a daily timeframe
 * counts the weekdays, holidays before the app's calendar included, so it may ask for a few more.
 */
export function benchmarkNeed(bars: readonly Bar[], need: HistoryNeed, timeframe: HistoryTimeframe, mode: SessionMode): HistoryNeed {
  const end = need.end === null ? bars.length : countUntil(bars, need.end);
  const first = bars[Math.max(0, end - Math.ceil(need.bars))];
  const last = bars[end - 1];
  if (!first || !last) return need;
  const intraday = isIntradayTimeframe(timeframe);
  const size = intraday ? intradayMinutes(timeframe) : 0;
  let slots = 0;
  for (let day = Math.floor(first.time / 86400) * 86400; day <= last.time; day += 86400) {
    const limits = sessionLimits(day, intraday || mode === 'continuous' ? mode : 'regular');
    if (!limits) continue;
    if (!intraday) { slots++; continue; }
    // From the first needed bar on its day, through the last bar on its day: the benchmark's bars of those times.
    const start = day === Math.floor(first.time / 86400) * 86400 ? Math.max(limits.start, (first.time - day) / 60) : limits.start;
    const end = day === Math.floor(last.time / 86400) * 86400 ? Math.min(limits.end, (last.time - day) / 60 + size) : limits.end;
    if (end > start) slots += Math.ceil((end - start) / size);
  }
  // A daily period may be cut by the first needed date: one more.
  const spanned = intraday ? slots : Math.ceil(slots / (weekdaysPerBar(timeframe, mode) ?? 1)) + 1;
  return spanned > need.bars ? { end: need.end, bars: spanned } : need;
}

/**
 * The benchmark of the RS line of a crypto pair on an intraday timeframe: the benchmark's base bars (1m, 5m or 30m, the
 * chart's base) of the Regular session, on the New York clock, over the instants the chart bars of the need span, to
 * the end of the last one. Each chart bar is compared with the newest of them closed by its end (alignUtcBenchmark).
 */
export function utcBenchmarkNeed(bars: readonly Bar[], need: HistoryNeed, timeframe: IntradayTimeframe): { timeframe: IntradayTimeframe; need: HistoryNeed } {
  const base = intradayBase(timeframe);
  const baseStep = intradayMinutes(base) * 60;
  const end = need.end === null ? bars.length : countUntil(bars, need.end);
  const first = bars[Math.max(0, end - Math.ceil(need.bars))];
  const last = bars[end - 1];
  if (!first || !last) return { timeframe: base, need: { end: need.end === null ? null : exchangeChartTime(need.end), bars: need.bars } };
  const to = exchangeChartTime(last.time + intradayMinutes(timeframe) * 60) - baseStep;
  const counted = benchmarkNeed([{ time: exchangeChartTime(first.time) }, { time: to }] as Bar[], { end: null, bars: 2 }, base, 'regular');
  return { timeframe: base, need: { end: need.end === null ? null : to, bars: counted.bars } };
}

/**
 * Whether the benchmark's base bars cover the RS window of a crypto pair on an intraday timeframe: the first chart bar
 * of the need that ends in a Regular session finds the benchmark bar it is compared with. Bars outside the session have
 * no value, so a window of a weekend alone needs nothing more.
 */
export function coversUtcWindow(bars: readonly Bar[], bench: readonly Bar[] | undefined, need: HistoryNeed, timeframe: IntradayTimeframe) {
  if (!bench?.length) return false;
  const step = intradayMinutes(timeframe) * 60;
  const baseStep = intradayMinutes(intradayBase(timeframe)) * 60;
  const end = need.end === null ? bars.length : countUntil(bars, need.end);
  for (let i = Math.max(0, end - Math.ceil(need.bars)); i < end; i++) {
    const close = exchangeChartTime(bars[i].time + step);
    const day = Math.floor(close / 86_400) * 86_400;
    const limits = sessionLimits(day, 'regular');
    if (!limits || close <= day + limits.start * 60 || close > day + limits.end * 60) continue;
    return bench[0].time <= Math.max(day + limits.start * 60, close - baseStep);
  }
  return true;
}

/** Newest bars a grouped timeframe opens with, besides the visible ones and the indicators' warm-up. */
export const HISTORY_RECENT_BARS = 300;
// Most weekdays in one period of each grouped timeframe: the daily bars a period can hold, at most.
const WEEKDAYS: Partial<Record<HistoryTimeframe, number>> = {
  '2D': 2, '3D': 3, '1W': 5, '2W': 10, '1M': 23, '2M': 45, '3M': 66, '6M': 132, '12M': 262,
};
// A crypto pair trades every calendar day ('continuous' mode).
const CALENDAR_DAYS: Partial<Record<HistoryTimeframe, number>> = {
  '2D': 2, '3D': 3, '1W': 7, '2W': 14, '1M': 31, '2M': 62, '3M': 92, '6M': 184, '12M': 366,
};
/** Daily bars a period of the timeframe can hold, at most; undefined for timeframes with series of their own. */
export const weekdaysPerBar = (timeframe: HistoryTimeframe | undefined, mode?: SessionMode) =>
  timeframe && (mode === 'continuous' ? CALENDAR_DAYS : WEEKDAYS)[timeframe];

/**
 * The daily bars behind a need of a grouped timeframe: up to the end of the period that holds `end`, with as many
 * days as the periods can hold, plus one period to replace a first period cut by the edge of the loaded stretch.
 */
export function dailyNeed(need: HistoryNeed, timeframe: HistoryTimeframe, mode?: SessionMode): HistoryNeed {
  const days = weekdaysPerBar(timeframe, mode) ?? 1;
  const calendar = mode === 'continuous';
  return { end: need.end === null ? null : nextTimeframeStart(need.end, timeframe, calendar) - 1, bars: (Math.ceil(need.bars) + 1) * days };
}

/**
 * Groups a stretch of daily bars covering [from, to) into the timeframe's periods. A period the stretch cuts is left
 * out, so a bar never changes when older or newer days arrive: the first one unless the stretch starts with the
 * history or on the period's first day, the last one unless the stretch reaches the end of the period. At the head
 * (to = Infinity) the current period shows the closed sessions it has so far.
 */
export function groupDaily(daily: readonly Bar[], timeframe: HistoryTimeframe, from: number, to: number, mode?: SessionMode): Bar[] {
  const calendar = mode === 'continuous';
  const grouped = groupDailyBars(daily, timeframe, calendar);
  if (timeframe === '1D' || !grouped.length) return grouped;
  const start = from <= grouped[0].time ? 0 : 1;
  const end = to === Infinity || to >= nextTimeframeStart(grouped.at(-1)!.time, timeframe, calendar) ? grouped.length : grouped.length - 1;
  return grouped.slice(start, Math.max(start, end));
}

/**
 * Bars of one chart timeframe for a view. The daily timeframes group the symbol's daily bars and the intraday ones one
 * of its three intraday bases, so timeframes share series, cache and requests to the service. At the head the chart
 * also follows the session in progress (src/chart/liveSession.ts). `daily` holds the daily bars behind daily bars.
 */
export function useTimeframeRange(symbol?: HistorySymbol, timeframe?: HistoryTimeframe, need?: HistoryNeed, prefetch = false, mode: SessionMode = 'regular',
  recent = 0, visible = 0, sizedHead = false) {
  const source = useMemo(() => need && timeframe ? sourceNeed(need, timeframe, mode) : undefined, [timeframe, need, mode]);
  // `recent`: newest bars the chart shows when SQLite already holds them, beyond its need; never fetched for that alone.
  const storedTarget = recent && timeframe ? sourceNeed({ end: null, bars: recent }, timeframe, mode).need.bars : 0;
  // `visible`: candles on screen; with it, the historical scroll asks blocks sized by scrollBlock.
  const block = useMemo(() => visible && timeframe ? scrollBlock(visible, timeframe, mode) : undefined, [visible, timeframe, mode]);
  const range = useChartRange(symbol, timeframe && historyIntervalOf(timeframe), source?.need, prefetch, source?.scale ?? 1, storedTarget, block, sizedHead);
  // A view of the newest bars asks for its session along with its history, so the first drawing can hold both. A view
  // of a date follows the session only once its bars reach the head.
  const latest = !baseline && need?.end === null;
  const sessions = useLiveSessions(symbol && timeframe && (range.atHead || latest) ? [symbol] : []);
  const live = symbol ? sessions.get(symbol) : undefined;
  const result = useMemo(() => !range.bars || range.from === undefined || range.to === undefined || !timeframe ? undefined :
    groupedStretch({ from: range.from, to: range.to, bars: range.bars }, timeframe, mode, live), [timeframe, mode, range.bars, range.from, range.to, live]);
  // `baseBars`: bars of the stored series behind them, to tell a series without bars from a session without any.
  // `liveSession`: the session in progress joined to the bars, once its first answer is in. `liveStatus`: how the
  // request for it stands, for bars at the head (undefined elsewhere, where no session joins them). `liveReady`: that
  // request is over, with a session, without one or failed.
  const status = symbol && timeframe && range.atHead ? liveStatus(symbol) : undefined;
  return { ...range, bars: result?.bars, daily: result?.daily, baseBars: range.bars?.length, liveSession: live?.session, liveThrough: live?.through,
    live: range.atHead ? live : undefined, liveStatus: status, liveReady: status !== 'pending',
    // A retry of the history asks again for a failed session too, and an opening still on hold waits for both.
    retry: () => { range.retry(); if (symbol) retryLiveSession(symbol, true); } };
}

/** Browser cache figures, for tests and measurements. */
export function historyCacheStats() {
  const segments = [...series.values()].flatMap(item => item.segments);
  return {
    series: series.size, maxSeries, maxBars, fetches, storedFetches, evictions, receivedBars, revisionResets,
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
    resetDailyRevisions();
    series.clear();
    storedAsked.clear();
    log.length = 0;
    fetches = 0;
    storedFetches = 0;
    evictions = 0;
    receivedBars = 0;
    revisionResets = 0;
    lead = DEFAULT_LEAD_MS;
  }
  evict();
}
