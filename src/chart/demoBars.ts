import type { Timeframe } from './chartSettings.ts';

export type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };

const ONE_DAY = 86400;
const BAR_COUNT = 360;
const LAST_DAY = Date.UTC(2026, 10, 27) / 1000;

/** Bounded, repeatable OHLCV for the chart migration preview. */
export function demoBars(symbol: string): Bar[] {
  let seed = 5381;
  for (const character of symbol) seed = (Math.imul(seed, 33) ^ character.charCodeAt(0)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  const days: number[] = [];
  for (let time = LAST_DAY; days.length < BAR_COUNT; time -= ONE_DAY) {
    const weekday = new Date(time * 1000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(time);
  }

  let previous = 45 + random() * 65;
  return days.reverse().map((time, index) => {
    const open = previous * (1 + (random() - 0.5) * 0.016);
    const change = (random() - 0.48) * 0.043 + Math.sin(index / 18) * 0.0045;
    const close = open * (1 + change);
    previous = close;
    return {
      time, open, close,
      high: Math.max(open, close) * (1 + random() * 0.017),
      low: Math.min(open, close) * (1 - random() * 0.017),
      volume: Math.round(300000 + random() * 900000 + Math.abs(change) * 35000000),
    };
  });
}

const FIVE_MINUTES = 300;
const MARKET_BARS = 78;
const MARKET_OPEN = 9.5 * 3600;
const MARKET_CLOSE = 16 * 3600;
const volumeWeights = Array.from({ length: MARKET_BARS }, (_, index) =>
  1 + 3 * Math.pow(Math.cos(Math.PI * index / (MARKET_BARS - 1)), 4));
const totalWeight = volumeWeights.reduce((total, weight) => total + weight, 0);

// Intraday bars use New York wall-clock time, as expected by the chart studies.
function intradayBars(days: Bar[], extended: boolean) {
  return days.slice(-15).flatMap(day => {
    let open = day.open;
    let remaining = day.volume;
    const regular = volumeWeights.map((weight, index) => {
      const progress = (index + 1) / MARKET_BARS;
      const base = day.open + (day.close - day.open) * progress;
      const swing = (day.high - day.low) * 0.14 * Math.sin(progress * Math.PI) * Math.sin(index / 3 + day.time);
      const close = index === MARKET_BARS - 1 ? day.close : Math.min(day.high, Math.max(day.low, base + swing));
      const range = (day.high - day.low) * 0.025;
      const high = index === 18 ? day.high : Math.min(day.high, Math.max(open, close) + range);
      const low = index === 39 ? day.low : Math.max(day.low, Math.min(open, close) - range);
      const volume = index === MARKET_BARS - 1 ? remaining : Math.floor(day.volume * weight / totalWeight);
      const bar = { time: day.time + MARKET_OPEN + index * FIVE_MINUTES, open, high, low, close, volume };
      open = close;
      remaining -= volume;
      return bar;
    });
    if (!extended) return regular;
    const session = (price: number, start: number, count: number, pre: boolean) => Array.from({ length: count }, (_, index) => {
      const move = (step: number) => price * (1 + Math.sin(step / 3) * Math.sin(Math.PI * step / count) * 0.002);
      const open = move(index);
      const close = index === count - 1 && pre ? price : move(index + 1);
      return { time: day.time + start + index * FIVE_MINUTES, open, close,
        high: Math.max(open, close) * 1.0003, low: Math.min(open, close) * 0.9997, volume: Math.floor(day.volume / 2400) };
    });
    return [...session(day.open, 4 * 3600, 66, true), ...regular, ...session(day.close, MARKET_CLOSE, 48, false)];
  });
}

const marketClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' });
const displayClocks = new Map<string, Intl.DateTimeFormat>();

function exchangeOffset(time: number) {
  const offset = marketClock.formatToParts(time * 1000).find(part => part.type === 'timeZoneName')?.value;
  return (Number(offset?.replace('GMT', '')) || 0) * 3600;
}

export const exchangeChartTime = (time: number) => time + exchangeOffset(time);

// Convert a fixture's exchange wall time for display while preserving the original session buckets.
export function displayChartTime(time: number, zone: string) {
  if (zone === 'America/New_York') return time;
  const offset = exchangeOffset(time);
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

export function timeframeStart(time: number, timeframe: Timeframe) {
  const day = Math.floor(time / ONE_DAY) * ONE_DAY;
  if (timeframe === '5m') return Math.floor(time / FIVE_MINUTES) * FIVE_MINUTES;
  if (timeframe === '1D') return day;
  const date = new Date(day * 1000);
  return timeframe === '1W' ? day - ((date.getUTCDay() + 6) % 7) * ONE_DAY :
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000;
}

export function barsForTimeframe(bars: ReturnType<typeof demoBars>, timeframe: Timeframe, extended = false) {
  if (timeframe === '5m') return intradayBars(bars, extended);
  if (timeframe === '1D') return bars;
  const output: typeof bars = [];
  for (const bar of bars) {
    const time = timeframeStart(bar.time, timeframe);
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
