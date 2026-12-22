import { isIntraday, timeframeCount, timeframeSeconds } from './timeframes.ts';
import type { Timeframe } from './timeframes.ts';

export type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };

export function sameBar(a: Bar | undefined, b: Bar | undefined): boolean {
  return a === b || !!a && !!b && a.time === b.time && a.open === b.open && a.high === b.high &&
    a.low === b.low && a.close === b.close && a.volume === b.volume;
}

const ONE_DAY = 86400;
const MARKET_OPEN = 9.5 * 3600;
const MARKET_CLOSE = 16 * 3600;

const marketClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' });
const displayClocks = new Map<string, Intl.DateTimeFormat>();

function exchangeOffset(time: number) {
  const offset = marketClock.formatToParts(time * 1000).find(part => part.type === 'timeZoneName')?.value;
  return (Number(offset?.replace('GMT', '')) || 0) * 3600;
}

export const exchangeChartTime = (time: number) => time + exchangeOffset(time);
/** The UTC seconds of an exchange wall time: the inverse of exchangeChartTime. */
export const exchangeInstant = (time: number) => time - exchangeOffset(time - exchangeOffset(time));

// Convert the exchange wall time for display while preserving the original session buckets. `utc`: the chart
// time is a UTC wall time instead (a crypto pair).
export function displayChartTime(time: number, zone: string, utc = false) {
  if (zone === 'America/New_York' && !utc) return time;
  const offset = utc ? 0 : exchangeOffset(time);
  let clock = displayClocks.get(zone);
  if (!clock) {
    clock = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    displayClocks.set(zone, clock);
  }
  const parts = Object.fromEntries(clock.formatToParts((time - offset) * 1000).map(part => [part.type, Number(part.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) / 1000;
}

export function extendedSessionBands(bars: Bar[], pre: string, post: string) {
  const bands: { from: number; to: number; color: string }[] = [];
  bars.forEach((bar, index) => {
    const clock = bar.time % ONE_DAY;
    const color = clock < MARKET_OPEN ? pre : clock >= MARKET_CLOSE ? post : null;
    if (!color) return;
    const prior = bands.at(-1);
    if (prior?.to === index - 1 && prior.color === color && Math.floor(bars[index - 1].time / ONE_DAY) === Math.floor(bar.time / ONE_DAY)) {
      prior.to = index;
    } else bands.push({ from: index, to: index, color });
  });
  return bands;
}

/**
 * Start of the period of a timeframe that holds `time`. `calendar`: a crypto pair's continuous calendar, where intraday
 * bars follow the clock from midnight and 2D and 3D count calendar days, weekends included.
 */
export function timeframeStart(time: number, timeframe: Timeframe, calendar = false) {
  const day = Math.floor(time / ONE_DAY) * ONE_DAY;
  if (calendar && isIntraday(timeframe)) return Math.floor(time / timeframeSeconds(timeframe)) * timeframeSeconds(timeframe);
  if (calendar && timeframe.endsWith('D') && timeframe !== '1D') {
    const index = Math.round(day / ONE_DAY) - EPOCH_MONDAY;
    return (EPOCH_MONDAY + index - floorMod(index, timeframeCount(timeframe))) * ONE_DAY;
  }
  if (isIntraday(timeframe)) {
    const clock = time - day;
    const start = clock < MARKET_OPEN ? 4 * 3600 : clock < MARKET_CLOSE ? MARKET_OPEN : MARKET_CLOSE;
    const step = timeframeSeconds(timeframe);
    return day + start + Math.floor((clock - start) / step) * step;
  }
  if (timeframe === '1D') return day;
  if (timeframe.endsWith('D')) {
    // Blocks of weekdays counted from a fixed Monday, so a block never changes when older history arrives. A holiday
    // only shortens its block; Saturday and Sunday join the block of the Friday before them.
    const span = timeframeCount(timeframe);
    const index = weekdayIndex(day);
    return weekdayTime(index - floorMod(index, span));
  }
  const date = new Date(day * 1000);
  if (timeframe.endsWith('W')) {
    // Weeks start on Monday; longer spans count weeks from the same fixed Monday and are dated by their first Monday.
    const weekStart = day - ((date.getUTCDay() + 6) % 7) * ONE_DAY;
    const weeks = timeframeCount(timeframe);
    const index = Math.round(weekStart / ONE_DAY - EPOCH_MONDAY) / 7;
    return (EPOCH_MONDAY + (index - floorMod(index, weeks)) * 7) * ONE_DAY;
  }
  // Match Pine's continuous month index. Restarting in January overlaps the
  // preceding block whenever its length does not divide twelve (e.g. 5M).
  const month = date.getUTCMonth();
  const index = date.getUTCFullYear() * 12 + month;
  return Date.UTC(date.getUTCFullYear(), month - floorMod(index, timeframeCount(timeframe)), 1) / 1000;
}

const floorMod = (value: number, span: number) => ((value % span) + span) % span;
const EPOCH_MONDAY = 4; // 1970-01-05, in days since the epoch
/** Weekdays since 1970-01-05 (a Monday); Saturday and Sunday count as the Friday before them. */
function weekdayIndex(day: number) {
  const days = Math.round(day / ONE_DAY) - EPOCH_MONDAY;
  return Math.floor(days / 7) * 5 + Math.min(4, floorMod(days, 7));
}
const weekdayTime = (index: number) => (EPOCH_MONDAY + Math.floor(index / 5) * 7 + floorMod(index, 5)) * ONE_DAY;

/** Start of the period after the one that holds `time`, for daily and longer timeframes. */
export function nextTimeframeStart(time: number, timeframe: Timeframe, calendar = false) {
  const start = timeframeStart(time, timeframe, calendar);
  const count = timeframeCount(timeframe);
  if (calendar && timeframe.endsWith('D')) return start + count * ONE_DAY;
  if (timeframe.endsWith('D')) return weekdayTime(weekdayIndex(start) + count);
  if (timeframe.endsWith('W')) return start + count * 7 * ONE_DAY;
  const date = new Date(start * 1000);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1) / 1000;
}

export function groupDailyBars(bars: readonly Bar[], timeframe: Timeframe, calendar = false) {
  if (timeframe === '1D') return bars.slice();
  const output: Bar[] = [];
  for (const bar of bars) {
    const time = timeframeStart(bar.time, timeframe, calendar);
    const previous = output.at(-1);
    if (previous?.time !== time) {
      output.push({ ...bar, time });
      continue;
    }
    previous.high = Math.max(previous.high, bar.high);
    previous.low = Math.min(previous.low, bar.low);
    previous.close = bar.close;
    previous.volume += bar.volume;
  }
  return output;
}
