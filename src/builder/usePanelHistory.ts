import { useMemo } from 'react';
import { builderPineMarket } from '../chart/builderPineMarket.ts';
import { historyPilot, sourceNeed, timeframeBars, useStoredRanges, type Segment, type StoredRange } from '../chart/historyPilot.ts';
import { HISTORY_DAILY_TIMEFRAMES, historyIntervalOf, historySymbolFor, isCryptoSymbol, type HistoryTimeframe } from '../chart/historyUniverse.ts';
import { INTRADAY_TIMEFRAMES, intradayMinutes } from '../chart/intraday.ts';
import { confirmedEnd, MAX_HISTORY_DEMANDS, type HistoryDemand } from '../eagle/historyDemand.ts';
import { periodKey, type Feed } from './pineMarket.ts';
import type { Prices } from './program/panelMessages.ts';

const frames = new Map<string, HistoryTimeframe>();
for (const frame of HISTORY_DAILY_TIMEFRAMES) frames.set(periodKey(frame), frame);
for (const frame of INTRADAY_TIMEFRAMES) frames.set(String(intradayMinutes(frame)), frame);

// Only request windows not already covered by the chart. Canonicalizing the list
// keeps repeated worker replies (including different orderings) from restarting it.
function demandKey(requests: readonly HistoryDemand[], base: Prices, cutoff: number) {
  const unique = new Map<string, HistoryDemand>();
  for (const { symbol, period, limit } of requests) {
    const key = JSON.stringify([symbol, periodKey(period)]);
    const old = unique.get(key);
    if (!old && unique.size >= MAX_HISTORY_DEMANDS) continue;
    if (!old || old.limit < limit) unique.set(key, { symbol, period, limit });
  }
  const feeds = [base, ...(base.feeds ?? [])];
  const pending = [...unique].filter(([, request]) => !feeds.some(feed => {
    if (feed.symbol !== request.symbol || periodKey(feed.period) !== periodKey(request.period)) return false;
    return confirmedEnd(feed.bars, cutoff) >= request.limit;
  }));
  return JSON.stringify(pending.sort(([a], [b]) => a.localeCompare(b)).map(([, request]) => request));
}

function planRanges(key: string) {
  const requests: HistoryDemand[] = JSON.parse(key);
  const ranges: StoredRange[] = [];
  const items = requests.map(request => {
    const symbol = historySymbolFor(request.symbol.trim().toUpperCase());
    const frame = frames.get(periodKey(request.period));
    const label = request.symbol + ' · ' + request.period;
    if (!historyPilot || !symbol || !frame || !Number.isInteger(request.limit) || request.limit < 1 || request.limit > 5000) {
      return { label };
    }
    const interval = historyIntervalOf(frame);
    const mode = isCryptoSymbol(symbol) ? 'continuous' : 'regular';
    const { bars } = sourceNeed({ end: null, bars: request.limit }, frame, mode).need;
    let index = ranges.findIndex(r => r.symbol === symbol && r.interval === interval);
    if (index < 0) index = ranges.push({ symbol, interval, bars }) - 1;
    else ranges[index].bars = Math.max(ranges[index].bars, bars);
    return { label, request, frame, index };
  });
  // Bound expansion into raw minutes/days for very long grouped timeframes.
  const budget = Math.min(12_500, Math.floor(120_000 / Math.max(1, ranges.length)));
  for (const range of ranges) range.bars = Math.min(range.bars, budget);
  return { ranges, items };
}

// Identical panels use the same converted candles until the cache replaces the
// segment. A daily series shared by D/W/M only needs one set of network pages.
const converted = new WeakMap<Segment, Map<HistoryTimeframe, Feed['bars']>>();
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

function closedBars(segment: Segment, symbol: string, frame: HistoryTimeframe) {
  let cache = converted.get(segment);
  const prior = cache?.get(frame);
  if (prior) return prior;
  const utc = isCryptoSymbol(symbol);
  const mode = utc ? 'continuous' : 'regular';
  const recent = segment.bars.slice(-12_500);
  const from = recent.length < segment.bars.length ? recent[0].time : segment.from;
  const { bars } = timeframeBars(recent, frame, mode, from, segment.to);
  if (!bars.length) return [];
  const input = { symbol, timeframe: frame, utc, extended: false, bars, daily: [] };
  const series = builderPineMarket(input).bars;
  // A grouped week must not close just because Friday has elapsed if the
  // underlying daily history currently ends on Thursday.
  const interval = historyIntervalOf(frame);
  const end = interval === frame ? series.at(-1)!.closeTime! : builderPineMarket({
    ...input, timeframe: interval, bars: recent.slice(-1), extended: true,
  }).bars[0].closeTime!;
  const closed = series.slice(0, confirmedEnd(series, Math.min(end, Date.now() - 1)));
  if (!cache) converted.set(segment, cache = new Map());
  cache.set(frame, closed);
  return closed;
}

export function usePanelHistory(requests: readonly HistoryDemand[], base: Prices) {
  const cutoff = Math.min(base.bars.at(-1)?.closeTime ?? Infinity, (base.liveThrough ?? Infinity) - 1);
  const key = demandKey(requests, base, cutoff);
  const { ranges, items } = useMemo(() => planRanges(key), [key]);
  const { segments, loading, retry } = useStoredRanges(ranges);
  return useMemo(() => {
    const feeds: Feed[] = [], missing: string[] = [];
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
        const bars = closedBars(segment, ranges[index].symbol, frame);
        const end = confirmedEnd(bars, cutoff);
        if (end) feeds.push({ symbol, period, bars: windowOf(bars, end, limit) });
        if (end >= limit) continue;
      } catch {
        // A malformed or unavailable series must not suppress the other symbols.
      }
      missing.push(label);
      incomplete.add(index);
    }
    return { feeds, loading, missing, retry: incomplete.size ? () => retry(incomplete) : undefined };
  }, [ranges, items, segments, loading, retry, cutoff]);
}
