import { useMemo } from 'react';
import { builderPineMarket } from '../chart/builderPineMarket.ts';
import { historyPilot, sourceNeed, timeframeBars, useStoredRanges, type Segment, type StoredRange } from '../chart/historyPilot.ts';
import { HISTORY_DAILY_TIMEFRAMES, historyIntervalOf, historySymbolFor, isCryptoSymbol, type HistoryTimeframe } from '../chart/historyUniverse.ts';
import { INTRADAY_BASES, INTRADAY_TIMEFRAMES, intradayMinutes, intradayStretch, type IntradayBase } from '../chart/intraday.ts';
import { confirmedEnd, MAX_HISTORY_BARS, MAX_HISTORY_DEMANDS, reserveHistory, type HistoryDemand } from '../eagle/historyDemand.ts';
import { periodKey, type Feed } from './pineMarket.ts';
import type { Prices } from './program/panelMessages.ts';

const frames = new Map<string, HistoryTimeframe>();
type PanelFrame = HistoryTimeframe | number;
const maxSourceBars = 12_500;
for (const frame of HISTORY_DAILY_TIMEFRAMES) frames.set(periodKey(frame), frame);
for (const frame of INTRADAY_TIMEFRAMES) frames.set(String(intradayMinutes(frame)), frame);

// A custom minute count never crosses the network. Only a native base whose
// candles fit wholly inside the requested buckets can supply the aggregation.
function minuteBase(minutes: number): IntradayBase {
  return minutes % 30 === 0 ? '30m' : minutes % 5 === 0 ? '5m' : '1m';
}

// Only request windows not already covered by the chart. Canonicalizing the list
// keeps repeated worker replies (including different orderings) from restarting it.
function demandKey(requests: readonly HistoryDemand[], base: Prices, cutoff: number) {
  const unique = new Map<string, HistoryDemand>();
  try {
    for (const request of requests) reserveHistory(unique, request);
  } catch (error) {
    // Reject the whole invalid batch before starting any network work.
    return JSON.stringify({ error: error instanceof Error ? error.message : 'Invalid history request.' });
  }
  const feeds = [base, ...(base.feeds ?? [])];
  const pending = [...unique].filter(([, request]) => !feeds.some(feed => {
    if (feed.symbol !== request.symbol || periodKey(feed.period) !== periodKey(request.period)) return false;
    return confirmedEnd(feed.bars, cutoff) >= request.limit;
  }));
  return JSON.stringify({ requests: pending.sort(([a], [b]) => a.localeCompare(b)).map(([, request]) => request) });
}

function planRanges(key: string) {
  const { requests = [], error }: { requests?: HistoryDemand[]; error?: string } = JSON.parse(key);
  const ranges: (StoredRange & { minimum: number })[] = [];
  const items = requests.map(request => {
    const symbol = historySymbolFor(request.symbol.trim().toUpperCase());
    // reserveHistory has already validated whole minutes in [1, 1440].
    const frame = frames.get(periodKey(request.period)) ?? (/^\d+$/.test(request.period) ? Number(request.period) : undefined);
    const label = request.symbol + ' · ' + request.period;
    if (!historyPilot || !symbol || !frame) return { label };
    const base = typeof frame === 'number' ? minuteBase(frame) : frame;
    const interval = historyIntervalOf(base);
    const mode = isCryptoSymbol(symbol) ? 'continuous' : 'regular';
    const session = mode === 'continuous' ? 1440 : 390;
    const multiple = typeof frame === 'number' ? Math.min(frame, session) / INTRADAY_BASES[minuteBase(frame)] : 1;
    const bars = sourceNeed({ end: null, bars: request.limit }, base, mode).need.bars * multiple;
    let index = ranges.findIndex(r => r.symbol === symbol && r.interval === interval);
    if (index < 0) index = ranges.push({ symbol, interval, bars, minimum: request.limit }) - 1;
    else {
      ranges[index].bars = Math.max(ranges[index].bars, bars);
      ranges[index].minimum = Math.max(ranges[index].minimum, request.limit);
    }
    return { label, request, frame, index };
  });
  // Reserve each lookback first. Only the extra raw bars needed for grouping
  // compete for the remaining budget, so short series cannot starve a long one.
  let spare = MAX_HISTORY_BARS - ranges.reduce((sum, range) => sum + range.minimum, 0);
  const extra = (r: typeof ranges[number]) => Math.min(r.bars, maxSourceBars) - r.minimum;
  const grouped = ranges.filter(range => extra(range) > 0).sort((a, b) => extra(a) - extra(b));
  grouped.forEach((range, i) => {
    const granted = Math.min(extra(range), Math.floor(spare / (grouped.length - i)));
    range.bars = range.minimum + granted;
    spare -= granted;
  });
  return { ranges, items, error };
}

