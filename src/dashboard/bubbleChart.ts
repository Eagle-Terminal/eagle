import { UNIVERSE_WATCHLIST_ID, watchSourceKey } from './marketData.ts';
import type { MarketData } from './marketData.ts';

export const bubbleMetrics = {
  RUN_RATE_50D: 'Run Rate 50-Day',
  PCT_D: 'Price % Change Today',
  PCT_WTD: 'Price % Change WTD',
  PRICE: 'Price',
  MARKET_CAP: 'Market Cap',
  ADR: 'ADR',
  ATR: 'ATR',
  EPS: 'EPS',
  RS: 'RS Rating',
  DIVIDEND_YIELD: 'Dividend Yield',
} as const;

export type BubbleMetric = keyof typeof bubbleMetrics;
export type BubbleChartSettings = { source: string; x: BubbleMetric; y: BubbleMetric; size: BubbleMetric | null };

export function validBubbleChart(settings: BubbleChartSettings) {
  return Boolean(settings && typeof settings.source === 'string' && settings.source.length > 0 &&
    Object.hasOwn(bubbleMetrics, settings.x) && Object.hasOwn(bubbleMetrics, settings.y) &&
    (settings.size === null || Object.hasOwn(bubbleMetrics, settings.size)));
}

export function bubbleSources(data: MarketData) {
  return [
    ...data.lists.map(list => ({ key: watchSourceKey({ kind: 'list', id: list.id }), name: list.name, kind: 'list' as const, id: list.id })),
    ...data.folders.filter(folder => folder.screen).map(folder => ({
      key: watchSourceKey({ kind: 'folder', id: folder.id }), name: folder.name, kind: 'folder' as const, id: folder.id,
    })),
  ];
}

export function defaultBubbleSource(sources: ReturnType<typeof bubbleSources>) {
  return sources.find(source => source.name === 'S&P 500') ??
    sources.find(source => source.kind === 'list' && source.id === UNIVERSE_WATCHLIST_ID) ?? sources[0];
}

export function bubblePoints(data: MarketData, symbols: string[], settings: BubbleChartSettings) {
  return symbols.flatMap(symbol => {
    const metrics = data.watchMetrics?.[symbol];
    if (!metrics) return [];
    const x = metrics[settings.x];
    const y = metrics[settings.y];
    const size = settings.size === null ? null : metrics[settings.size];
    return Number.isFinite(x) && Number.isFinite(y)
      ? [{ symbol, x, y, size: size !== null && Number.isFinite(size) ? size : null }]
      : [];
  });
}

export function bubbleRange(values: number[]) {
  const [min, max] = values.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);
  const padding = (max - min) * .15 || Math.abs(min) * .1 || 1;
  return [min - padding, max + padding] as const;
}

export function bubbleRadius(value: number | null, min: number, max: number) {
  if (value === null || min === max) return 7;
  return Math.sqrt(25 + (value - min) / (max - min) * 144);
}
