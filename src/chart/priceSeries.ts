import { heikinAshi } from './engine/index.ts';
import type { Datum, SeriesType } from './engine/index.ts';
import type { ChartType } from './chartSettings.ts';
import type { Bar } from './demoBars.ts';

export const isBarChart = (type: ChartType) => type === 'classicHlc' || type === 'ohlc' || type === 'hlc';
export const isCandleChart = (type: ChartType) => type === 'candlestick' || type === 'hollowCandles' || type === 'heikinAshi';
export const engineSeriesType = (type: ChartType): SeriesType => type === 'heikinAshi' ? 'candlestick' : type;

export function priceData(type: ChartType, bars: Bar[], up: string, down: string, previousClose = true): Datum[] {
  if (type === 'heikinAshi') return heikinAshi(bars);
  if (isCandleChart(type) || isBarChart(type)) return bars;
  return bars.map((bar, index) => {
    if (type !== 'columns') return { value: bar.close };
    const reference = previousClose ? bars[index - 1]?.close ?? bar.open : bar.open;
    return { value: bar.close, color: bar.close < reference ? down : up };
  });
}
