import { validIndicatorVisibility, visibleInRange } from './indicatorVisibility.ts';
import type { IndicatorVisibility } from './indicatorVisibility.ts';
import { validDrawingBook, validDrawingLibrary, validDrawingTemplates } from './drawingStorage.ts';
import type { DrawingBook, DrawingLibrary, DrawingTemplates } from './drawingStorage.ts';
import { APPLY_TOP_KEYS, applySectionKeys, validAdvancedAppearance, validDataBox } from './chartAppearance.ts';
import { validChartDataBar } from './chartDataBar.ts';
import { validTemplateView } from './chartView.ts';
import type { TemplateView } from './chartView.ts';
import type { ChartDataBar } from './chartDataBar.ts';
import type { AdvancedAppearance, ApplySection, DataBoxSettings } from './chartAppearance.ts';
import { defaultKma, defaultRs, validKma, validRs } from './studySettings.ts';
import type { KmaSettings, RsSettings } from './studySettings.ts';
import { TECHNICAL_STUDIES, technicalDefinition, validTechnicalValues } from './technicalCatalog.ts';
import type { StudyValues, TechnicalStudyId } from './technicalCatalog.ts';
import type { LineStyle, MagnetMode, PriceMode, SeriesType } from './engine/index.ts';
import { isBuiltinTimeframe, isIntraday, TIMEFRAMES, validTimeframe } from './timeframes.ts';
import { validStaticMargin, validStaticRange } from './staticChart.ts';
import type { StaticRange } from './staticChart.ts';
import { validTicker } from '../validTicker.ts';
import type { Timeframe } from './timeframes.ts';
export { TIMEFRAMES } from './timeframes.ts';
export type { Timeframe } from './timeframes.ts';

export const CHART_TYPES = [
  { id: 'classicHlc', name: 'Classic HLC', short: 'HLC' },
  { id: 'candlestick', name: 'Candles', short: 'CND' },
  { id: 'hollowCandles', name: 'Hollow Candles', short: 'HLCN' },
  { id: 'ohlc', name: 'OHLC', short: 'OHLC' },
  { id: 'hlc', name: 'HLC Bars', short: 'BAR' },
  { id: 'line', name: 'Line', short: 'LINE' },
  { id: 'lineMarkers', name: 'Line with markers', short: 'L•' },
  { id: 'step', name: 'Step line', short: 'STEP' },
  { id: 'area', name: 'Area', short: 'AREA' },
  { id: 'columns', name: 'Columns', short: 'COL' },
  { id: 'heikinAshi', name: 'Heikin-Ashi', short: 'HA' },
  { id: 'baseline', name: 'Baseline', short: 'BASE' },
] as const satisfies readonly { id: SeriesType | 'heikinAshi'; name: string; short: string }[];
export const INDICATORS = [
  { id: 'sma', name: 'Simple Moving Average', short: 'SMA' },
  { id: 'ema', name: 'Exponential Moving Average', short: 'EMA' },
  { id: 'volume', name: 'Volume', short: 'VOL' },
  { id: 'kma', name: 'Key Moving Averages', short: 'KMA' },
  { id: 'rsline', name: 'Relative Strength Line', short: 'RS' },
  ...TECHNICAL_STUDIES,
] as const;
export const availableIndicator = (id: string) => id === 'builder' || INDICATORS.some(item => item.id === id);

export type ChartType = typeof CHART_TYPES[number]['id'];
export type IndicatorKind = typeof INDICATORS[number]['id'] | TechnicalStudyId | 'builder';
// Saved views and templates reference the private project. Only parameters and
// presentation overrides belong to an individual instance of that indicator.
export type BuilderIndicator = {
  id: string; name: string; inputs?: Record<string, string>; overrideColor?: boolean; overrideWidth?: boolean;
};
export type IndicatorOutput = { legendValues?: boolean; dataBox?: boolean; hideInputs?: boolean; lineStyle?: LineStyle | 'default'; precision?: number; axisBadges?: boolean };
export type Indicator = { id: string; kind: IndicatorKind; period: number; color: string; width: number; behindPrice: boolean; colorByBar: boolean; abovePrice?: boolean; paneRatio?: number; kma?: KmaSettings; rs?: RsSettings; study?: StudyValues; builder?: BuilderIndicator; outputs?: IndicatorOutput; visibleOn?: Timeframe[]; visibility?: IndicatorVisibility };
export const indicatorShowsLegendValues = ({ kind, outputs }: Indicator) =>
  outputs?.legendValues ?? ['builder', 'sessionProfile', 'visibleProfile', 'fixedProfile', 'baseCount', 'vwap', 'offHigh', 'roc'].includes(kind);
