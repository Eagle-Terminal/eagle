import { isStarterList, isStarterUniverse } from './marketDefaults.ts';
import { HISTORY_PILOT_SYMBOLS } from '../chart/historyUniverse.ts';
import { bubbleMetrics, bubbleSources, defaultBubbleSource } from './bubbleChart.ts';
import { UNIVERSE_WATCHLIST_ID, watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { validChartSettings } from './chartTemplates.ts';
import type { ChartSettings } from './chartTemplates.ts';

export const HEAT_FIELDS = { ...bubbleMetrics, VOLUME: 'Volume' } as const;
export type HeatField = keyof typeof HEAT_FIELDS;
export type HeatMapView = { source: string; color: HeatField; size: HeatField };
export type HeatMapSettings = ChartSettings<HeatMapView>;

const overview = {
  key: 'market:us-large-caps',
  name: 'US Large Caps & ETFs',
  group: 'Watchlist Presets',
  kind: 'overview',
} as const;
type HeatMapSource = ReturnType<typeof bubbleSources>[number] | typeof overview;

export function heatMapView(data: MarketData, settings: HeatMapSettings | undefined, livePrices: boolean) {
  const lists = bubbleSources(data).filter(source =>
    !livePrices || source.kind !== 'list' || source.id !== UNIVERSE_WATCHLIST_ID ||
    (!data.lists.some(isStarterUniverse) && watchSymbolsFor(data, source, true).length > 0));
  const options: HeatMapSource[] = livePrices ? [overview, ...lists] : lists;
  const saved = options.find(source => source.key === settings?.view.source);
  const source = saved ?? (livePrices
    ? defaultBubbleSource(lists.filter(list => watchSymbolsFor(data, list, true).length > 0 &&
      !data.lists.some(item => item.id === list.id && isStarterList(item)))) ?? overview
    : defaultBubbleSource(lists));
  const view: HeatMapView = {
    color: settings?.view.color ?? 'PCT_D',
    size: settings?.view.size ?? (source?.kind === 'overview' ? 'VOLUME' : 'MARKET_CAP'),
    source: source?.key ?? 'list:favorites',
  };
  return { options, source, view };
}

export function heatMapSymbols(data: MarketData, source: HeatMapSource | undefined, withoutConditions = false): string[] {
  if (!source) return [];
  return source.kind === 'overview' ? [...HISTORY_PILOT_SYMBOLS] : watchSymbolsFor(data, source, withoutConditions);
}

export function isHeatField(value: string): value is HeatField {
  return Object.hasOwn(HEAT_FIELDS, value);
}

function validView(view: HeatMapView) {
  return !!view && typeof view.source === 'string' && !!view.source && isHeatField(view.color) && isHeatField(view.size);
}

export function validHeatMap(settings: HeatMapSettings) {
  return validChartSettings(settings, validView);
}

type Weighted = { weight: number };
export type HeatTile = Weighted & { symbol: string; value?: number; size?: number };
export type HeatIndustry = Weighted & { name: string; tiles: HeatTile[] };
export type HeatSector = Weighted & { name: string; industries: HeatIndustry[] };
export type HeatRect = { x: number; y: number; width: number; height: number };

export function heatGroups(
  symbols: readonly string[],
  metrics: MarketData['watchMetrics'],
  companies: MarketData['companies'],
  view: Pick<HeatMapView, 'size' | 'color'>,
): HeatSector[] {
  const values = [...new Set(symbols)].map(symbol => {
    const value = metrics?.[symbol]?.[view.color];
    const size = metrics?.[symbol]?.[view.size];
    return { symbol, value: Number.isFinite(value) ? value : undefined, size: Number.isFinite(size) ? size : undefined };
  });
  const hasWeights = values.some(tile => tile.size !== undefined && tile.size !== 0);
  const sectors = new Map<string, { sector: HeatSector; industries: Map<string, HeatIndustry> }>();
  for (const tile of values) {
    const weight = hasWeights ? Math.abs(tile.size ?? 0) : 1;
    if (!weight) continue;
    const company = companies?.[tile.symbol];
    const sectorName = company?.sector || 'Unclassified';
    const industryName = company?.industry || 'Unclassified';
    let group = sectors.get(sectorName);
    if (!group) {
      group = { sector: { name: sectorName, weight: 0, industries: [] }, industries: new Map() };
      sectors.set(sectorName, group);
    }
    let industry = group.industries.get(industryName);
    if (!industry) {
      industry = { name: industryName, weight: 0, tiles: [] };
      group.industries.set(industryName, industry);
      group.sector.industries.push(industry);
    }
    industry.tiles.push({ ...tile, weight });
    industry.weight += weight;
    group.sector.weight += weight;
  }
  return Array.from(sectors.values(), group => group.sector);
}

// Lay out strips along the shortest side, keeping each strip's rectangles close to square.
export function heatLayout<T extends Weighted>(items: readonly T[], rect: HeatRect): { item: T; rect: HeatRect }[] {
  const sorted = items.filter(item => Number.isFinite(item.weight) && item.weight > 0).sort((a, b) => b.weight - a.weight);
  if (!sorted.length || rect.width <= 0 || rect.height <= 0) return [];
  const scale = sorted[0].weight;
  const normalized = sorted.map(item => item.weight / scale);
  const areaPerUnit = rect.width * rect.height / normalized.reduce((sum, weight) => sum + weight, 0);
  if (!Number.isFinite(areaPerUnit) || areaPerUnit <= 0) return [];
  const areas = normalized.map(weight => weight * areaPerUnit);
  const placed: { item: T; rect: HeatRect }[] = [];
  const remaining = { ...rect };
  let start = 0;
  while (start < sorted.length && remaining.width > 0 && remaining.height > 0) {
    const vertical = remaining.width >= remaining.height;
    const side = vertical ? remaining.height : remaining.width;
    const sideSquared = side * side;
    const largest = areas[start];
    let sum = largest;
    let end = start + 1;
    let worst = Math.max(sideSquared / largest, largest / sideSquared);
    while (end < areas.length) {
      const smallest = areas[end];
      const nextSum = sum + smallest;
      const nextWorst = Math.max(sideSquared * largest / (nextSum * nextSum), nextSum * nextSum / (sideSquared * smallest));
      if (nextWorst > worst) break;
      sum = nextSum;
      worst = nextWorst;
      end++;
    }
    const available = vertical ? remaining.width : remaining.height;
    const thickness = end === sorted.length ? available : Math.min(sum / side, available);
    if (thickness <= 0) break;
    let offset = 0;
    for (let i = start; i < end; i++) {
      const length = i === end - 1 ? side - offset : Math.min(side - offset, areas[i] / thickness);
      if (length > 0) placed.push({
        item: sorted[i],
        rect: vertical
          ? { x: remaining.x, y: remaining.y + offset, width: thickness, height: length }
          : { x: remaining.x + offset, y: remaining.y, width: length, height: thickness },
      });
      offset += length;
    }
    if (vertical) { remaining.x += thickness; remaining.width -= thickness; }
    else { remaining.y += thickness; remaining.height -= thickness; }
    start = end;
  }
  return placed;
}