// Identical panels use the same converted candles until the cache replaces the
// segment. A daily series shared by D/W/M only needs one set of network pages.
const converted = new WeakMap<Segment, Map<PanelFrame, { bars: Feed['bars']; all: boolean }>>();
const windows = new WeakMap<Feed['bars'], Map<string, Feed['bars']>>();

// Keep references across additions to the requested set. The host then only
// transfers the new series, not the untouched series already inside its worker.
function windowOf(bars: Feed['bars'], end: number, limit: number) {
  const start = Math.max(0, end - limit);
  if (!start && end === bars.length) return bars;
  const key = start + ':' + end;
  let cache = windows.get(bars);
  if (!cache) windows.set(bars, cache = new Map());
  let slice = cache.get(key);
  if (!slice) {
    if (cache.size >= 8) cache.delete(cache.keys().next().value!);
    cache.set(key, slice = bars.slice(start, end));
  }
  return slice;
}

function closedBars(segment: Segment, symbol: string, frame: PanelFrame, limit: number, cutoff: number) {
  let cache = converted.get(segment);
  const prior = cache?.get(frame);
  if (prior && (prior.all || confirmedEnd(prior.bars, cutoff) >= limit)) return prior.bars;
  const utc = isCryptoSymbol(symbol);
  const mode = utc ? 'continuous' : 'regular';
  const recent = segment.bars.slice(-maxSourceBars);
  const from = recent.length < segment.bars.length ? recent[0].time : segment.from;
  const interval = typeof frame === 'number' ? minuteBase(frame) : historyIntervalOf(frame);
  if (typeof frame === 'number') {
    const step = INTRADAY_BASES[minuteBase(frame)] * 60;
    if (recent.some((bar, i) => !Number.isSafeInteger(bar.time) || bar.time % step !== 0 ||
        (i > 0 && bar.time <= recent[i-1].time) || ![bar.open,bar.high,bar.low,bar.close,bar.volume].every(Number.isFinite))) return [];
  }
  const bars = typeof frame === 'number' ? intradayStretch(recent, frame, mode, from, segment.to)
    : timeframeBars(recent, frame, mode, from, segment.to).bars;
  if (!bars.length) return [];
  // A native page can be much larger than the requested window. Convert just
  // the newest rows plus a possibly open candle. A historical chart cutoff
  // or a subsequent deeper request can still use the full cached page.
  const timeframe = typeof frame === 'number' ? `${frame}m` as const : frame;
  const input = { symbol, timeframe, utc, extended: false, bars: bars.slice(-limit - 1), daily: [] };
  let series = builderPineMarket(input).bars;
  // A grouped week must not close just because Friday has elapsed if the
  // underlying daily history currently ends on Thursday.
  const end = interval === frame ? series.at(-1)!.closeTime! : builderPineMarket({
    ...input, timeframe: interval, bars: recent.slice(-1), extended: true,
  }).bars[0].closeTime!;
  const through = Math.min(end, Date.now() - 1);
  if (series.length < bars.length && confirmedEnd(series, Math.min(through, cutoff)) < limit) {
    series = builderPineMarket({ ...input, bars }).bars;
  }
  const closed = series.slice(0, confirmedEnd(series, through));
  if (!cache) converted.set(segment, cache = new Map());
  if (cache.size >= MAX_HISTORY_DEMANDS && !cache.has(frame)) cache.delete(cache.keys().next().value!);
  cache.set(frame, { bars: closed, all: series.length === bars.length });
  return closed;
}

export function usePanelHistory(requests: readonly HistoryDemand[], base: Prices) {
  const cutoff = Math.min(base.bars.at(-1)?.closeTime ?? Infinity, (base.liveThrough ?? Infinity) - 1);
  const key = useMemo(() => demandKey(requests, base, cutoff), [requests, base, cutoff]);
  const { ranges, items, error } = useMemo(() => planRanges(key), [key]);
  const { segments, loading, retry, incomplete: stale } = useStoredRanges(ranges);
  return useMemo(() => {
    const feeds: Feed[] = [], missing: string[] = error ? [error] : [];
    const incomplete = new Set<number>();
    if (!loading) for (const item of items) {
      const { request, frame, index, label } = item;
      const segment = index === undefined ? undefined : segments?.[index];
      if (index === undefined) {
        missing.push(label);
        continue;
      }
      if (segment?.bars.length) try {
        const { symbol, period, limit } = request;
        const bars = closedBars(segment, ranges[index].symbol, frame, limit, cutoff);
        const end = confirmedEnd(bars, cutoff);
        if (end) feeds.push({ symbol, period, bars: windowOf(bars, end, limit), ...(stale.has(index) && { incomplete: true }) });
        if (end >= limit && !stale.has(index)) continue;
      } catch {
        // A malformed or unavailable series must not suppress the other symbols.
      }
      missing.push(label);
      incomplete.add(index);
    }
    return { feeds, loading, missing, retry: incomplete.size ? () => retry(incomplete) : undefined };
  }, [ranges, items, error, segments, loading, retry, cutoff, stale]);
}