export type Appearance = {
  background: string; up: string; down: string; grid: boolean; crosshair: boolean; scale: PriceMode;
  showLegend: boolean; showOhlc: boolean; showVolume: boolean; advanced?: AdvancedAppearance; dataBox?: DataBoxSettings; dataBar?: ChartDataBar;
};
export type TemplateSettings = { type: ChartType; indicators: Indicator[]; appearance: Appearance };

/** Copia so os campos de uma secao do Settings para outro grafico, como o Apply do Lab. */
export function copyAppearanceSection(target: Appearance, source: Appearance, section: ApplySection): Appearance {
  const advanced: AdvancedAppearance = { ...target.advanced };
  for (const key of applySectionKeys(section)) {
    const value = source.advanced?.[key];
    if (value === undefined) delete advanced[key];
    else advanced[key] = value;
  }
  const top = Object.fromEntries((APPLY_TOP_KEYS[section] ?? []).map(key => [key, source[key as keyof Appearance]]));
  return { ...target, ...top, advanced: Object.keys(advanced).length ? advanced : undefined };
}
export type ChartSettings = TemplateSettings & {
  timeframe: Timeframe;
  staticMode?: boolean;
  staticRange?: StaticRange;
  staticRightMargin?: number;
  drawingBook?: DrawingBook;
  drawings: { magnet: MagnetMode; quickDraw: boolean; lockAll: boolean; hideAll: boolean; hideAnnotations?: boolean };
};
export type ChartTemplateOptions = { name: string; icon?: string; symbol?: string; timeframe?: Timeframe };
// `view`: the window extent of the chart the template was made from, when it followed the newest bar (optional).
export type ChartTemplate = ChartTemplateOptions & { id: string; settings: TemplateSettings; view?: TemplateView };
export type IndicatorDefaults = Omit<Indicator, 'id' | 'kind'>;
export type FavoriteGroup = { id: string; label: string; members: string[] };
export type ChartLibrary = { favorites: string[]; templates: ChartTemplate[]; favoriteGroups?: FavoriteGroup[]; favoriteSlots?: Record<string, number>; favoriteSeparators?: number[]; drawingFavorites?: Record<string, string[]>; customTimeframes?: Timeframe[]; drawingDefaults?: DrawingLibrary; drawingTemplates?: DrawingTemplates; indicatorDefaults?: Partial<Record<IndicatorKind, IndicatorDefaults>>; builderDefaults?: Record<string, IndicatorDefaults>; actionsMigrated?: boolean };

// A lupa (busca) e o + (adicionar) são pins normais: ficam nos favoritos, podem
// ser arrastados entre os outros e pinados/despinados pelo menu de ⋯.
const CHART_ACTION_KEYS = ['action:search', 'action:add'] as const;

export const DEFAULT_APPEARANCE: Appearance = {
  background: '#080808', up: '#86edaa', down: '#ff989c', grid: true, crosshair: true, scale: 'linear',
  showLegend: true, showOhlc: true, showVolume: true,
};

export function newIndicator(kind: IndicatorKind, id: string = crypto.randomUUID()): Indicator {
  return {
    id, kind, period: kind === 'sma' || kind === 'ema' ? 20 : 21,
    color: kind === 'sma' ? '#e0b669' : kind === 'ema' ? '#7aa8f8' : kind === 'rsline' ? '#22c55e' : kind === 'volume' ? '#858585' : '#7aa8f8',
    width: 1, behindPrice: true, colorByBar: kind !== 'volume',
    ...(kind === 'kma' ? { kma: defaultKma() } : kind === 'rsline' ? { rs: defaultRs() } : {}),
  };
}

export function newBuilderIndicator(project: Pick<BuilderIndicator, 'id' | 'name'>, id?: string): Indicator {
  return { ...newIndicator('builder', id), builder: { id: project.id, name: project.name } };
}

