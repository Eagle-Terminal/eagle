import { movingAverage } from '../chart/calc/ma.ts';
import { barsForTimeframe } from '../chart/demoBars.ts';
import type { Bar } from '../chart/demoBars.ts';
import type { Metric } from './catalog.ts';
import { change, finite, mean } from './inputs.ts';

const max = (rows: readonly Bar[]) => rows.reduce((v, bar) => Math.max(v, bar.high), -Infinity);
const min = (rows: readonly Bar[]) => rows.reduce((v, bar) => Math.min(v, bar.low), Infinity);
const body = (bar: Bar) => Math.abs(bar.close - bar.open);

export function patternEvaluator(bars: Bar[]) {
  const b = bars.at(-1), prev = bars.at(-2), first = bars.at(-3);
  if (!b || !prev) return (_metric: Metric): boolean | number | string | undefined => undefined;
  const weekly = barsForTimeframe(bars, '1W');
  const ma = new Map<string, number[]>();
  const averages = (type: 'EMA' | 'SMA', n: number, rows = bars, highs = false) => {
    const key = `${type}:${n}:${rows === bars}:${highs}`;
    if (!ma.has(key)) ma.set(key, movingAverage(type, rows.map(bar => highs ? bar.high : bar.close), n));
    return ma.get(key)!;
  };
  function launch(week: boolean) {
    const rows = week ? weekly : bars;
    const values = (week ? [10, 30, 40] : [10, 21, 50]).map(length => averages('SMA', length, rows).at(-1)).filter(finite);
    if (values.length < 3) return undefined;
    const largest = Math.max(...values), smallest = Math.min(...values);
    return smallest > 0 && largest / smallest - 1 <= .06 && rows.at(-1)!.close >= largest;
  }
  function ants() {
    if (bars.length < 30) return undefined;
    const recent = bars.slice(-15), earlier = bars.slice(-30, -15);
    const wins = recent.filter((bar, i) => bar.close > bars[bars.length - 16 + i].close).length;
    const prior = mean(earlier.map(bar => bar.volume));
    const current = mean(recent.map(bar => bar.volume));
    const gain = change(b?.close, earlier.at(-1)?.close);
    return finite(prior) && prior > 0 && finite(current) && finite(gain)
      ? wins >= 12 && gain >= 20 && current / prior >= 1.2 : undefined;
  }
  function powerTrend() {
    if (bars.length < 60) return undefined;
    const ema = averages('EMA', 21), sma = averages('SMA', 50);
    let active = false;
    for (let t = 59; t < bars.length; t++) {
      if (active) {
        active = !(ema[t] < sma[t] || bars[t].close < sma[t] && bars[t].close <= .9 * max(bars.slice(Math.max(0, t - 62), t + 1)));
      } else {
        active = bars.slice(t - 9, t + 1).every((bar, i) => bar.low > ema[t - 9 + i]) &&
          ema.slice(t - 4, t + 1).every((value, i) => value > sma[t - 4 + i]) &&
          sma[t] > sma[t - 1] && bars[t].close > bars[t - 1].close;
      }
    }
    return active;
  }
  function stages() {
    const values = averages('SMA', 30, weekly);
    const t = values.length - 1;
    if (t < 42) return undefined;
    const track = [];
    for (let i = Math.max(42, t - 25); i <= t; i++) {
      const slope = change(values[i], values[i - 4]);
      if (!finite(slope)) return undefined;
      const close = weekly[i].close, m = values[i];
      track.push(slope > 1 ? close > m ? '2' : '3'
        : slope < -1 ? close < m ? '4' : '1' : m >= values[i - 13] ? '3' : '1');
    }
    const stage = track.at(-1);
    const previous = track.findLastIndex(value => value !== stage);
    return previous >= 0 && track.length - previous - 1 <= 6 ? stage + 'A' : stage;
  }
  return (metric: Metric): boolean | number | string | undefined => {
    switch (metric.family) {
      case 'Oops Reversal': return b.open < prev.low && b.close > prev.low;
      case 'Upside Reversal': return b.low < prev.low && b.close > prev.close;
      case 'Bullish Reversal Bar': return b.low < prev.low && b.close > b.open && b.close > (b.high + b.low) / 2;
      case 'Key Reversal Bar': return b.low < prev.low && b.close > prev.high || b.high > prev.high && b.close < prev.low;
      case 'Wick Play': return b.low > Math.max(prev.open, prev.close) && b.high < prev.high;
      case 'In the Wick': return b.open < prev.high && b.low > Math.max(prev.open, prev.close);
      case '3 Bar Break': return bars.length >= 4 ? b.close > max(bars.slice(-4, -1)) : undefined;
      case 'Mini Coil': return first ? Math.max(b.high, prev.high) < first.high && Math.min(b.low, prev.low) > first.low : undefined;
      case 'Launch Pad': return launch(metric.name.startsWith('Weekly'));
      case 'Power Trend': return powerTrend();
      case 'Power of Three': {
        const values = [10, 21, 50].map(length => averages('SMA', length).at(-1)).filter(finite);
        return bars.length >= 51 && values.length === 3 ? b.open < Math.min(...values) && b.close > Math.max(...values) && b.volume > prev.volume : undefined;
      }
      case 'Slingshot': {
        const ema = averages('EMA', 4, bars, true);
        const a = ema.at(-1), previous = ema.at(-2);
        return finite(a) && finite(previous) ? b.close > a && prev.close <= previous : undefined;
      }
      case '3 Weeks Tight': {
        const closed = weekly.slice(-4, -1).map(bar => bar.close);
        return closed.length === 3 ? Math.max(...closed) / Math.min(...closed) - 1 <= .01 : undefined;
      }
      case '5 Weeks Up': {
        const closed = weekly.slice(-7, -1);
        return closed.length === 6 ? closed.slice(1).every((bar, i) => bar.close > closed[i].close) : undefined;
      }
      case 'Ants': return ants();
      case '3 Line Strike - Bearish': {
        if (bars.length < 4) return undefined;
        const tail = bars.slice(-4, -1);
        const sign = metric.name.endsWith('Bullish') ? 1 : -1;
        return tail.every((bar, i) => sign * (bar.close - bar.open) > 0 && (!i || sign * (bar.close - tail[i - 1].close) > 0)) &&
          sign * (b.open - prev.close) > 0 && sign * (b.close - tail[0].open) < 0;
      }
      case 'Gravestone Doji':
      case 'Dragonfly Doji': {
        const range = b.high - b.low;
        if (range <= 0) return undefined;
        return body(b) <= range * .1 && (metric.family.startsWith('Gravestone')
          ? Math.min(b.open, b.close) - b.low <= range * .1 : b.high - Math.max(b.open, b.close) <= range * .1);
      }
      case 'Three Black Crows':
      case 'Three White Soldiers': {
        const sign = metric.family.includes('White') ? 1 : -1;
        const tail = bars.slice(-3);
        return tail.length === 3 ? tail.every((bar, i) => {
          const prior = tail[i - 1];
          return bar.high > bar.low && body(bar) >= .6 * (bar.high - bar.low) && sign * (bar.close - bar.open) > 0 &&
            (sign > 0 ? bar.high - bar.close : bar.close - bar.low) <= .25 * (bar.high - bar.low) &&
            (!prior || bar.open >= Math.min(prior.open, prior.close) && bar.open <= Math.max(prior.open, prior.close) &&
              sign * (bar.close - prior.close) > 0);
        }) : undefined;
      }
      case 'Weinstein Stages': return stages();
      case 'Linearity': {
        const sample = bars.slice(-20).map(bar => Math.log(bar.close));
        if (sample.length < 20 || !sample.every(finite)) return undefined;
        const avg = mean(sample)!;
        const cov = sample.reduce((s, y, i) => s + (i - 9.5) * (y - avg), 0);
        const variance = sample.reduce((s, y) => s + (y - avg) ** 2, 0);
        return variance > 0 ? cov ** 2 / (665 * variance) : undefined;
      }
      case 'Sigma Spike': {
        if (bars.length < 22) return undefined;
        const history = bars.slice(-22, -1);
        const returns = history.slice(1).map((bar, i) => 100 * (bar.close / history[i].close - 1));
        const current = change(b.close, prev.close), avg = mean(returns);
        if (!finite(current) || !finite(avg)) return undefined;
        const sd = Math.sqrt(returns.reduce((sum, value) => sum + (value - avg) ** 2, 0) / returns.length);
        return sd > 0 ? (current - avg) / sd : undefined;
      }
      default: return undefined;
    }
  };
}
