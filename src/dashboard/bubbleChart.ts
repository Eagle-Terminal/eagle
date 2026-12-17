import { percentile, strengthScore } from '../metrics/strength.ts';
import { priceBarDate } from './marketHistory.ts';
import { HISTORY_PILOT_SYMBOLS, historySymbolFor } from '../chart/historyUniverse.ts';
import { isFixedWatchlist, UNIVERSE_WATCHLIST_ID, watchSourceKey, watchSymbolsFor } from './marketData.ts';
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
  RS_12M: 'RS 12M · List (Eagle)',
  DIVIDEND_YIELD: 'Dividend Yield',
} as const;

export type BubbleMetric = keyof typeof bubbleMetrics;
export type BubbleChartSettings = { source: string; x: BubbleMetric; y: BubbleMetric; size: BubbleMetric | null };
export const bubbleSourceGroups = ['Screener', 'Screener Presets', 'Watchlist', 'Watchlist Presets'] as const;
export type BubbleSourceGroup = typeof bubbleSourceGroups[number];
type BubbleSource = { key: string; name: string; group: BubbleSourceGroup; marketSymbols?: readonly string[] } & WatchSource;

const marketPresets: Record<string, { name: string; symbols: readonly string[] }> = {
  [UNIVERSE_WATCHLIST_ID]: { name: 'US Large Caps & ETFs', symbols: HISTORY_PILOT_SYMBOLS },
  'universe-indices': { name: 'US Index ETFs', symbols: ['SPY', 'QQQ'] },
};

export function validBubbleChart(settings: BubbleChartSettings) {
  return Boolean(settings && typeof settings.source === 'string' && settings.source.length > 0 &&
    Object.hasOwn(bubbleMetrics, settings.x) && Object.hasOwn(bubbleMetrics, settings.y) &&
    (settings.size === null || Object.hasOwn(bubbleMetrics, settings.size)));
}

export function bubbleSources(data: MarketData, livePrices = false): BubbleSource[] {
  return [
    ...data.lists.map<BubbleSource>(list => {
      const preset = livePrices && !list.symbols.length && !list.screen && Object.hasOwn(marketPresets, list.id)
        ? marketPresets[list.id] : undefined;
      return {
        key: watchSourceKey({ kind: 'list', id: list.id }), name: preset?.name ?? list.name, kind: 'list', id: list.id,
        group: list.screen ? 'Screener' : isFixedWatchlist(list) ? 'Watchlist Presets' : 'Watchlist',
        marketSymbols: preset?.symbols.filter(historySymbolFor),
      };
    }),
    ...data.folders.filter(folder => folder.screen).map(folder => ({
      key: watchSourceKey({ kind: 'folder', id: folder.id }), name: folder.name, kind: 'folder' as const, id: folder.id,
      group: 'Screener' as const,
    })),
  ];
}

export function chartSourceSymbols(data: MarketData, source: BubbleSource | undefined, withoutConditions = false) {
  if (!source) return [];
  return source.marketSymbols ?? watchSymbolsFor(data, source, withoutConditions);
}

export function defaultBubbleSource(sources: ReturnType<typeof bubbleSources>) {
  return sources.find(source => source.name.replace(/\s/g, '').toUpperCase() === 'S&P500') ??
    sources.find(source => source.key === 'list:favorites') ?? sources[0];
}

/** Same weighted returns and tie handling as LAB-10503. Keep imported ratings separate.
 * A list is the relevant universe, never all symbols requested by unrelated panels. */
export function chartMetrics(data: MarketData, symbols: readonly string[]) {
  const members = [...new Set(symbols)].flatMap(symbol => {
    const bars = data.priceBars?.[symbol]?.daily;
    return bars?.length ? [{ symbol, bars, date: priceBarDate(bars.at(-1)!) }] : [];
  });
  const latest = members.reduce((date, member) => member.date > date ? member.date : date, '');
  const rows = members.flatMap(({ symbol, bars, date }) => {
    const score = date === latest ? strengthScore({ bars }, 252, true) : undefined;
    return score !== undefined && Number.isFinite(score) ? [{ symbol, score }] : [];
  });
  if (rows.length < 2) return data.watchMetrics;
  const scores = rows.map(row => row.score);
  const metrics = { ...data.watchMetrics };
  for (const { symbol, score } of rows) metrics[symbol] = { ...metrics[symbol], RS_12M: percentile(score, scores) };
  return metrics;
}

export function bubblePoints(values: MarketData['watchMetrics'], symbols: readonly string[], settings: BubbleChartSettings) {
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