export const DEFAULT_CHART: ChartSettings = {
  type: 'classicHlc', timeframe: '1D', appearance: DEFAULT_APPEARANCE,
  indicators: [
    { ...newIndicator('sma', 'sma-50'), period: 50 },
    { ...newIndicator('ema', 'ema-21'), period: 21 },
    newIndicator('volume', 'volume'),
  ],
  drawings: { magnet: 'off', quickDraw: false, lockAll: false, hideAll: false },
};
export const DEFAULT_CHART_LIBRARY: ChartLibrary = {
  favorites: [...CHART_ACTION_KEYS], favoriteSlots: { 'action:search': 0, 'action:add': 1 }, templates: [], actionsMigrated: true,
};

// Bibliotecas antigas (salvas antes dos pins de ação) ganham a lupa e o + pinados
// nas duas primeiras vagas, empurrando os favoritos existentes para a frente.
export function withDefaultActions(library: ChartLibrary): ChartLibrary {
  if (library.actionsMigrated) return library;
  const slots = favoritePositions(library);
  const additions = CHART_ACTION_KEYS.filter(key => !slots.has(key));
  const shift = additions.length;
  const shifted = new Map<string, number>();
  for (const [key, slot] of slots) shifted.set(key, slot + shift);
  additions.forEach((key, index) => shifted.set(key, index));
  return {
    ...library, favorites: [...shifted.keys()], favoriteSlots: Object.fromEntries(shifted),
    favoriteSeparators: library.favoriteSeparators?.map(slot => slot + shift), actionsMigrated: true,
  };
}

export function indicatorLabel(indicator: Indicator) {
  if (indicator.kind === 'builder') return indicator.builder?.name ?? 'Builder indicator';
  if (indicator.kind === 'volume') return 'Volume';
  if (indicator.kind === 'kma') return 'Key Moving Averages';
  if (indicator.kind === 'rsline') return `RS Line · ${indicator.rs?.benchmark ?? 'SPY'}`;
  return technicalDefinition(indicator.kind)?.name ?? (indicator.outputs?.hideInputs ? indicator.kind.toUpperCase() :
    `${indicator.kind.toUpperCase()} ${indicator.period}`);
}

const color = (value: string) => typeof value === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value);
const flag = (value: boolean) => typeof value === 'boolean';

function validIndicatorOutput(value?: IndicatorOutput) {
  return value === undefined || !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, setting]) => {
    if (key === 'axisBadges' || key === 'legendValues' || key === 'dataBox' || key === 'hideInputs') return flag(setting as boolean);
    if (key === 'lineStyle') return setting === 'default' || setting === 'solid' || setting === 'dashed' || setting === 'dotted';
    if (key === 'precision') return typeof setting === 'number' && Number.isInteger(setting) && setting >= -1 && setting <= 4;
    return false;
  });
}

export function studyIntervals(kind: IndicatorKind): Timeframe[] {
  if (technicalDefinition(kind)?.intradayOnly) return TIMEFRAMES.map(item => item.id).filter(isIntraday);
  if (kind === 'breakouts') return ['1D'];
  return TIMEFRAMES.map(item => item.id);
}

export function indicatorVisible(indicator: Indicator, timeframe: Timeframe) {
  if (technicalDefinition(indicator.kind)?.intradayOnly && !isIntraday(timeframe)) return false;
  if (indicator.kind === 'breakouts' && timeframe !== '1D') return false;
  // Built-in timeframes keep their exact study whitelist; custom ones fall back to the unit rules above.
  if (isBuiltinTimeframe(timeframe) && !studyIntervals(indicator.kind).includes(timeframe)) return false;
  return indicator.visibility ? visibleInRange(indicator.visibility, timeframe) :
    !indicator.visibleOn || indicator.visibleOn.includes(timeframe);
}

function validBuilderIndicator(value?: BuilderIndicator) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.id !== 'string' || !value.id.trim() || value.id.length > 256 ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80 ||
      value.overrideColor !== undefined && !flag(value.overrideColor) ||
      value.overrideWidth !== undefined && !flag(value.overrideWidth) ||
      !Object.keys(value).every(key => ['id', 'name', 'inputs', 'overrideColor', 'overrideWidth'].includes(key))) return false;
  const { inputs } = value;
  return inputs === undefined || !!inputs && typeof inputs === 'object' && !Array.isArray(inputs) &&
    Object.keys(inputs).length <= 128 && Object.entries(inputs).every(([key, input]) =>
      /^[a-zA-Z_]\w*\.[a-z]+$/.test(key) && typeof input === 'string' && input.length <= 120);
}

