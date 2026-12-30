import { heikinAshi } from './engine/index.ts';
import type { Datum, SeriesType } from './engine/index.ts';
import type { ChartType } from './chartSettings.ts';
import type { Bar } from './barAggregation.ts';

export const isBarChart = (type: ChartType) => type === 'classicHlc' || type === 'ohlc' || type === 'hlc';
export const isCandleChart = (type: ChartType) => type === 'candlestick' || type === 'hollowCandles' || type === 'heikinAshi';
export const engineSeriesType = (type: ChartType): SeriesType => type === 'heikinAshi' ? 'candlestick' : type;

export type PriceColorLayer = { colors: (string | undefined)[]; previewOriginal?: boolean };

export function paintPriceBars(prices: readonly Datum[], layers: readonly PriceColorLayer[]): Datum[] {
  return prices.map((item, index) => {
    const layer = layers.findLast(layer => layer.colors[index] !== undefined);
    if (!layer) return item;
    const color = layer.colors[index];
    return layer.previewOriginal && 'close' in item ? { ...item, color, hoverColor: item.color ?? null } : { ...item, color };
  });
}

// Fonte de preço das séries de valor (linha com marcadores, step e colunas), como no Lab.
function sourceValue(bar: Bar, source?: string) {
  switch (source) {
    case 'Open': return bar.open;
    case 'High': return bar.high;
    case 'Low': return bar.low;
    case '(H + L) / 2': return (bar.high + bar.low) / 2;
    case '(H + L + C) / 3': return (bar.high + bar.low + bar.close) / 3;
    case '(O + H + L + C) / 4': return (bar.open + bar.high + bar.low + bar.close) / 4;
    default: return bar.close;
  }
}

export function priceData(type: ChartType, bars: Bar[], up: string, down: string, previousClose = true, source?: string): Datum[] {
  if (type === 'heikinAshi') return heikinAshi(bars);
  if (isCandleChart(type) || isBarChart(type)) return bars;
  return bars.map((bar, index) => {
    const value = sourceValue(bar, source);
    if (type !== 'columns') return { value };
    const earlier = bars[index - 1];
    const reference = previousClose && earlier ? sourceValue(earlier, source) : bar.open;
    return { value, color: value < reference ? down : up };
  });
}
