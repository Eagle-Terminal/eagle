import { bubbleMetrics, defaultBubbleSource } from './bubbleChart.ts';
import { UNIVERSE_WATCHLIST_ID, watchSourceKey } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import type { bubbleSources } from './bubbleChart.ts';
import { validChartSettings } from './chartTemplates.ts';
import type { ChartSettings } from './chartTemplates.ts';

const { PCT_D: priceChangeToday, ...remainingFields } = bubbleMetrics;
export const PERFORMANCE_FIELDS = {
  CHANGE_D: 'Price $ Change Today',
  CHANGE_OPEN: 'Price $ Change from Open',
  CHANGE_HIGH: 'Price $ Change from High',
  CHANGE_LOW: 'Price $ Change from Low',
  VOLUME: 'Volume',
  PCT_D: priceChangeToday,
  PCT_OPEN: 'Price % Change from Open',
  CHANGE_PRE_MARKET: 'Pre Market Price $ Change',
  ...remainingFields,
} as const;
export type PerformanceField = keyof typeof PERFORMANCE_FIELDS;
export type PerformanceView = { source: string; field: PerformanceField; direction: 'ascending' | 'descending' };
export type PerformanceSettings = ChartSettings<PerformanceView>;

export function isPerformanceField(field: string): field is PerformanceField {
  return Object.hasOwn(PERFORMANCE_FIELDS, field);
}

export function defaultPerformanceView(sources: ReturnType<typeof bubbleSources>): PerformanceView {
  const universe = watchSourceKey({ kind: 'list', id: UNIVERSE_WATCHLIST_ID });
  return { source: sources.find(source => source.key === universe)?.key ?? defaultBubbleSource(sources)?.key ?? 'list:favorites',
    field: 'PCT_D', direction: 'descending' };
}

export function validPerformanceChart(settings: PerformanceSettings) {
  return validChartSettings(settings, view => !!view && typeof view.source === 'string' && !!view.source &&
    isPerformanceField(view.field) && (view.direction === 'ascending' || view.direction === 'descending'));
}

type Quote = Record<string, number>;
const finite = (value: number | undefined) => Number.isFinite(value) ? value : undefined;

export function performanceValue(quote: Quote | undefined, field: PerformanceField) {
  if (!quote) return undefined;
  const direct = finite(quote[field]);
  if (direct !== undefined) return direct;
  const price = quote.PRICE;
  const open = quote.OPEN;
  switch (field) {
    case 'CHANGE_D': return finite(price - quote.PREVIOUS_CLOSE);
    case 'CHANGE_OPEN': return finite(price - open);
    case 'CHANGE_HIGH': return finite(price - quote.HIGH);
    case 'CHANGE_LOW': return finite(price - quote.LOW);
    case 'PCT_OPEN': return open > 0 ? finite((price / open - 1) * 100) : undefined;
    case 'CHANGE_PRE_MARKET': return finite(quote.PRE_MARKET_PRICE - quote.PREVIOUS_CLOSE);
  }
  return undefined;
}

export function rankPerformance(symbols: readonly string[], metrics: MarketData['watchMetrics'], view: PerformanceView) {
  const rows = [...new Set(symbols)].map(symbol => ({ symbol, value: performanceValue(metrics?.[symbol], view.field) }));
  rows.sort((a, b) => {
    if (a.value === undefined) return b.value === undefined ? a.symbol.localeCompare(b.symbol) : 1;
    if (b.value === undefined) return -1;
    const order = view.direction === 'ascending' ? a.value - b.value : b.value - a.value;
    return order || a.symbol.localeCompare(b.symbol);
  });
  const max = rows.reduce((largest, row) => Math.max(largest, Math.abs(row.value ?? 0)), 0);
  return rows.map(row => ({ ...row, length: max ? Math.abs(row.value ?? 0) / max : 0 }));
}
