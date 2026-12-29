import { timeframeStart } from './barAggregation.ts';
import type { Timeframe } from './timeframes.ts';

export type StaticRange =
  | { kind: 'fill'; barWidth: number; gap: number }
  | { kind: 'recent'; years: number; months: number; days: number; custom?: true }
  | { kind: 'dates'; start: string; end: string };

export const DEFAULT_STATIC_RANGE: StaticRange = { kind: 'fill', barWidth: 5, gap: 2 };
export const STATIC_PERIODS = ['1m', '2m', '5m', '10m', '15m', '30m', '1h', '2h', '1D', '1W', '1M', '12M'] as const;
export const STATIC_PRESETS = [
  ['1 Day', 0, 0, 1], ['5 Days', 0, 0, 5], ['1 Month', 0, 1, 0], ['3 Months', 0, 3, 0],
  ['6 Months', 0, 6, 0], ['1 Year', 1, 0, 0], ['3 Years', 3, 0, 0], ['5 Years', 5, 0, 0],
  ['10 Years', 10, 0, 0], ['20 Years', 20, 0, 0], ['50 Years', 50, 0, 0], ['100 Years', 100, 0, 0],
] as const;

const DAY = 86400;
const bounded = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
export const MAX_STATIC_MARGIN = 100;
export const validStaticMargin = (value?: number) => value === undefined || bounded(value, 0, MAX_STATIC_MARGIN);
const dateOnly = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);
const dateTime = (date: string) => Date.parse(date + 'T00:00:00Z') / 1000;
const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(dateTime(date)) && dateOnly(dateTime(date)) === date;

export function validStaticRange(range?: StaticRange) {
  if (range === undefined) return true;
  if (!range) return false;
  switch (range.kind) {
    case 'fill': return bounded(range.barWidth, 1, 40) && bounded(range.gap, 0, 20);
    case 'recent': return bounded(range.years, 0, 100) && bounded(range.months, 0, 120) && bounded(range.days, 0, 3650) && (range.custom === undefined || range.custom === true);
    case 'dates': return validDate(range.start) && validDate(range.end) && range.start <= range.end;
    default: return false;
  }
}

function recentStart(time: number, years: number, months: number, days: number) {
  const end = new Date(time * 1000);
  const target = new Date(Date.UTC(end.getUTCFullYear() - years, end.getUTCMonth() - months, 1));
  const monthEnd = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(end.getUTCDate(), monthEnd));
  return target.getTime() / 1000 - Math.max(0, days - (years || months ? 0 : 1)) * DAY;
}

export function defaultStaticDates(bars: readonly { time: number }[]): Extract<StaticRange, { kind: 'dates' }> {
  const last = bars.at(-1)?.time ?? Date.now() / 1000;
  return { kind: 'dates', start: dateOnly(Math.max(bars[0]?.time ?? 0, recentStart(last, 0, 6, 0))), end: dateOnly(last) };
}

export function staticViewport(range: StaticRange, bars: readonly { time: number }[], grouped?: Timeframe, calendar = false) {
  if (range.kind === 'fill') return { spacing: range.barWidth + range.gap };
  const last = bars.at(-1)?.time;
  if (last === undefined) return null;
  const start = range.kind === 'dates' ? dateTime(range.start) : recentStart(last, range.years, range.months, range.days);
  const end = range.kind === 'dates' ? dateTime(range.end) + DAY : Math.floor(last / DAY) * DAY + DAY;
  const first = grouped ? timeframeStart(start, grouped, calendar) : start;
  const from = bars.findIndex(bar => bar.time >= first && bar.time < end);
  return from < 0 ? null : { from, to: bars.findLastIndex(bar => bar.time < end) };
}
