import type { PriceBar, PriceSeries } from './marketHistory.ts';

export const MINI_CHART_PERIODS = ['1D', '5D', '1M', '6M', 'YTD', '1Y', '5Y', 'MAX'] as const;
export type MiniChartPeriod = typeof MINI_CHART_PERIODS[number];
export type MiniChartSettings = {
  ticker?: string;
  period: MiniChartPeriod;
  style: 'area' | 'candlestick';
  colors: 'blue-pink' | 'green-red';
};

export const defaultMiniChart: MiniChartSettings = { period: '1D', style: 'area', colors: 'blue-pink' };

export function validMiniChart(settings: MiniChartSettings) {
  return !!settings && (settings.ticker === undefined || typeof settings.ticker === 'string' && /^[A-Z0-9.-]{1,12}$/.test(settings.ticker)) &&
    MINI_CHART_PERIODS.includes(settings.period) && (settings.style === 'area' || settings.style === 'candlestick') &&
    (settings.colors === 'blue-pink' || settings.colors === 'green-red');
}

const sessionDate = (bar: PriceBar) => bar.session ?? new Date(bar.time).toISOString().slice(0, 10);
const monthCount = { '1M': 1, '6M': 6, '1Y': 12, '5Y': 60 } as const;

type MiniChartRange = { bars: PriceBar[]; reference?: number; previousClose?: boolean };

export function miniChartRange(series: PriceSeries, period: MiniChartPeriod): MiniChartRange {
  const daily = [...(series.daily ?? [])].sort((a, b) => a.time - b.time);
  if (period === '1D') {
    const intraday = [...(series.intraday ?? [])].sort((a, b) => a.time - b.time);
    const latest = intraday.at(-1);
    if (!latest) return { bars: [] as PriceBar[], reference: undefined };
    const session = sessionDate(latest);
    const bars = intraday.filter(bar => sessionDate(bar) === session);
    const previous = daily.findLast(bar => sessionDate(bar) < session) ?? intraday.findLast(bar => sessionDate(bar) < session);
    return { bars, reference: previous?.close ?? bars[0]?.open ?? bars[0]?.close, previousClose: !!previous };
  }

  const latest = daily.at(-1);
  if (!latest) return { bars: [], reference: undefined };
  let start = 0;
  if (period === '5D') {
    start = Math.max(0, daily.length - 5);
  } else if (period !== 'MAX') {
    const date = new Date(sessionDate(latest) + 'T00:00:00Z');
    const year = date.getUTCFullYear();
    const month = period === 'YTD' ? 0 : date.getUTCMonth() - monthCount[period];
    const day = period === 'YTD' ? 1 : Math.min(date.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
    const cutoff = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
    start = Math.max(0, daily.findIndex(bar => sessionDate(bar) >= cutoff));
  }
  const bars = daily.slice(start);
  return { bars, reference: daily[start - 1]?.close ?? bars[0]?.open ?? bars[0]?.close };
}

export function barHasOhlc(bar: PriceBar): bar is Required<Pick<PriceBar, 'open' | 'high' | 'low'>> & PriceBar {
  return bar.open !== undefined && bar.high !== undefined && bar.low !== undefined;
}
