import { bubbleMetrics } from './bubbleChart.ts';
import type { MarketData } from './marketData.ts';

export const HEAT_FIELDS = { ...bubbleMetrics, VOLUME: 'Volume' } as const;
export type HeatField = keyof typeof HEAT_FIELDS;
export type HeatMapView = { source: string; color: HeatField; size: HeatField };
export type HeatMapTemplate = { name: string; view: HeatMapView };
export type HeatMapSettings = { view: HeatMapView; templates?: HeatMapTemplate[]; active?: string };

export const MAX_HEAT_TEMPLATES = 30;

export function isHeatField(value: string): value is HeatField {
  return Object.hasOwn(HEAT_FIELDS, value);
}

function validView(view: HeatMapView) {
  return !!view && typeof view.source === 'string' && !!view.source && isHeatField(view.color) && isHeatField(view.size);
}

export function validHeatMap(settings: HeatMapSettings) {
  if (!settings || !validView(settings.view)) return false;
  const { active, templates } = settings;
  return (templates === undefined || Array.isArray(templates) && templates.length <= MAX_HEAT_TEMPLATES &&
    templates.every(template => template && typeof template.name === 'string' && !!template.name.trim() &&
      template.name.length <= 60 && validView(template.view)) &&
    new Set(templates.map(template => template.name.toLowerCase())).size === templates.length) &&
    (active === undefined || templates?.some(template => template.name === active));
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

// Split each region by cumulative weight along its longest side.
export function heatLayout<T extends Weighted>(items: readonly T[], rect: HeatRect): { item: T; rect: HeatRect }[] {
  const sorted = items.filter(item => Number.isFinite(item.weight) && item.weight > 0).sort((a, b) => b.weight - a.weight);
  if (!sorted.length || rect.width <= 0 || rect.height <= 0) return [];
  const placed: { item: T; rect: HeatRect }[] = [];
  function place(start: number, end: number, area: HeatRect, total: number) {
    if (area.width <= 0 || area.height <= 0 || !Number.isFinite(total) || total <= 0) return;
    if (end - start === 1) { placed.push({ item: sorted[start], rect: area }); return; }
    let middle = start + 1;
    let left = sorted[start].weight;
    while (middle < end - 1 && left + sorted[middle].weight / 2 < total / 2) {
      left += sorted[middle++].weight;
    }
    const portion = left / total;
    const right = total - left;
    if (area.width >= area.height) {
      const width = area.width * portion;
      place(start, middle, { ...area, width }, left);
      place(middle, end, { ...area, x: area.x + width, width: area.width - width }, right);
    } else {
      const height = area.height * portion;
      place(start, middle, { ...area, height }, left);
      place(middle, end, { ...area, y: area.y + height, height: area.height - height }, right);
    }
  }
  place(0, sorted.length, rect, sorted.reduce((sum, item) => sum + item.weight, 0));
  return placed;
}