function validIndicator(indicator: Indicator) {
  return indicator && typeof indicator.id === 'string' && !!indicator.id &&
      (availableIndicator(indicator.kind) || !!technicalDefinition(indicator.kind)) && Number.isSafeInteger(indicator.period) && indicator.period > 0 &&
      color(indicator.color) && Number.isInteger(indicator.width) && indicator.width >= 1 && indicator.width <= 5 &&
      flag(indicator.behindPrice) && flag(indicator.colorByBar) && validIndicatorOutput(indicator.outputs) &&
      (indicator.abovePrice === undefined || flag(indicator.abovePrice)) &&
      (indicator.paneRatio === undefined || Number.isFinite(indicator.paneRatio) && indicator.paneRatio > 0) &&
      (indicator.kind === 'kma' ? validKma(indicator.kma) : indicator.kma === undefined) &&
      (indicator.kind === 'builder' ? validBuilderIndicator(indicator.builder) : indicator.builder === undefined) &&
      (indicator.kind === 'rsline' ? validRs(indicator.rs) : indicator.rs === undefined) && validTechnicalValues(indicator.kind, indicator.study) &&
    validIndicatorVisibility(indicator.visibility) &&
    (indicator.visibleOn === undefined || Array.isArray(indicator.visibleOn) &&
      indicator.visibleOn.every(tf => studyIntervals(indicator.kind).includes(tf)) &&
      new Set(indicator.visibleOn).size === indicator.visibleOn.length);
}

function validIndicatorDefaults(defaults?: ChartLibrary['indicatorDefaults']) {
  return defaults === undefined || !!defaults && typeof defaults === 'object' && !Array.isArray(defaults) &&
    Object.entries(defaults).every(([kind, value]) => !!value && typeof value === 'object' && !Array.isArray(value) &&
      kind !== 'builder' && validIndicator({ ...value, id: 'default', kind: kind as IndicatorKind }));
}

function validBuilderDefaults(defaults?: ChartLibrary['builderDefaults']) {
  return defaults === undefined || !!defaults && typeof defaults === 'object' && !Array.isArray(defaults) &&
    Object.entries(defaults).every(([id, value]) => value?.builder?.id === id &&
      validIndicator({ ...value, id: 'default', kind: 'builder' }));
}

function validTemplateSettings(value: TemplateSettings) {
  const appearance = value?.appearance;
  return !!appearance && validAdvancedAppearance(appearance.advanced) && validDataBox(appearance.dataBox) &&
    validChartDataBar(appearance.dataBar) && CHART_TYPES.some(type => type.id === value.type) &&
    [appearance.background, appearance.up, appearance.down].every(color) &&
    [appearance.grid, appearance.crosshair, appearance.showLegend, appearance.showOhlc, appearance.showVolume].every(flag) &&
    ['linear', 'log', 'percent'].includes(appearance.scale) &&
    Array.isArray(value.indicators) && value.indicators.every(validIndicator) &&
    new Set(value.indicators.map(indicator => indicator.id)).size === value.indicators.length &&
    value.indicators.filter(indicator => indicator.kind === 'volume').length <= 1;
}

export function validChartSettings(value: ChartSettings) {
  return validTemplateSettings(value) && validTimeframe(value.timeframe) &&
    (value.staticMode === undefined || flag(value.staticMode)) && validStaticRange(value.staticRange) &&
    validStaticMargin(value.staticRightMargin) &&
    validDrawingBook(value.drawingBook) && !!value.drawings && ['off', 'weak', 'strong'].includes(value.drawings.magnet) &&
    [value.drawings.quickDraw, value.drawings.hideAll, value.drawings.lockAll].every(flag) &&
    (value.drawings.hideAnnotations === undefined || flag(value.drawings.hideAnnotations));
}

export function favoritePositions(library: ChartLibrary): Map<string, number> {
  const { favorites, favoriteSlots } = library;
  return new Map(favorites.map((key, index) => [key, favoriteSlots?.[key] ?? index]));
}

