// Intraday bars of the history pilot (docs/requirements.md, "Gráfico — intervalos intraday"), shared by the chart and
// the history service. Alpaca bars are stored in three bases (1m, 5m and 30m, extended hours) and every intraday
// timeframe is grouped from one of them within each New York session. Times are chart times: New York wall-clock
// instants written as UTC seconds, so a bar's date and minute of the day come straight from its time. Crypto pairs use
// the 'continuous' mode instead: UTC instants, and every day is one session from midnight to midnight.
import { usRegularClose } from '../dashboard/marketSessions.ts';
import type { Bar } from './barAggregation.ts';
import type { HistoryNeed } from './chartView.ts';

export type SessionMode = 'regular' | 'extended' | 'continuous';
/** Stored intraday series and their minutes. */
export const INTRADAY_BASES = { '1m': 1, '5m': 5, '30m': 30 } as const;
export type IntradayBase = keyof typeof INTRADAY_BASES;
export const INTRADAY_TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h'] as const;
export const STATIC_INTRADAY_TIMEFRAMES = ['2m', '10m'] as const;
export type IntradayTimeframe = typeof INTRADAY_TIMEFRAMES[number] | typeof STATIC_INTRADAY_TIMEFRAMES[number];

const DAY = 86_400;
const OPEN = 570; // 9:30
const PRE = 240; // 4:00
const POST = 240; // The post-market ends four hours after the close.

export const isIntradayTimeframe = (value: unknown): value is IntradayTimeframe =>
  INTRADAY_TIMEFRAMES.some(item => item === value) || STATIC_INTRADAY_TIMEFRAMES.some(item => item === value);
export const intradayMinutes = (timeframe: IntradayTimeframe) => Number(timeframe.slice(0, -1)) * (timeframe.endsWith('h') ? 60 : 1);
/** The base a timeframe is grouped from: the coarsest one whose bars never cross the timeframe's boundaries. */
export function intradayBase(timeframe: IntradayTimeframe): IntradayBase {
  const minutes = intradayMinutes(timeframe);
  return minutes % 30 === 0 ? '30m' : minutes % 5 === 0 ? '5m' : '1m';
}

// NYSE 13:00 closes before the calendar of marketSessions.ts (2026 on). Holidays need no entry: they have no bars.
// To confirm against the NYSE archive.
const EARLY_CLOSES = new Set([
  '2016-11-25', '2017-07-03', '2017-11-24', '2018-07-03', '2018-11-23', '2018-12-24', '2019-07-03', '2019-11-29',
  '2019-12-24', '2020-11-27', '2020-12-24', '2021-11-26', '2022-11-25', '2023-07-03', '2023-11-24', '2024-07-03',
  '2024-11-29', '2024-12-24', '2025-07-03', '2025-11-28', '2025-12-24',
]);
const closes = new Map<number, number | null>();
/** Regular close of a day (chart time of its midnight) in New York minutes; null on weekends and holidays. */
function regularClose(day: number): number | null {
  let close = closes.get(day);
  if (close !== undefined) return close;
  const date = new Date(day * 1000).toISOString().slice(0, 10);
  const known = usRegularClose(date);
  const weekday = new Date(day * 1000).getUTCDay();
  close = known !== undefined ? known : weekday === 0 || weekday === 6 ? null : EARLY_CLOSES.has(date) ? 780 : 960;
  if (closes.size > 20_000) closes.clear();
  closes.set(day, close);
  return close;
}

/**
 * [start, end) of a mode on a day, in minutes of its clock: 9:30 to the close, or 4:00 to the end of the post-market, in
 * New York; the whole UTC day, weekends included, when continuous.
 */
export function sessionLimits(day: number, mode: SessionMode) {
  if (mode === 'continuous') return { start: 0, end: 1440 };
  const close = regularClose(day);
  if (close === null) return null;
  return mode === 'regular' ? { start: OPEN, end: close } : { start: PRE, end: close + POST };
}

/** The bucket of a timeframe holding a bar time: chart times [start, end). Null outside the mode's session. */
export function intradayBucket(time: number, minutes: number, mode: SessionMode) {
  const day = Math.floor(time / DAY) * DAY;
  const limits = sessionLimits(day, mode);
  const minute = (time - day) / 60;
  if (!limits || minute < limits.start || minute >= limits.end) return null;
  const start = limits.start + Math.floor((minute - limits.start) / minutes) * minutes;
  return { start: day + start * 60, end: day + Math.min(start + minutes, limits.end) * 60 };
}

/**
 * Groups base bars (oldest first) into a timeframe within each session of the mode: anchored at 9:30 (regular) or 4:00
 * (extended), the last bar cut at the close, the count started again every session. Bars outside the mode's session
 * are left out and minutes without trades produce no bar.
 */
