import type { BreadthHistory } from './marketBreadth.ts';

export type FinancialResult = {
  period: string; eps?: number; epsChange?: number; sales?: number; salesChange?: number; estimated?: boolean;
};
export type PriceBar = {
  time: number;
  session?: string;
  open?: number;
  high?: number;
  low?: number;
  close: number;
  volume?: number;
  onVolume?: boolean;
};
export type PriceSeries = { intraday?: PriceBar[]; daily?: PriceBar[] };

function validPriceSeries(series: PriceSeries, validDate: (value: string) => boolean) {
  const validPrice = (price: number | undefined) => typeof price === 'number' && Number.isFinite(price) && price > 0;
  return !!series && typeof series === 'object' && !Array.isArray(series) &&
    [series.intraday, series.daily].every(bars => bars === undefined || Array.isArray(bars) &&
      bars.every(bar => bar && Number.isSafeInteger(bar.time) && Math.abs(bar.time) <= 8.64e15 &&
        (bar.session === undefined || typeof bar.session === 'string' && validDate(bar.session)) &&
        (bar.onVolume === undefined || typeof bar.onVolume === 'boolean') &&
        (bar.volume === undefined || Number.isFinite(bar.volume) && bar.volume >= 0) &&
        validPrice(bar.close) && [bar.open, bar.high, bar.low].every(value => value === undefined || validPrice(value)) &&
        (bar.high === undefined || bar.high >= Math.max(bar.open ?? bar.close, bar.close)) &&
        (bar.low === undefined || bar.low <= Math.min(bar.open ?? bar.close, bar.close))) &&
      new Set(bars.map(bar => bar.time)).size === bars.length);
}

export type MarketHistory = {
  comparisonSymbols?: string[];
  priceHistory?: Record<string, Record<string, number>>;
  priceBars?: Record<string, PriceSeries>;
  fundamentals?: Record<string, Record<string, string | number>>;
  financialResults?: Record<string, { quarter?: FinancialResult[]; annual?: FinancialResult[] }>;
};

export function validMarketHistory({ comparisonSymbols, priceHistory, priceBars, fundamentals, financialResults }: MarketHistory,
  validSymbols: (value: unknown) => boolean, validTicker: (value: string) => boolean, validDate: (value: string) => boolean) {
  function validBySymbol<T>(data: Record<string, T> | undefined, valid: (entry: T) => boolean) {
    return data === undefined || data && typeof data === 'object' && !Array.isArray(data) &&
      Object.entries(data).every(([symbol, entry]) => validTicker(symbol) && valid(entry));
  }
  return (comparisonSymbols === undefined || validSymbols(comparisonSymbols)) &&
    validBySymbol(priceHistory, points => !!points && typeof points === 'object' && !Array.isArray(points) &&
      Object.entries(points).every(([date, close]) => validDate(date) && Number.isFinite(close) && close > 0)) &&
    validBySymbol(priceBars, series => validPriceSeries(series, validDate)) &&
    validBySymbol(fundamentals, values => !!values && typeof values === 'object' && !Array.isArray(values) &&
      Object.entries(values).every(([key, value]) => key.length <= 80 && (typeof value === 'string' ? value.length <= 80 : Number.isFinite(value)))) &&
    validBySymbol(financialResults, periods => !!periods && typeof periods === 'object' && !Array.isArray(periods) &&
      [periods.quarter, periods.annual].every(rows => rows === undefined || Array.isArray(rows) && rows.every(row =>
        row && typeof row.period === 'string' && row.period.length <= 32 &&
        (row.estimated === undefined || typeof row.estimated === 'boolean') &&
        [row.eps, row.epsChange, row.sales, row.salesChange].every(value => value === undefined || Number.isFinite(value)))));
}

export function comparedSymbols(symbol: string, data: MarketHistory) {
  return [symbol, ...(data.comparisonSymbols ?? []).filter(item => item !== symbol)];
}

export const fundamentalColumns = [
  ['Composite Rating', 'EPS Rating', 'RS Rating', '3 Month RS', '6 Month RS', 'Group RS Rating', 'Acc/Dis Rating', 'SMR Rating',
    'U/D Vol Ratio', 'Alpha', 'Beta', 'Dividend Yield', 'Ex-Div Date', 'Shares in Float', 'Short Interest Float'],
  ['EPS Growth Rate', 'Earnings Surprise', 'Earnings Stability', 'Sales Growth Rate', 'PreTax Margin', 'Return on Equity',
    'Cash Flow', 'Debt', 'R&D', 'P/E', 'Forward P/E', 'Price Sales', 'Mutual Fund %', 'Short Interest'],
];

export const fundamentalGroupFields = [
  fundamentalColumns[0].slice(0, 8), fundamentalColumns[0].slice(8),
  fundamentalColumns[1].slice(0, 7), fundamentalColumns[1].slice(7),
];

export function priceBarDate(bar: PriceBar) {
  const timestamp = Math.abs(bar.time) > 1e11 ? bar.time : bar.time * 1000;
  return bar.session ?? new Date(timestamp).toISOString().slice(0, 10);
}

// Reuse immutable series when settings or membership changes. Stage calculations cache by array identity.
const dailyBySeries = new WeakMap<PriceBar[], BreadthHistory[string]>();

export function dailyMarketBars(series: MarketHistory['priceBars']): BreadthHistory {
  return Object.fromEntries(Object.entries(series ?? {}).flatMap(([symbol, history]) => {
    if (!history.daily?.length) return [];
    const cached = dailyBySeries.get(history.daily);
    if (cached) return [[symbol, cached]];
    const daily = history.daily.flatMap(bar => {
      if (bar.high === undefined || bar.low === undefined || bar.volume === undefined) return [];
      const date = priceBarDate(bar);
      return [{ date, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume, onVolume: bar.onVolume }];
    });
    if (!daily.length) return [];
    daily.sort((a, b) => a.date.localeCompare(b.date));
    dailyBySeries.set(history.daily, daily);
    return [[symbol, daily]];
  }));
}