export function toggleChartFavorite(library: ChartLibrary, key: string): ChartLibrary {
  const slots = favoritePositions(library);
  let favoriteGroups = library.favoriteGroups;
  if (slots.delete(key)) {
    favoriteGroups = favoriteGroups?.filter(group => group.id !== key).map(group =>
      group.members.includes(key) ? { ...group, members: group.members.filter(member => member !== key) } : group);
  } else {
    const taken = new Set(slots.values());
    let position = 0;
    while (taken.has(position)) position++;
    slots.set(key, position);
  }
  return { ...library, favorites: [...slots.keys()], favoriteSlots: Object.fromEntries(slots), favoriteGroups };
}

export function saveFavoriteGroup(library: ChartLibrary, label: string, id?: string): ChartLibrary {
  const name = label.trim();
  if (!name || name.length > 32) return library;
  const groups = library.favoriteGroups ?? [];
  if (id) return { ...library, favoriteGroups: groups.map(group => group.id === id ? { ...group, label: name } : group) };
  const group = { id: 'group:' + crypto.randomUUID(), label: name, members: [] };
  return { ...toggleChartFavorite(library, group.id), favoriteGroups: [...groups, group] };
}

export function moveFavoriteToGroup(library: ChartLibrary, key: string, id?: string): ChartLibrary {
  const groups = library.favoriteGroups ?? [];
  if (key.startsWith('group:') || id && !groups.some(group => group.id === id)) return library;
  return { ...library, favoriteGroups: groups.map(group => {
    const members = group.members.filter(member => member !== key);
    return { ...group, members: group.id === id ? [...members, key] : members };
  }) };
}

export function restoreChartFavorite(library: ChartLibrary, key: string, capacity: number, visible: readonly number[]): ChartLibrary {
  const group = library.favoriteGroups?.find(item => item.members.includes(key));
  if (!group) return library;
  const restored = moveFavoriteToGroup(library, key);
  const slots = favoritePositions(library);
  const original = slots.get(key);
  if (original === undefined || original < capacity || !capacity) return restored;

  // A grouped favorite keeps its old slot, which can be outside the current
  // chart width. A hidden member can trade places with it without losing a pin.
  const occupied = new Set(visible);
  let destination = 0;
  while (destination < capacity && occupied.has(destination)) destination++;
  if (destination === capacity) {
    const groupSlot = slots.get(group.id)!;
    destination = groupSlot + 1 < capacity ? groupSlot + 1 : Math.max(0, groupSlot - 1);
  }
  return swapFavoriteSlots(restored, slots, key, original, destination);
}

export function moveChartFavorite(library: ChartLibrary, key: string, destination: number): ChartLibrary {
  const slots = favoritePositions(library);
  const original = slots.get(key);
  const group = library.favoriteGroups?.find(item => slots.get(item.id) === destination);
  if (group && !key.startsWith('group:') && (original !== undefined || key.startsWith('drawingTemplate:')))
    return moveFavoriteToGroup(library, key, group.id);
  if (original === undefined || original === destination || !Number.isSafeInteger(destination) || destination < 0) return library;

  return swapFavoriteSlots(library, slots, key, original, destination);
}

// Returning a member always swaps positions. Dropping on a group is the
// separate operation handled above, even if the group is the only visible slot.
function swapFavoriteSlots(library: ChartLibrary, slots: Map<string, number>, key: string, original: number, destination: number) {
  for (const [other, position] of slots) {
    if (position === destination) slots.set(other, original);
  }
  slots.set(key, destination);
  return { ...library, favoriteSlots: Object.fromEntries(slots) };
}

// Drawing-template favorites are kept per asset, so each symbol shows only the templates pinned for it.
export function toggleDrawingFavorite(library: ChartLibrary, symbol: string, key: string): ChartLibrary {
  const all = library.drawingFavorites ?? {};
  const list = all[symbol] ?? [];
  const next = list.includes(key) ? list.filter(item => item !== key) : [...list, key];
  const updated = { ...all };
  if (next.length) updated[symbol] = next; else delete updated[symbol];
  return { ...library, drawingFavorites: Object.keys(updated).length ? updated : undefined };
}

