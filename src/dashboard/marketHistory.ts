export type FinancialResult = {
  period: string; eps?: number; epsChange?: number; sales?: number; salesChange?: number; estimated?: boolean;
};
export type MarketHistory = {
  comparisonSymbols?: string[];
  priceHistory?: Record<string, Record<string, number>>;
  fundamentals?: Record<string, Record<string, string | number>>;
  financialResults?: Record<string, { quarter?: FinancialResult[]; annual?: FinancialResult[] }>;
};

export function validMarketHistory({ comparisonSymbols, priceHistory, fundamentals, financialResults }: MarketHistory,
  validSymbols: (value: unknown) => boolean, validTicker: (value: string) => boolean, validDate: (value: string) => boolean) {
  function validBySymbol<T>(data: Record<string, T> | undefined, valid: (entry: T) => boolean) {
    return data === undefined || data && typeof data === 'object' && !Array.isArray(data) &&
      Object.entries(data).every(([symbol, entry]) => validTicker(symbol) && valid(entry));
  }
  return (comparisonSymbols === undefined || validSymbols(comparisonSymbols)) &&
    validBySymbol(priceHistory, points => !!points && typeof points === 'object' && !Array.isArray(points) &&
      Object.entries(points).every(([date, close]) => validDate(date) && Number.isFinite(close) && close > 0)) &&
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
