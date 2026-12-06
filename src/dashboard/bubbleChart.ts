import { isFixedWatchlist, watchSourceKey } from './marketData.ts';
import type { MarketData, WatchSource } from './marketData.ts';

export const bubbleMetrics = {
  RUN_RATE_50D: 'Run Rate - 50 Day',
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
export const bubbleSourceGroups = ['Screener', 'Screener Presets', 'Watchlist', 'Watchlist Presets'] as const;
export type BubbleSourceGroup = typeof bubbleSourceGroups[number];
type BubbleSource = { key: string; name: string; group: BubbleSourceGroup } & (WatchSource | { kind: 'preset' });
const previewSource: BubbleSource = { key: 'preset:sp500', name: 'S&P 500 (Demo)', kind: 'preset', group: 'Screener Presets' };

export function validBubbleChart(settings: BubbleChartSettings) {
  return Boolean(settings && typeof settings.source === 'string' && settings.source.length > 0 &&
    Object.hasOwn(bubbleMetrics, settings.x) && Object.hasOwn(bubbleMetrics, settings.y) &&
    (settings.size === null || Object.hasOwn(bubbleMetrics, settings.size)));
}

export function bubbleSources(data: MarketData): BubbleSource[] {
  return [
    ...data.lists.map<BubbleSource>(list => ({
      key: watchSourceKey({ kind: 'list', id: list.id }), name: list.name, kind: 'list' as const, id: list.id,
      group: list.screen ? 'Screener' : isFixedWatchlist(list) ? 'Watchlist Presets' : 'Watchlist',
    })),
    ...data.folders.filter(folder => folder.screen).map(folder => ({
      key: watchSourceKey({ kind: 'folder', id: folder.id }), name: folder.name, kind: 'folder' as const, id: folder.id,
      group: 'Screener' as const,
    })),
    previewSource,
  ];
}

export function defaultBubbleSource(sources: ReturnType<typeof bubbleSources>) {
  return sources.find(source => source.name.replace(/\s/g, '').toUpperCase() === 'S&P500') ??
    previewSource;
}

export function bubblePoints(values: MarketData['watchMetrics'], symbols: string[], settings: BubbleChartSettings) {
  return symbols.flatMap(symbol => {
    const metrics = values?.[symbol];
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
  if (value === null || min === max) return 3.5;
  return Math.sqrt(12.25 + (value - min) / (max - min) * 109);
}

export function bubbleTicks(min: number, max: number, divisions: number) {
  const step = (max - min) / divisions;
  const magnitude = 10 ** Math.floor(Math.log10(step));
  const factor = [1, 2, 2.5, 5, 10].find(candidate => step <= magnitude * candidate) ?? 10;
  const spacing = factor * magnitude;
  if (!(spacing > 0) || !Number.isFinite(spacing)) return [];
  const first = Math.ceil(min / spacing);
  const last = Math.floor(max / spacing);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) =>
    Number(((first + index) * spacing).toPrecision(12)));
}
