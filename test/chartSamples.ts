import type { Bar } from '../src/chart/barAggregation.ts';

const ONE_DAY = 86400;
const RECENT_BARS = 360;
const HISTORY_BARS = 3200;
const LAST_DAY = Date.UTC(2026, 10, 24) / 1000;

/** Repeatable daily OHLCV for chart tests. */
export function sampleDailyBars(symbol: string): Bar[] {
  let seed = 5381;
  for (const character of symbol) seed = (Math.imul(seed, 33) ^ character.charCodeAt(0)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  const days: number[] = [];
  for (let time = LAST_DAY; days.length < HISTORY_BARS; time -= ONE_DAY) {
    const weekday = new Date(time * 1000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(time);
  }

  function generate(dates: number[]): Bar[] {
    let previous = 45 + random() * 65;
    return dates.reverse().map((time, index) => {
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
  const recent = generate(days.slice(0, RECENT_BARS));
  const history = generate(days.slice(RECENT_BARS));
  const scale = recent[0].open / history.at(-1)!.close;
  for (const bar of history) {
    bar.open *= scale;
    bar.high *= scale;
    bar.low *= scale;
    bar.close *= scale;
  }
  return [...history, ...recent];
}

export function sampleMinuteBars(days: Bar[], extended = false): Bar[] {
  return days.slice(-15).flatMap(day => {
    const volume = Math.floor(day.volume / 390);
    const regular = Array.from({ length: 390 }, (_, index) => {
      const price = (step: number) => day.open + (day.close - day.open) * step / 390;
      const open = price(index);
      const close = index === 389 ? day.close : price(index + 1);
      return { time: day.time + (570 + index) * 60, open, close,
        high: index === 100 ? day.high : Math.max(open, close),
        low: index === 200 ? day.low : Math.min(open, close),
        volume: index === 389 ? day.volume - volume * 389 : volume };
    });
    if (!extended) return regular;
    const session = (start: number, length: number, price: number) => Array.from({ length }, (_, index) => ({
      time: day.time + (start + index) * 60, open: price, high: price, low: price, close: price, volume: 1,
    }));
    return [...session(240, 330, day.open), ...regular, ...session(960, 240, day.close)];
  });
}
