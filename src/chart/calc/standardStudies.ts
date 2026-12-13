import type { Bar } from '../barAggregation.ts';
import { rsi } from './indicators.ts';
import { ema, highest, lowest, sma, wma } from './ma.ts';

const ratio = (value: number, divisor: number) => divisor === 0 ? NaN : value / divisor;

export function volumeWeightedAverage(values: number[], volumes: number[], period: number) {
  const weight = sma(volumes, period);
  return sma(values.map((value, i) => value * volumes[i]), period).map((value, i) => ratio(value, weight[i]));
}

export function multiEma(values: number[], period: number, triple: boolean) {
  const first = ema(values, period);
  const second = ema(first, period);
  if (!triple) return first.map((value, i) => 2 * value - second[i]);
  const third = ema(second, period);
  return first.map((value, i) => 3 * (value - second[i]) + third[i]);
}

export function hullAverage(values: number[], period: number) {
  const half = wma(values, Math.max(1, Math.floor(period / 2)));
  const full = wma(values, period);
  return wma(full.map((value, i) => 2 * half[i] - value), Math.max(1, Math.floor(Math.sqrt(period))));
}

export function arnaudLegoux(values: number[], period: number, offset: number, sigma: number, floor: boolean) {
  const center = offset * (period - 1);
  const deviation = period / sigma;
  const weights = Array.from({ length: period }, (_, i) =>
    Math.exp(-((i - (floor ? Math.floor(center) : center)) ** 2) / (2 * deviation ** 2)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return values.map((_, i) => i < period - 1 ? NaN :
    weights.reduce((sum, weight, j) => sum + weight * values[i - period + j + 1], 0) / total);
}

export function stochasticRsi(values: number[], rsiPeriod: number, period: number, smooth: number, signal: number) {
  const strength = rsi(values, rsiPeriod);
  const upper = highest(strength, period);
  const lower = lowest(strength, period);
  const raw = strength.map((value, i) => i < rsiPeriod + period - 1 ? NaN : 100 * ratio(value - lower[i], upper[i] - lower[i]));
  const k = sma(raw, smooth);
  return { k, d: sma(k, signal) };
}

export function commodityChannel(values: number[], period: number) {
  const means = sma(values, period);
  return means.map((mean, i) => {
    if (!Number.isFinite(mean)) return NaN;
    let deviation = 0;
    for (let j = i - period + 1; j <= i; j++) deviation += Math.abs(values[j] - mean);
    return ratio(values[i] - mean, 0.015 * deviation / period);
  });
}

export function trueStrength(values: number[], long: number, short: number, signalPeriod: number) {
  const change = values.map((value, i) => value - values[i - 1]);
  const doubleSmooth = (series: number[]) => ema(ema(series, long), short);
  const magnitude = doubleSmooth(change.map(Math.abs));
  const main = doubleSmooth(change).map((value, i) => 100 * ratio(value, magnitude[i]));
  return { main, signal: ema(main, signalPeriod) };
}

export function connorsRsi(values: number[], pricePeriod: number, streakPeriod: number, rankPeriod: number) {
  let streak = 0;
  const streaks = values.map((value, i) => {
    const side = Math.sign(value - values[i - 1]);
    streak = !side ? 0 : Math.sign(streak) === side ? streak + side : side;
    return streak;
  });
  const price = rsi(values, pricePeriod);
  const duration = rsi(streaks, streakPeriod);
  const returns = values.map((value, i) => ratio(value, values[i - 1]) - 1);
  return returns.map((value, i) => {
    if (i <= rankPeriod) return NaN;
    let below = 0;
    for (let j = i - rankPeriod; j < i; j++) {
      if (!Number.isFinite(returns[j])) return NaN;
      if (returns[j] < value) below++;
    }
    return (price[i] + duration[i] + 100 * below / rankPeriod) / 3;
  });
}

export function donchian(bars: Bar[], period: number) {
  const upper = highest(bars.map(bar => bar.high), period);
  const lower = lowest(bars.map(bar => bar.low), period);
  return { upper, lower, middle: upper.map((value, i) => (value + lower[i]) / 2) };
}

export function williamsR(bars: Bar[], period: number) {
  const { upper, lower } = donchian(bars, period);
  return bars.map((bar, i) => -100 * ratio(upper[i] - bar.close, upper[i] - lower[i]));
}

export function onBalanceVolume(bars: Bar[]) {
  let total = 0;
  return bars.map((bar, i) => i ? total += Math.sign(bar.close - bars[i - 1].close) * bar.volume : 0);
}

function moneyFlowVolume({ high, low, close, volume }: Bar) {
  return high === low ? 0 : volume * ((close - low) - (high - close)) / (high - low);
}

export function chaikinMoneyFlow(bars: Bar[], period: number) {
  const volume = sma(bars.map(bar => bar.volume), period);
  return sma(bars.map(moneyFlowVolume), period).map((value, i) => ratio(value, volume[i]));
}

export function chaikinOscillator(bars: Bar[], fast: number, slow: number) {
  let total = 0;
  const distribution = bars.map(bar => total += moneyFlowVolume(bar));
  const short = ema(distribution, fast);
  const long = ema(distribution, slow);
  return short.map((value, i) => value - long[i]);
}