function validDrawingFavorites(value?: Record<string, string[]>) {
  return value === undefined || (!!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.values(value).every(list => Array.isArray(list) && list.length > 0 &&
      list.every(key => typeof key === 'string' && !!key) && new Set(list).size === list.length));
}

export function toggleFavoriteSeparator(library: ChartLibrary, slot: number): ChartLibrary {
  if (!Number.isSafeInteger(slot) || slot <= 0) return library;
  const current = library.favoriteSeparators ?? [];
  const next = current.includes(slot) ? current.filter(value => value !== slot) : [...current, slot].sort((a, b) => a - b);
  return { ...library, favoriteSeparators: next.length ? next : undefined };
}

function validFavoriteSeparators(value?: number[]) {
  return value === undefined || (Array.isArray(value) && value.every(slot => Number.isSafeInteger(slot) && slot > 0));
}

export function removeCustomTimeframe(library: ChartLibrary, id: Timeframe): ChartLibrary {
  const list = (library.customTimeframes ?? []).filter(tf => tf !== id);
  const key = 'timeframe:' + id;
  const remaining = library.favorites.includes(key) ? toggleChartFavorite(library, key) : library;
  return { ...remaining, customTimeframes: list.length ? list : undefined };
}

function validCustomTimeframes(value?: Timeframe[]) {
  return value === undefined || (Array.isArray(value) &&
    value.every(id => typeof id === 'string' && validTimeframe(id) && !isBuiltinTimeframe(id)) &&
    new Set(value).size === value.length);
}

function validFavoriteSlots(favorites: string[], slots?: Record<string, number>) {
  if (slots === undefined) return true;
  return !!slots && typeof slots === 'object' && !Array.isArray(slots) &&
    Object.keys(slots).length === favorites.length && favorites.every(key =>
      Object.hasOwn(slots, key) && Number.isSafeInteger(slots[key]) && slots[key] >= 0) &&
    new Set(Object.values(slots)).size === favorites.length;
}

function validFavoriteGroups(library: ChartLibrary) {
  const groups = library.favoriteGroups;
  if (groups === undefined) return true;
  if (!Array.isArray(groups)) return false;
  const taken = new Set<string>();
  const pinned = new Set(library.favorites);
  for (const group of groups) {
    if (!group || typeof group.id !== 'string' || !group.id.startsWith('group:') || !pinned.has(group.id) ||
        taken.has(group.id) || typeof group.label !== 'string' || !group.label.trim() || group.label.length > 32 ||
        !Array.isArray(group.members)) return false;
    taken.add(group.id);
    for (const key of group.members) {
      if (typeof key !== 'string' || key.startsWith('group:') || taken.has(key) ||
          !pinned.has(key) && !key.startsWith('drawingTemplate:')) return false;
      taken.add(key);
    }
  }
  return true;
}

export function validChartLibrary(value: ChartLibrary) {
  return !!value && (value.actionsMigrated === undefined || typeof value.actionsMigrated === 'boolean') &&
    validIndicatorDefaults(value.indicatorDefaults) && validBuilderDefaults(value.builderDefaults) && validDrawingLibrary(value.drawingDefaults) &&
    validDrawingTemplates(value.drawingTemplates) && Array.isArray(value.favorites) && value.favorites.every(id => typeof id === 'string' && !!id) &&
    new Set(value.favorites).size === value.favorites.length && validFavoriteSlots(value.favorites, value.favoriteSlots) &&
    validFavoriteGroups(value) && validFavoriteSeparators(value.favoriteSeparators) && validDrawingFavorites(value.drawingFavorites) &&
    validCustomTimeframes(value.customTimeframes) &&
    Array.isArray(value.templates) && value.templates.every(template => template && typeof template.id === 'string' && !!template.id &&
      typeof template.name === 'string' && !!template.name.trim() &&
      (template.icon === undefined || typeof template.icon === 'string' && template.icon.length <= 2) &&
      (template.symbol === undefined || typeof template.symbol === 'string' && validTicker(template.symbol)) &&
      (template.timeframe === undefined || validTimeframe(template.timeframe)) && validTemplateSettings(template.settings) &&
      validTemplateView(template.view)) &&
    new Set(value.templates.map(template => template.id)).size === value.templates.length;
}