export function groupIntraday(bars: readonly Bar[], minutes: number, mode: SessionMode): Bar[] {
  const out: Bar[] = [];
  let current: Bar | undefined;
  for (const bar of bars) {
    const bucket = intradayBucket(bar.time, minutes, mode);
    if (!bucket) continue;
    if (current?.time !== bucket.start) {
      current = { time: bucket.start, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume };
      out.push(current);
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
    }
  }
  return out;
}

/**
 * The bars of a loaded stretch [from, to) of a base: a bucket cut by an edge of the stretch is left out, so a bar never
 * changes when more of the base arrives. The newest stretch (`to` Infinity) keeps its last bucket: the forming bar.
 */
export function intradayStretch(bars: readonly Bar[], minutes: number, mode: SessionMode, from: number, to: number): Bar[] {
  const grouped = groupIntraday(bars, minutes, mode);
  if (!grouped.length) return grouped;
  const first = grouped[0].time;
  const last = intradayBucket(grouped.at(-1)!.time, minutes, mode)!;
  const keepFirst = from <= first;
  const keepLast = to === Infinity || to >= last.end;
  return grouped.slice(keepFirst ? 0 : 1, keepLast ? undefined : -1);
}

/** Clock-aligned bars of a coarser base from a finer one, as Alpaca builds them (5m from 1m, 30m from 1m or 5m). */
export function groupClock(bars: readonly Bar[], minutes: number): Bar[] {
  const out: Bar[] = [];
  let current: Bar | undefined;
  const size = minutes * 60;
  for (const bar of bars) {
    const start = Math.floor(bar.time / size) * size;
    if (current?.time !== start) {
      current = { time: start, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume };
      out.push(current);
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
    }
  }
  return out;
}

/**
 * The base bars that show a need in a timeframe: for each bar of the timeframe, the base bars of a session (stored with
 * extended hours) divided by the timeframe's bars per session in the mode, plus one bar of margin. A need at a date
 * reaches the end of the bar that holds it.
 */
export function intradayNeed(need: HistoryNeed, timeframe: IntradayTimeframe, mode: SessionMode): HistoryNeed {
  const minutes = intradayMinutes(timeframe);
  return { end: need.end === null ? null : need.end + minutes * 60 - 1, bars: (Math.ceil(need.bars) + 1) * basePerBar(timeframe, mode) };
}
/** Stored base bars behind one bar of the timeframe, at most: a full stored session over the mode's bars per session. */
export function basePerBar(timeframe: IntradayTimeframe, mode: SessionMode) {
  const minutes = intradayMinutes(timeframe);
  const stored = mode === 'continuous' ? 1440 : 960;
  const perSession = Math.ceil((mode === 'regular' ? 390 : stored) / minutes);
  return Math.ceil(stored / INTRADAY_BASES[intradayBase(timeframe)] / perSession);
}

/**
 * The daily bar of a session in progress, from its minutes so far: open, high, low and close of the regular session
 * and the volume of every minute, as Alpaca's official daily counts the extended day. Undefined before the open. A
 * crypto day ('continuous') takes its prices from every minute.
 */
export function provisionalDaily(minutes: readonly Bar[], day: number, mode: 'regular' | 'continuous' = 'regular'): Bar | undefined {
  let daily: Bar | undefined;
  let volume = 0;
  for (const bar of minutes) {
    if (bar.time < day || bar.time >= day + DAY) continue;
    volume += bar.volume;
    if (!intradayBucket(bar.time, 1, mode)) continue;
    if (!daily) daily = { time: day, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: 0 };
    else {
      daily.high = Math.max(daily.high, bar.high);
      daily.low = Math.min(daily.low, bar.low);
      daily.close = bar.close;
    }
  }
  return daily && { ...daily, volume };
}

export function sameBar(a: Bar | undefined, b: Bar | undefined): boolean {
  return a === b || !!a && !!b && a.time === b.time && a.open === b.open && a.high === b.high &&
    a.low === b.low && a.close === b.close && a.volume === b.volume;
}

/** Replaces corrected bars by their time and keeps the existing data on an identical reply. */
export function upsertBars(held: readonly Bar[], received: readonly Bar[]): Bar[] {
  if (!received.length) return held as Bar[];
  const byTime = new Map(held.map(bar => [bar.time, bar]));
  let changed = false;
  for (const bar of received) {
    if (sameBar(byTime.get(bar.time), bar)) continue;
    byTime.set(bar.time, bar);
    changed = true;
  }
  return changed ? [...byTime.values()].sort((a, b) => a.time - b.time) : held as Bar[];
}
