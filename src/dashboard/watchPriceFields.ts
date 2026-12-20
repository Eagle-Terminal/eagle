import { timeframeStart, type Bar } from '../chart/barAggregation.ts';
import { atr } from '../chart/calc/atr.ts';
import { adrPercent, rsi } from '../chart/calc/indicators.ts';
import { ema, sma } from '../chart/calc/ma.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { change } from '../metrics/inputs.ts';
import type { MarketData } from './marketData.ts';

export function dailyBars(data: MarketData, ticker: string): Bar[] {
  const provided = data.priceBars?.[ticker]?.daily;
  if (provided?.length) {
    return [...provided].sort((a, b) => a.time - b.time).map(bar => ({
      time: Math.abs(bar.time) >= 1e11 ? bar.time / 1000 : bar.time, close: bar.close,
      open: bar.open ?? NaN, high: bar.high ?? NaN, low: bar.low ?? NaN, volume: bar.volume ?? NaN,
    }));
  }
  return Object.entries(data.priceHistory?.[ticker] ?? {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, close]) => ({ time: Date.parse(date) / 1000, close, open: NaN, high: NaN, low: NaN, volume: NaN }));
}

export function quoteFromDaily(bars: Bar[], crypto: boolean) {
  const last = bars.at(-1)!;
  const previous = bars.at(-2);
  const week = timeframeStart(last.time, '1W', crypto);
  const prevWeek = bars.findLast(bar => bar.time < week);
  const values = {
    PRICE: last.close, OPEN: last.open, HIGH: last.high, LOW: last.low, VOLUME: last.volume,
    PREVIOUS_CLOSE: previous?.close,
    PCT_D: change(last.close, previous?.close),
    PCT_WTD: change(last.close, prevWeek?.close),
    ATR: atr(bars, 14).at(-1), ADR: adrPercent(bars, 20).at(-1),
    MA200: sma(bars.map(bar => bar.close), 200).at(-1),
  };
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, number] =>
    typeof entry[1] === 'number' && Number.isFinite(entry[1])));
}

const fields = new Set(['PRICE', 'CLOSE', 'OPEN', 'HIGH', 'LOW', 'VOLUME', 'PREVIOUS_CLOSE', 'CHANGE',
  'PCT_D', 'PCT_WTD', 'ATR', 'ADR', 'RSI']);
const study = /^(MA|SMA|EMA|RSI)([1-9]\d{0,3})$/;
export const isPriceField = (name: string) => fields.has(name) || study.test(name);

// Market history is immutable. Reuse derived daily values while sorting or
// evaluating several saved formulas on the same series.
const derived = new WeakMap<object, { closes: number[]; values: Record<string, number> }>();
export function watchPriceName(field: string) {
  return field === 'CLOSE' ? 'PRICE' : field === 'CHANGE' ? 'PCT_D' : field === 'RSI' ? 'RSI14' : field;
}

export function watchPriceField(data: MarketData, ticker: string, field: string) {
  const name = watchPriceName(field);
  const live = data.watchMetrics?.[ticker]?.[name];
  if (typeof live === 'number') return live;
  const daily = data.priceBars?.[ticker]?.daily;
  const input = daily?.length ? daily : data.priceHistory?.[ticker];
  if (!input || !isPriceField(name)) return undefined;
  let cache = derived.get(input);
  if (!cache) {
    const bars = dailyBars(data, ticker);
    if (!bars.length) return undefined;
    cache = { closes: bars.map(bar => bar.close), values: quoteFromDaily(bars, isCryptoSymbol(historySymbolFor(ticker))) };
    derived.set(input, cache);
  }
  const { values, closes } = cache;
  if (!Object.hasOwn(values, name)) {
    const match = study.exec(name);
    if (!match) return undefined;
    const indicator = match[1] === 'RSI' ? rsi : match[1] === 'EMA' ? ema : sma;
    values[name] = indicator(closes, Number(match[2])).at(-1) ?? NaN;
  }
  return Number.isFinite(values[name]) ? values[name] : undefined;
}
