import { matchesRetiredSymbols, removeRetiredMarketSnapshots, removeRetiredSamples } from './retiredMarketSamples.ts';
import { validEarningsEvents } from './earningsCalendar.ts';
import type { EarningsEvent } from './earningsCalendar.ts';
import { validEconomicEvents } from './economicCalendar.ts';
import type { EconomicEvent } from './economicCalendar.ts';
import { validNaaimReports } from './naaimExposure.ts';
import type { NaaimReport } from './naaimExposure.ts';
import { validCustomIndexes } from './customIndex.ts';
import { validDexBuckets } from './dexFlow.ts';
import { validTransferBuckets } from './largeTransfers.ts';
import type { TransferBucket } from './largeTransfers.ts';
import { validDepthBook } from './liquidityDepth.ts';
import type { DepthBook } from './liquidityDepth.ts';
import { validWhaleBuckets } from './whaleFlow.ts';
import type { WhaleBucket } from './whaleFlow.ts';
import type { DexBucket } from './dexFlow.ts';
import { validNewsItems } from './news.ts';
import type { NewsItem } from './news.ts';
import type { CustomIndex } from './customIndex.ts';
import { validCotMarkets } from './cotPositioning.ts';
import type { CotMarket } from './cotPositioning.ts';
import { validMarketBrief } from './marketBrief.ts';
import type { MarketBriefSnapshot } from './marketBrief.ts';
import { validAnalystRatingDays } from './analystRatings.ts';
import type { AnalystRatingDay } from './analystRatings.ts';
import { validTopMoverDays } from './topMovers.ts';
import type { TopMoverDay } from './topMovers.ts';
import { validIndustryRankHistory } from './industryRanks.ts';
import type { IndustryRankHistory } from './industryRanks.ts';
import { validMarketHistory } from './marketHistory.ts';
import type { MarketHistory } from './marketHistory.ts';
import { validPinOrder } from '../pinOrder.ts';
import type { Pin } from '../pinOrder.ts';
import { validTicker } from '../validTicker.ts';
import type { WatchCharts } from './watchChartSettings.ts';
import { validWatchCharts } from './watchChartSettings.ts';
import type { WatchSeasonality } from './watchSeasonalitySettings.ts';
import { validWatchSeasonality } from './watchSeasonalitySettings.ts';
import { NOTE_TOOL_IDS, validNoteBook } from './marketNotes.ts';
import type { NoteBook, NoteToolId } from './marketNotes.ts';
import { assetClasses, validAssetPreferences, validMetricsCompanyProfile, validMetricsPreferences, validMetricsProfiles } from './metricsProfilePreferences.ts';
import type { AssetClass, MetricsCompanyProfile, MetricsPreferences, MetricsProfile } from './metricsProfilePreferences.ts';
import { normalizeSearch } from './SearchField.tsx';
import { compileWatchFormula, MAX_WATCH_DEPTH, MAX_WATCH_FORMULA_LENGTH } from './watchFormula.ts';
import { watchPriceField } from './watchPriceFields.ts';
import { metricIdFromFormula, watchMetricId } from '../metrics/formulaKey.ts';
import { panelFields, panelFieldValue } from '../metrics/metricSections.ts';
import type { MetricValues } from '../metrics/inputs.ts';
import { compileScanRule, scanValues, validScanRule } from './watchScreenRules.ts';
import type { ScanRule } from './watchScreenRules.ts';
import { validWatchColorRules, validWatchComparison } from './watchColumnColors.ts';
import type { WatchColorRule, WatchComparison } from './watchColumnColors.ts';

export const WATCH_COLUMNS = { Ticker: 66, Formula: 96, Theme: 126, Sector: 150, Industry: 160, 'Sub-Industry': 180 } as const;

export type WatchFieldId = keyof typeof WATCH_COLUMNS;
export type WatchColumnId = WatchFieldId | `custom:${WatchFieldId}:${string}`;

export function watchColumnField(id: WatchColumnId): WatchFieldId {
  return (id.startsWith('custom:') ? id.slice(7, id.lastIndexOf(':')) : id) as WatchFieldId;
}

function validWatchColumnId(id: WatchColumnId) {
  return typeof id === 'string' && Object.hasOwn(WATCH_COLUMNS, watchColumnField(id)) &&
    (id.startsWith('custom:') ? /^custom:[^:]+:[0-9a-f-]{36}$/.test(id) : id !== 'Formula');
}
export type WatchColumn = { id: WatchColumnId; metricKey?: string; width?: number; label?: string; coloredText?: boolean; coloredBackground?: boolean; textRules?: WatchColorRule[]; backgroundRules?: WatchColorRule[]; showBoolean?: boolean; booleanValues?: Record<string, boolean>; formula?: string; booleanFormula?: string; booleanComparison?: WatchComparison; formulaMode?: 'calculation' | 'code'; divider?: 'left' | 'right' };
type WatchSortOrder = { id: WatchColumnId; direction: 'ascending' | 'descending' | 'alphabetical' };
export type WatchSort = WatchSortOrder & { previous?: WatchSortOrder };
export const COMPANY_COLUMNS = { Theme: 'theme', Sector: 'sector', Industry: 'industry', 'Sub-Industry': 'subIndustry' } as const;
/** Colunas em que o valor é um link: clicar abre as empresas daquele grupo. */
const GROUP_COLUMNS = ['Sector', 'Industry', 'Sub-Industry', 'Theme'] as const;
export type CompanyGroupColumn = typeof GROUP_COLUMNS[number];
export const COMPANY_GROUP_COLUMNS = new Set<string>(GROUP_COLUMNS);
export const isNumericWatchColumn = (id: WatchColumnId) => {
  const field = watchColumnField(id);
  return field !== 'Ticker' && !Object.hasOwn(COMPANY_COLUMNS, field);
};

export type CompanyData = { assetClass?: AssetClass } & Partial<Record<typeof COMPANY_COLUMNS[keyof typeof COMPANY_COLUMNS] | 'industryGroup' | 'history' | 'ceo' | 'partnerships', string>> & {
  websites?: string[];
  fundCounts?: Record<string, number>;
};
export const WATCH_FLAGS = {
  red: { label: 'Red', list: 'Redlist' },
  orange: { label: 'Orange', list: 'Orangelist' },
  yellow: { label: 'Yellow', list: 'Yellowlist' },
  green: { label: 'Green', list: 'Greenlist' },
  blue: { label: 'Blue', list: 'Bluelist' },
  cyan: { label: 'Cyan', list: 'Cyanlist' },
  teal: { label: 'Teal', list: 'Teallist' },
  lime: { label: 'Lime', list: 'Limelist' },
  purple: { label: 'Purple', list: 'Purplelist' },
  lavender: { label: 'Lavender', list: 'Lavenderlist' },
  pink: { label: 'Pink', list: 'Pinklist' },
  magenta: { label: 'Magenta', list: 'Magentalist' },
  white: { label: 'White', list: 'Whitelist' },
  gray: { label: 'Gray', list: 'Graylist' },
} as const;
export type WatchFlag = keyof typeof WATCH_FLAGS;
export const DEFAULT_FLAG_FAVORITES: readonly WatchFlag[] = ['red', 'orange', 'yellow', 'green', 'blue'];
export const WATCH_FLAG_IDS = Object.keys(WATCH_FLAGS) as WatchFlag[];
export const DEFAULT_LINK_COLOR: WatchFlag = 'yellow';
const UNIVERSE_ID = 'universe';
// Keep the old list ID so screener references and user settings survive the rename.
export const UNIVERSE_WATCHLIST_ID = 'favorites';
const FAVORITES_FOLDER: WatchFolder = { id: 'favorite-watchlists', name: 'Favorites' };
const RETIRED_INDEX_LISTS = new Map([['universe-sp500', 'S&P500'], ['universe-nasdaq', 'Nasdaq'], ['universe-dow-jones', 'Dow Jones']]);
const UNIVERSE_DEFAULTS: WatchList[] = [
  { id: UNIVERSE_WATCHLIST_ID, name: 'Universe', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-sectors', name: 'Sectors', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-indices', name: 'Indices', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-after-hours', name: 'After hours', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-dividends', name: 'Dividendos', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-fundamentals', name: 'Fundamentos', folderId: UNIVERSE_ID, symbols: [] },
];
function matchesUniverseDefault(list: WatchList, preset: WatchList) {
  return preset.id === list.id || (preset.id !== UNIVERSE_WATCHLIST_ID && list.folderId === UNIVERSE_ID && list.name.trim().toLowerCase() === preset.name.toLowerCase());
}

export function isFixedWatchlist(list: WatchList) {
  return UNIVERSE_DEFAULTS.some(preset => matchesUniverseDefault(list, preset));
}

export function canDeleteWatchItem(data: MarketData, kind: 'folder' | 'list', id: string) {
  return kind === 'folder' ? id !== UNIVERSE_ID && id !== FAVORITES_FOLDER.id : !data.lists.some(list => list.id === id && isFixedWatchlist(list));
}

const MY_WATCHLISTS: WatchFolder = { id: 'my-watchlists', name: 'My watchlists' };
export const WATCH_COLUMN_IDS = (Object.keys(WATCH_COLUMNS) as WatchFieldId[]).filter(id => id !== 'Formula');
export const DEFAULT_WATCH_COLUMNS: WatchColumn[] = [{ id: 'Ticker' }];
export const MIN_WATCH_COLUMN_WIDTH = 44;
export const MAX_WATCH_COLUMN_WIDTH = 480;
export { validTicker };

export type WatchSource = { kind: 'folder' | 'list'; id: string };
export type WatchScreen = { source?: WatchSource } & ({ condition: string; rules?: never } | { condition?: never; rules: ScanRule[] });
export type Screener = { kind: 'folder' | 'list'; id: string; direction: 'all' | 'up' | 'down' };
export type WatchFolder = Pin & { id: string; name: string; parentId?: string; closed?: boolean; screen?: WatchScreen };
export type WatchList = Pin & { charts?: WatchCharts; seasonality?: WatchSeasonality; view?: 'charts' | 'columns' | 'seasonality'; id: string; name: string; folderId: string | null; symbols: string[]; favorite?: boolean; columns?: WatchColumn[]; sort?: WatchSort; flag?: WatchFlag; color?: WatchFlag; screen?: WatchScreen; history?: Record<string, string[]> };
export const MAX_COLUMN_TEMPLATES = 50;
export type ColumnTemplate = { name: string; columns: WatchColumn[]; favorite?: boolean };

export type MarketData = MarketHistory & MetricsPreferences & {
  metricsCompanyProfile?: MetricsCompanyProfile;
  metricsProfiles?: MetricsProfile[];
  activeMetricsProfile?: string;
  assetClasses?: Record<string, AssetClass>;
  metricsClassTemplates?: Partial<Record<AssetClass, string | null>>;
  columnTemplates?: ColumnTemplate[];
  themeWatchlists?: string[];
  earningsEvents?: EarningsEvent[];
  economicEvents?: EconomicEvent[];
  companies?: Record<string, CompanyData>;
  industryRankHistory?: IndustryRankHistory;
  topMoverDays?: TopMoverDay[];
  analystRatingDays?: AnalystRatingDay[];
  marketBrief?: MarketBriefSnapshot | null;
  cotMarkets?: CotMarket[];
  customIndexes?: CustomIndex[];
  news?: NewsItem[];
  /** Fluxo on-chain por token. */
  dexFlow?: Record<string, DexBucket[]>;
  /** As transferências grandes, por token e por corte de tamanho. */
  largeTransfers?: Record<string, Record<string, TransferBucket[]>>;
  /** A poça de cada token em volta do preço. */
  depthBooks?: Record<string, DepthBook>;
  /** O fluxo grande, por token e por corte de tamanho. */
  whaleFlow?: Record<string, Record<string, WhaleBucket[]>>;
  naaimReports?: NaaimReport[];
  folders: WatchFolder[];
  lists: WatchList[];
  notes: Record<string, string>;
  noteBook?: NoteBook;
  favoriteNoteTools?: NoteToolId[];
  listId?: string;
  symbol?: string;
  linkSymbols?: Partial<Record<WatchFlag, string>>;
  /* A estratégia escolhida em cada bandeira, pelo mesmo caminho do ticker: apertar numa
     estratégia faz as caixas daquela cor mostrarem ela. */
  linkStrategies?: Partial<Record<WatchFlag, string>>;
  screener?: Screener;
  flags?: Record<string, WatchFlag>;
  pinnedWatchSymbols?: string[];
  customWatchMetrics?: Record<string, string>;
  /** Builder ownership is optional for existing dashboards and non-Builder formulas. */
  customWatchMetricOwners?: Record<string, string>;
  watchMetrics?: Record<string, Record<string, number>>;
  // Runtime results attached by useWatchlistMarket. Persisted workspace values continue to use watchMetrics.
  resolvedMetrics?: Record<string, MetricValues>;
  // Classificação do universo, anexada por useUniverseClassification. Fica fora do workspace salvo.
  resolvedCompanies?: Record<string, CompanyData>;
  // A synced layout can arrive before this browser has any company data.
  retainCompanyColumns?: true;
  hasWatchlistPages?: true;
  hasUniverseDefaults?: true;
  hasEmptyMarketDefaults?: true;
  closedWatchFolders?: string[];
  treeCollapsed?: boolean;
  treeOnRight?: boolean;
  treeResizable?: boolean;
  treeWidth?: number;
  searchAllAssets?: boolean;
  watchDate?: string;
};

export type UpdateMarket = (update: (current: MarketData) => MarketData, options?: { undoable: false }) => Promise<boolean>;

const watchlistStateKeys = [
  'folders', 'lists', 'columnTemplates', 'themeWatchlists', 'listId', 'screener', 'flags', 'pinnedWatchSymbols',
  'customWatchMetrics', 'customWatchMetricOwners', 'comparisonSymbols', 'hasWatchlistPages', 'hasUniverseDefaults',
  'hasEmptyMarketDefaults', 'closedWatchFolders', 'treeCollapsed', 'treeOnRight', 'treeResizable', 'treeWidth', 'searchAllAssets', 'watchDate',
] as const satisfies readonly (keyof MarketData)[];

export type WatchlistState = Pick<MarketData, typeof watchlistStateKeys[number]>;

export function watchlistState(data: WatchlistState): WatchlistState {
  // Keep optional keys explicit so clearing a panel setting cannot inherit another panel's saved value.
  return Object.fromEntries(watchlistStateKeys.map(key => [key, data[key]])) as WatchlistState;
}

export const DEFAULT_MARKET: MarketData = {
  folders: [FAVORITES_FOLDER, { id: UNIVERSE_ID, name: 'Universe' }, MY_WATCHLISTS],
  hasWatchlistPages: true,
  hasUniverseDefaults: true,
  hasEmptyMarketDefaults: true,
  lists: UNIVERSE_DEFAULTS,
  notes: {},
};

export function updateLegacyMarket(data: MarketData): MarketData {
  if (!data.hasWatchlistPages) {
    const exists = data.folders.some(folder => folder.id === MY_WATCHLISTS.id || folder.name.trim().toLowerCase() === 'my watchlists');
    data = { ...data, hasWatchlistPages: true, folders: exists ? data.folders : [...data.folders, MY_WATCHLISTS] };
  }
  const legacy = data.lists.find(list => list.id === 'screen');
  const favorites = data.lists.find(list => list.id === 'favorites');
  const defaultFolder = data.folders.some(folder => folder.id === UNIVERSE_ID && folder.name === 'Universe');
  const untouchedFavorites = favorites?.name === 'Fav' && favorites.folderId === UNIVERSE_ID &&
    favorites.favorite === true && matchesRetiredSymbols(favorites.symbols, 'favorites');
  // Convert only the untouched starter set. A customized list may be intentional.
  if (defaultFolder && data.lists.length === 2 && untouchedFavorites && legacy?.name === 'SCREENER' &&
      legacy.folderId === UNIVERSE_ID && !legacy.favorite && matchesRetiredSymbols(legacy.symbols, 'screener')) {
    data = { ...data, lists: [{ ...favorites, name: 'Favorites' }] };
  }

  data = removeRetiredMarketSnapshots(data);
  if (!data.hasEmptyMarketDefaults) data = removeRetiredSamples(data, UNIVERSE_WATCHLIST_ID);

  for (const list of data.lists) {
    if (RETIRED_INDEX_LISTS.get(list.id) !== list.name || list.symbols.length || list.screen || list.columns || list.sort || list.pinned ||
      Object.values(list.history ?? {}).some(symbols => symbols.length) ||
      [...data.lists, ...data.folders].some(item => item.screen?.source?.kind === 'list' && item.screen.source.id === list.id)) continue;
    data = deleteWatchItem(data, 'list', list.id);
  }

  let folders = data.folders.some(folder => folder.id === UNIVERSE_ID)
    ? data.folders : [{ id: UNIVERSE_ID, name: 'Universe' }, ...data.folders];
  if (!folders.some(folder => folder.id === FAVORITES_FOLDER.id || folder.name.trim().toLowerCase() === 'favorites')) {
    folders = [FAVORITES_FOLDER, ...folders];
  }
  const lists = data.lists.map(list => {
    if (list.id === UNIVERSE_WATCHLIST_ID && (list.name !== 'Universe' || list.folderId !== UNIVERSE_ID)) {
      const { favorite, ...saved } = list;
      return { ...saved, name: 'Universe', folderId: UNIVERSE_ID };
    }
    return UNIVERSE_DEFAULTS.some(item => item.id === list.id) && list.folderId !== UNIVERSE_ID
      ? { ...list, folderId: UNIVERSE_ID } : list;
  });
  const defaults = UNIVERSE_DEFAULTS.filter(preset => !lists.some(list => matchesUniverseDefault(list, preset)));
  if (data.hasUniverseDefaults && folders === data.folders && !defaults.length && lists.every((list, index) => list === data.lists[index])) return data;
  return { ...data, folders, hasUniverseDefaults: true, lists: [...lists, ...defaults] };
}

export type DropSide = 'before' | 'after';

export function moveWatchItem<T>(items: T[], key: (item: T) => string, source: string, target: string | undefined, side: DropSide) {
  if (source === target) return items;
  const item = items.find(value => key(value) === source);
  if (item === undefined) return items;
  const remaining = items.filter(value => key(value) !== source);
  const targetIndex = target === undefined ? -1 : remaining.findIndex(value => key(value) === target);
  if (target !== undefined && targetIndex === -1) return items;
  remaining.splice(targetIndex === -1 ? remaining.length : targetIndex + Number(side === 'after'), 0, item);
  return remaining;
}

export function watchLocalDate(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function validWatchDate(date: string) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function validSymbols(symbols: unknown): symbols is string[] {
  return Array.isArray(symbols) && symbols.every(symbol => typeof symbol === 'string' && validTicker(symbol)) &&
    new Set(symbols).size === symbols.length;
}

export function recordWatchlistHistory(data: MarketData, date: string): MarketData {
  const lists = data.lists.map(list => {
    const saved = list.history?.[date];
    const symbols = list.screen ? watchSymbolsFor(data, { kind: 'list', id: list.id }) : list.symbols;
    if (saved?.length === symbols.length && saved.every((symbol, index) => symbol === symbols[index])) return list;
    return { ...list, history: { ...list.history, [date]: symbols } };
  });
  return lists.every((list, index) => list === data.lists[index]) ? data : { ...data, lists };
}

function validColumns(columns: WatchColumn[]) {
  return Array.isArray(columns) && columns.length > 0 && columns.every(column =>
    column && validWatchColumnId(column.id) &&
    (column.metricKey === undefined || isNumericWatchColumn(column.id) && panelFields.has(column.metricKey)) &&
    (column.label === undefined || typeof column.label === 'string' && !!column.label.trim() && column.label.length <= 80) &&
    (column.showBoolean === undefined || typeof column.showBoolean === 'boolean') &&
    (column.booleanValues === undefined || !!column.booleanValues && typeof column.booleanValues === 'object' &&
      !Array.isArray(column.booleanValues) && Object.entries(column.booleanValues).every(([symbol, value]) =>
        validTicker(symbol) && typeof value === 'boolean')) &&
    (column.divider === undefined || column.divider === 'left' || column.divider === 'right') &&
    (column.formulaMode === undefined || column.formulaMode === 'calculation' || column.formulaMode === 'code') &&
    (column.formula === undefined || validFormula(column.formula)) &&
    (column.booleanFormula === undefined || validFormula(column.booleanFormula)) &&
    (column.booleanComparison === undefined || validWatchComparison(column.booleanComparison)) &&
    (column.textRules === undefined || validWatchColorRules(column.textRules)) &&
    (column.backgroundRules === undefined || validWatchColorRules(column.backgroundRules)) &&
    (column.coloredText === undefined || typeof column.coloredText === 'boolean') &&
    (column.coloredBackground === undefined || typeof column.coloredBackground === 'boolean') && (column.width === undefined ||
      Number.isInteger(column.width) && column.width >= MIN_WATCH_COLUMN_WIDTH && column.width <= MAX_WATCH_COLUMN_WIDTH)) &&
    new Set(columns.map(column => column.id)).size === columns.length;
}

function validWatchSort(sort: WatchSortOrder) {
  return sort && validWatchColumnId(sort.id) && (sort.direction === 'ascending' || sort.direction === 'descending' ||
    sort.direction === 'alphabetical' && !isNumericWatchColumn(sort.id));
}

function validCompanyData(company: CompanyData) {
  if (!company || typeof company !== 'object' || Array.isArray(company)) return false;
  const { websites, fundCounts, assetClass, ...fields } = company;
  if (assetClass !== undefined && !assetClasses.includes(assetClass)) return false;
  return Object.values(fields).every(value => typeof value === 'string') &&
    (websites === undefined || Array.isArray(websites) && websites.every(value => typeof value === 'string')) &&
    (fundCounts === undefined || !!fundCounts && typeof fundCounts === 'object' && !Array.isArray(fundCounts) &&
      Object.entries(fundCounts).every(([date, count]) => validWatchDate(date) && Number.isInteger(count) && count >= 0));
}

// Remove unavailable columns from saved watchlists and templates.
export function restoreWatchColumns(data: MarketData): MarketData {
  if (!data || !Array.isArray(data.lists)) return data;

  function restore(columns: WatchColumn[]) {
    if (!Array.isArray(columns)) return columns;
    const available = columns.filter(column => {
      if (!column || typeof column.id !== 'string') return true;
      if (!validWatchColumnId(column.id)) return false;
      if (column.id.startsWith('custom:') || column.id === 'Ticker' || data.retainCompanyColumns === true) return true;
      // As três da taxonomia vêm do diretório do universo em qualquer conta, e ele pode chegar
      // depois desta leitura: a coluna não pode mais sumir sozinha no carregamento seguinte. Só
      // Theme, que é dado do próprio usuário, some quando nenhuma empresa tem o campo.
      if (column.id === 'Sector' || column.id === 'Industry' || column.id === 'Sub-Industry') return true;
      const field = COMPANY_COLUMNS[column.id as keyof typeof COMPANY_COLUMNS];
      return Object.values(marketCompanies(data)).some(company => !!company?.[field]);
    });
    if (available.length === columns.length) return columns;
    return available.length ? available : DEFAULT_WATCH_COLUMNS;
  }

  return {
    ...data,
    lists: data.lists.map(list => {
      if (!list) return list;
      const columns = list.columns === undefined ? undefined : restore(list.columns);
      const hasColumn = (id: WatchColumnId) => Array.isArray(columns ?? DEFAULT_WATCH_COLUMNS) &&
        (columns ?? DEFAULT_WATCH_COLUMNS).some(column => column?.id === id);
      let sort = list.sort;
      if (sort && !hasColumn(sort.id)) sort = undefined;
      else if (sort?.previous && !hasColumn(sort.previous.id)) sort = { id: sort.id, direction: sort.direction };
      return columns === list.columns && sort === list.sort ? list : { ...list, columns, sort };
    }),
    ...(Array.isArray(data.columnTemplates) && {
      columnTemplates: data.columnTemplates.map(template => template && { ...template, columns: restore(template.columns) }),
    }),
  };
}

export function validMarketData(value: unknown): value is MarketData {
  if (!value || typeof value !== 'object') return false;
  const { folders, lists, columnTemplates, themeWatchlists, earningsEvents, economicEvents, companies, industryRankHistory, topMoverDays, analystRatingDays, marketBrief, cotMarkets, customIndexes, news, dexFlow, whaleFlow, depthBooks, largeTransfers, naaimReports, customWatchMetrics, customWatchMetricOwners, watchMetrics, notes, noteBook, favoriteNoteTools, metricsProfiles, activeMetricsProfile, metricsCompanyProfile, listId, symbol, linkSymbols, linkStrategies, screener, flags, pinnedWatchSymbols, retainCompanyColumns, hasWatchlistPages, hasUniverseDefaults, hasEmptyMarketDefaults, closedWatchFolders, treeCollapsed, treeOnRight, treeResizable, treeWidth, searchAllAssets, watchDate } = value as MarketData;
  const validItem = (item: WatchFolder | WatchList) => item && typeof item.id === 'string' && item.id.length > 0 &&
    typeof item.name === 'string' && item.name.trim().length > 0 && item.name.length <= 80;
  if (!Array.isArray(folders) || !folders.every(folder =>
    validItem(folder) && validPinOrder(folder) && (folder.pinned === undefined || typeof folder.pinned === 'boolean') && validWatchScreen(folder.screen) && (folder.closed === undefined || typeof folder.closed === 'boolean'))) return false;
  const folderIds = new Set(folders.map(folder => folder.id));
  if (folderIds.size !== folders.length || folders.some(folder => folder.parentId !== undefined &&
    (!folderIds.has(folder.parentId) || watchFolderPath(folders, folder.parentId).some(parent => parent.id === folder.id)))) return false;
  return validMarketHistory(value as MarketData, validSymbols, validTicker, validWatchDate) && Array.isArray(lists) && lists.every(list =>
    validItem(list) && (list.folderId === null || folderIds.has(list.folderId)) &&
    (list.view === undefined || list.view === 'charts' || list.view === 'columns' || list.view === 'seasonality') &&
    (list.seasonality === undefined || validWatchSeasonality(list.seasonality)) &&
    (list.charts === undefined || validWatchCharts(list.charts)) && validWatchScreen(list.screen) && (list.favorite === undefined || typeof list.favorite === 'boolean') &&
    validPinOrder(list) && (list.pinned === undefined || typeof list.pinned === 'boolean') &&
    (list.columns === undefined || validColumns(list.columns)) &&
    (list.flag === undefined || WATCH_FLAG_IDS.includes(list.flag) && list.folderId === UNIVERSE_ID) &&
    (list.color === undefined || WATCH_FLAG_IDS.includes(list.color)) &&
    (list.sort === undefined || validWatchSort(list.sort) && (list.columns ?? DEFAULT_WATCH_COLUMNS).some(column => column.id === list.sort?.id) &&
      (list.sort.previous === undefined || validWatchSort(list.sort.previous))) &&
    validSymbols(list.symbols) && (list.history === undefined || !!list.history && typeof list.history === 'object' &&
      !Array.isArray(list.history) && Object.entries(list.history).every(([date, symbols]) => validWatchDate(date) && validSymbols(symbols)))) &&
    new Set(lists.map(list => list.id)).size === lists.length &&
    (themeWatchlists === undefined || Array.isArray(themeWatchlists) &&
      themeWatchlists.every(id => typeof id === 'string' && id.length > 0) && new Set(themeWatchlists).size === themeWatchlists.length) &&
    (listId === undefined || typeof listId === 'string') &&
    (symbol === undefined || typeof symbol === 'string' && validTicker(symbol)) &&
    (linkSymbols === undefined || !!linkSymbols && typeof linkSymbols === 'object' && !Array.isArray(linkSymbols) &&
      Object.entries(linkSymbols).every(([flag, ticker]) => WATCH_FLAG_IDS.includes(flag as WatchFlag) && typeof ticker === 'string' && validTicker(ticker))) &&
    (linkStrategies === undefined || !!linkStrategies && typeof linkStrategies === 'object' && !Array.isArray(linkStrategies) &&
      Object.entries(linkStrategies).every(([flag, id]) => WATCH_FLAG_IDS.includes(flag as WatchFlag) && typeof id === 'string' && id.length <= 80)) &&
    (screener === undefined || !!screener && typeof screener.id === 'string' &&
      (screener.kind === 'folder' || screener.kind === 'list') && ['all', 'up', 'down'].includes(screener.direction)) &&
    (flags === undefined || !!flags && typeof flags === 'object' && !Array.isArray(flags) &&
      Object.entries(flags).every(([ticker, flag]) => validTicker(ticker) && WATCH_FLAG_IDS.includes(flag))) &&
    (columnTemplates === undefined || Array.isArray(columnTemplates) && columnTemplates.length <= MAX_COLUMN_TEMPLATES &&
      columnTemplates.every(template => template && typeof template.name === 'string' && !!template.name.trim() &&
        template.name.length <= 80 && (template.favorite === undefined || typeof template.favorite === 'boolean') && validColumns(template.columns)) &&
      new Set(columnTemplates.map(template => template.name.toLowerCase())).size === columnTemplates.length) &&
    (earningsEvents === undefined || validEarningsEvents(earningsEvents)) &&
    (economicEvents === undefined || validEconomicEvents(economicEvents)) &&
    (naaimReports === undefined || validNaaimReports(naaimReports)) &&
    (cotMarkets === undefined || validCotMarkets(cotMarkets)) &&
    (customIndexes === undefined || validCustomIndexes(customIndexes)) &&
    (news === undefined || validNewsItems(news)) &&
    (dexFlow === undefined || !!dexFlow && typeof dexFlow === 'object'
      && Object.values(dexFlow).every(validDexBuckets)) &&
    (largeTransfers === undefined || !!largeTransfers && typeof largeTransfers === 'object'
      && Object.values(largeTransfers).every(tiers => !!tiers && typeof tiers === 'object'
        && Object.values(tiers).every(validTransferBuckets))) &&
    (depthBooks === undefined || !!depthBooks && typeof depthBooks === 'object'
      && Object.values(depthBooks).every(validDepthBook)) &&
    (whaleFlow === undefined || !!whaleFlow && typeof whaleFlow === 'object'
      && Object.values(whaleFlow).every(tiers => !!tiers && typeof tiers === 'object'
        && Object.values(tiers).every(validWhaleBuckets))) &&
    (marketBrief === undefined || marketBrief === null || validMarketBrief(marketBrief)) &&
    (analystRatingDays === undefined || validAnalystRatingDays(analystRatingDays)) &&
    (topMoverDays === undefined || validTopMoverDays(topMoverDays)) &&
    (industryRankHistory === undefined || validIndustryRankHistory(industryRankHistory)) &&
    (companies === undefined || companies && typeof companies === 'object' && !Array.isArray(companies) &&
      Object.entries(companies).every(([ticker, company]) => validTicker(ticker) && validCompanyData(company))) &&
    (watchMetrics === undefined || watchMetrics && typeof watchMetrics === 'object' && !Array.isArray(watchMetrics) &&
      Object.entries(watchMetrics).every(([ticker, values]) => validTicker(ticker) && values && typeof values === 'object' &&
        !Array.isArray(values) && Object.entries(values).every(([name, value]) => /^[A-Z_][A-Z_0-9]{0,31}$/.test(name) && Number.isFinite(value)))) &&
    (customWatchMetrics === undefined || customWatchMetrics && typeof customWatchMetrics === 'object' && !Array.isArray(customWatchMetrics) &&
      Object.keys(customWatchMetrics).length <= 50 && Object.entries(customWatchMetrics).every(([name, formula]) => validWatchMetricName(name) && validFormula(formula))) &&
    (customWatchMetricOwners === undefined || customWatchMetricOwners &&
      typeof customWatchMetricOwners === 'object' && !Array.isArray(customWatchMetricOwners) &&
      Object.entries(customWatchMetricOwners).every(([name, id]) => typeof id === 'string' && id.length > 0 &&
        Object.hasOwn(customWatchMetrics ?? {}, name))) &&
    (pinnedWatchSymbols === undefined || validSymbols(pinnedWatchSymbols)) &&
    (retainCompanyColumns === undefined || retainCompanyColumns === true) &&
    (hasWatchlistPages === undefined || hasWatchlistPages === true) &&
    (hasUniverseDefaults === undefined || hasUniverseDefaults === true) &&
    (hasEmptyMarketDefaults === undefined || hasEmptyMarketDefaults === true) &&
    (watchDate === undefined || validWatchDate(watchDate)) &&
    (closedWatchFolders === undefined || Array.isArray(closedWatchFolders) &&
      closedWatchFolders.every(id => typeof id === 'string') && new Set(closedWatchFolders).size === closedWatchFolders.length) &&
    (treeCollapsed === undefined || typeof treeCollapsed === 'boolean') &&
    (treeOnRight === undefined || typeof treeOnRight === 'boolean') &&
    (treeResizable === undefined || typeof treeResizable === 'boolean') &&
    (treeWidth === undefined || Number.isFinite(treeWidth) && treeWidth >= 0 && treeWidth <= 1200) &&
    (searchAllAssets === undefined || typeof searchAllAssets === 'boolean') &&
    (noteBook === undefined || validNoteBook(noteBook, validWatchDate, flag => WATCH_FLAG_IDS.includes(flag))) &&
    (favoriteNoteTools === undefined || Array.isArray(favoriteNoteTools) && favoriteNoteTools.length <= NOTE_TOOL_IDS.length &&
      favoriteNoteTools.every(id => NOTE_TOOL_IDS.includes(id)) && new Set(favoriteNoteTools).size === favoriteNoteTools.length) &&
    (metricsCompanyProfile === undefined || validMetricsCompanyProfile(metricsCompanyProfile)) &&
    validMetricsPreferences(value as MarketData) && validMetricsProfiles(metricsProfiles, activeMetricsProfile) && validAssetPreferences(value as MarketData, validTicker) &&
    !!notes && typeof notes === 'object' && !Array.isArray(notes) &&
    Object.entries(notes).every(([symbol, note]) => validTicker(symbol) && typeof note === 'string' && note.length <= 5000);
}

// Flag lists keep their own column settings and manual order while following the dashboard's flags.
export function setWatchFlag(data: MarketData, symbol: string, flag: WatchFlag | undefined): MarketData {
  const previous = data.flags?.[symbol];
  if (previous === flag) return data;
  const flags = { ...data.flags };
  if (flag) flags[symbol] = flag;
  else delete flags[symbol];
  const lists = data.lists.map(list => {
    if (list.flag === previous && previous) return { ...list, symbols: list.symbols.filter(ticker => ticker !== symbol) };
    if (list.flag === flag && flag) return { ...list, symbols: [...list.symbols.filter(ticker => ticker !== symbol), symbol] };
    return list;
  });
  if (!flag || lists.some(list => list.flag === flag)) return { ...data, flags, lists };
  const folders = data.folders.some(folder => folder.id === UNIVERSE_ID) ?
    data.folders.map(folder => folder.id === UNIVERSE_ID && folder.closed ? { ...folder, closed: false } : folder) :
    [{ id: UNIVERSE_ID, name: 'Universe' }, ...data.folders];
  let name: string = WATCH_FLAGS[flag].list;
  for (let suffix = 2; lists.some(list => list.folderId === UNIVERSE_ID && list.name.toLowerCase() === name.toLowerCase()); suffix++) {
    name = `${WATCH_FLAGS[flag].list} (${suffix})`;
  }
  lists.push({ id: `flag:${flag}`, name, folderId: UNIVERSE_ID, flag, symbols: [symbol] });
  return { ...data, flags, folders, lists };
}

const NO_COMPANIES: Record<string, CompanyData> = {};
/** A classificação que os painéis veem: o diretório do universo, coberto pelo que a conta importou. */
export function marketCompanies(data?: MarketData): Record<string, CompanyData> {
  return data?.resolvedCompanies ?? data?.companies ?? NO_COMPANIES;
}

export function watchValue(id: WatchColumnId, symbol: string, data?: MarketData): string | number | undefined {
  const field = watchColumnField(id);
  if (field === 'Ticker') return symbol;
  if (Object.hasOwn(COMPANY_COLUMNS, field)) return marketCompanies(data)[symbol]?.[COMPANY_COLUMNS[field as keyof typeof COMPANY_COLUMNS]];
  return undefined;
}

export function companyGroupSymbols(data: MarketData, column: CompanyGroupColumn, label: string) {
  const field = COMPANY_COLUMNS[column];
  return Object.entries(marketCompanies(data)).filter(([, company]) => company[field] === label).map(([ticker]) => ticker)
    .sort((a, b) => (data.watchMetrics?.[b]?.MARKET_CAP ?? -1) - (data.watchMetrics?.[a]?.MARKET_CAP ?? -1) || a.localeCompare(b));
}

const alphabetical = new Intl.Collator(undefined, { numeric: false });
const natural = new Intl.Collator(undefined, { numeric: true });
export function sortWatchSymbols(symbols: string[], sort?: WatchSort, valueOf = watchValue) {
  if (!sort) return symbols;
  // Each value may be a formula: read it once per symbol, not once per comparison.
  const { compare } = sort.direction === 'alphabetical' ? alphabetical : natural;
  return symbols.map(symbol => ({ symbol, value: valueOf(sort.id, symbol) })).sort(({ value: left }, { value: right }) => {
    if (left === undefined) return right === undefined ? 0 : 1;
    if (right === undefined) return -1;
    const order = typeof left === 'number' && typeof right === 'number' ? left - right : compare(String(left), String(right));
    return sort.direction === 'descending' ? -order : order;
  }).map(item => item.symbol);
}

export function deleteWatchItem(data: MarketData, kind: 'folder' | 'list', id: string): MarketData {
  if (!canDeleteWatchItem(data, kind, id)) return data;
  const isFolder = kind === 'folder';
  if (!(isFolder ? data.folders : data.lists).some(item => item.id === id)) return data;
  // Ordinary lists outlive their folder. A color list and its flags form one collection.
  const removed = data.lists.filter(list => isFolder ? list.folderId === id && list.flag !== undefined : list.id === id);
  const removedIds = new Set(removed.map(list => list.id));
  const removedFlags = new Set(removed.flatMap(list => list.flag ? [list.flag] : []));
  const lists = data.lists.filter(list => !removedIds.has(list.id)).map(list =>
    isFolder && list.folderId === id ? { ...list, folderId: null, pinned: undefined, pinOrder: undefined } : list);
  const activeScreener = data.screener;
  const closesScreener = activeScreener && (activeScreener.kind === 'folder'
    ? isFolder && activeScreener.id === id : removedIds.has(activeScreener.id));
  return {
    ...data,
    folders: isFolder ? data.folders.filter(folder => folder.id !== id).map(folder =>
      folder.parentId === id ? { ...folder, parentId: data.folders.find(parent => parent.id === id)?.parentId } : folder) : data.folders,
    lists,
    listId: data.listId && removedIds.has(data.listId) ? undefined : data.listId,
    themeWatchlists: data.themeWatchlists?.filter(id => !removedIds.has(id)),
    screener: closesScreener ? undefined : activeScreener,
    flags: data.flags && removedFlags.size
      ? Object.fromEntries(Object.entries(data.flags).filter(([, flag]) => !removedFlags.has(flag))) : data.flags,
  };
}

export function watchFolderPath(folders: WatchFolder[], id?: string | null) {
  const path: WatchFolder[] = [];
  const visited = new Set<string>();
  while (id && !visited.has(id)) {
    const folder = folders.find(item => item.id === id);
    if (!folder) break;
    visited.add(id);
    path.unshift(folder);
    id = folder.parentId;
  }
  return path;
}

export function openWatchFolderPath(folders: WatchFolder[], id?: string | null) {
  const open = new Set(watchFolderPath(folders, id).map(folder => folder.id));
  return folders.map(folder => folder.closed && open.has(folder.id) ? { ...folder, closed: false } : folder);
}

function duplicateWatchName(name: string, siblings: (WatchFolder | WatchList)[]) {
  const names = new Set(siblings.map(item => normalizeSearch(item.name)));
  for (let index = 1; ; index++) {
    const suffix = index === 1 ? ' (copy)' : ' (copy ' + index + ')';
    const candidate = name.slice(0, 80 - suffix.length).trimEnd() + suffix;
    if (!names.has(normalizeSearch(candidate))) return candidate;
  }
}

export type WatchTransfer = 'move' | 'copy';

export function canTransferWatchItem(data: MarketData, source: WatchSource, destination: string | null, mode: WatchTransfer) {
  if (destination !== null && !data.folders.some(folder => folder.id === destination)) return false;
  const item = watchSourceItem(data, source);
  if (!item) return false;
  if ('symbols' in item) {
    if (mode === 'copy') return true;
    return !item.flag && !isFixedWatchlist(item) && item.folderId !== destination &&
      !data.lists.some(list => list.folderId === destination && normalizeSearch(list.name) === normalizeSearch(item.name));
  }
  if (watchFolderPath(data.folders, destination).some(folder => folder.id === source.id)) return false;
  if (mode === 'copy') return true;
  return canDeleteWatchItem(data, 'folder', item.id) && (item.parentId ?? null) !== destination &&
    !data.folders.some(folder => (folder.parentId ?? null) === destination && normalizeSearch(folder.name) === normalizeSearch(item.name));
}

export function transferWatchItem(data: MarketData, source: WatchSource, destination: string | null, mode: WatchTransfer): MarketData {
  if (!canTransferWatchItem(data, source, destination, mode)) return data;
  if (mode === 'copy') return duplicateWatchItem(data, source.kind, source.id, destination);
  const folders = openWatchFolderPath(data.folders, destination);
  return source.kind === 'folder'
    ? { ...data, folders: folders.map(folder => folder.id === source.id ? { ...folder, parentId: destination ?? undefined } : folder) }
    : { ...data, folders, lists: data.lists.map(list => list.id === source.id ? { ...list, folderId: destination, pinned: undefined, pinOrder: undefined } : list) };
}

export function duplicateWatchItem(data: MarketData, kind: 'folder' | 'list', id: string, destination?: string | null): MarketData {
  if (kind === 'list') {
    const source = data.lists.find(list => list.id === id);
    if (!source) return data;
    const folderId = destination === undefined ? source.folderId : destination;
    const siblings = data.lists.filter(list => list.folderId === folderId);
    const name = siblings.some(list => normalizeSearch(list.name) === normalizeSearch(source.name))
      ? duplicateWatchName(source.name, siblings) : source.name;
    const symbols = source.flag ? watchSymbolsFor(data, { kind, id }) : source.symbols;
    const copy = { ...source, id: crypto.randomUUID(), folderId, name, symbols, flag: undefined, history: undefined,
      pinned: undefined, pinOrder: undefined };
    return { ...data, folders: openWatchFolderPath(data.folders, folderId),
      lists: data.lists.flatMap(list => list === source ? [list, copy] : [list]), listId: copy.id, screener: undefined };
  }

  const source = data.folders.find(folder => folder.id === id);
  if (!source) return data;
  const parentId = destination === undefined ? source.parentId : destination ?? undefined;
  const siblings = data.folders.filter(folder => folder.parentId === parentId);
  const name = siblings.some(folder => normalizeSearch(folder.name) === normalizeSearch(source.name))
    ? duplicateWatchName(source.name, siblings) : source.name;
  const copiedFolders = data.folders.filter(folder => watchFolderPath(data.folders, folder.id).some(parent => parent.id === id));
  const folderIds = new Map(copiedFolders.map(folder => [folder.id, crypto.randomUUID()]));
  const copiedLists = data.lists.filter(list => list.folderId !== null && folderIds.has(list.folderId));
  const listIds = new Map(copiedLists.map(list => [list.id, crypto.randomUUID()]));
  const remapScreen = (screen?: WatchScreen) => {
    if (!screen?.source) return screen;
    const ids = screen.source.kind === 'folder' ? folderIds : listIds;
    return { ...screen, source: { ...screen.source, id: ids.get(screen.source.id) ?? screen.source.id } };
  };
  const folders = copiedFolders.map(folder => ({ ...folder, id: folderIds.get(folder.id)!, screen: remapScreen(folder.screen), pinned: undefined, pinOrder: undefined,
    ...(folder.id === id ? { parentId, name, closed: false } : { parentId: folderIds.get(folder.parentId!) }),
  }));
  const lists = copiedLists.map(list => ({ ...list, id: listIds.get(list.id)!, folderId: folderIds.get(list.folderId!)!,
    screen: remapScreen(list.screen), symbols: list.flag ? watchSymbolsFor(data, { kind: 'list', id: list.id }) : list.symbols,
    flag: undefined, history: undefined, pinned: undefined, pinOrder: undefined,
  }));
  const existing = openWatchFolderPath(data.folders, parentId);
  const insertAt = destination === undefined ? existing.findIndex(folder => folder.id === id) + 1 : existing.length;
  return { ...data, folders: [...existing.slice(0, insertAt), ...folders, ...existing.slice(insertAt)], lists: [...data.lists, ...lists] };
}

export const baseWatchMetrics = ['PRICE', 'MA200', 'ADR', 'ATR', 'EPS', 'RS', 'MARKET_CAP', 'PCT_D', 'PCT_WTD', 'DIVIDEND_YIELD'] as const;
export function validWatchMetricName(name: string) {
  return /^[A-Z_][A-Z_0-9]{0,31}$/.test(name) && name !== 'TRUE' && name !== 'FALSE' &&
    !baseWatchMetrics.some(metric => metric === name);
}
function validFormula(formula: unknown) {
  return typeof formula === 'string' && formula.length <= MAX_WATCH_FORMULA_LENGTH && Boolean(compileWatchFormula(formula));
}
function validWatchScreen(screen?: WatchScreen) {
  return screen === undefined || Boolean(screen &&
    (screen.rules === undefined ? typeof screen.condition === 'string' && (screen.condition === '' || validFormula(screen.condition)) :
      screen.condition === undefined && Array.isArray(screen.rules) && screen.rules.every(validScanRule)) &&
    (screen.source === undefined || screen.source && (screen.source.kind === 'list' || screen.source.kind === 'folder') &&
      typeof screen.source.id === 'string' && screen.source.id.length > 0));
}

function watchFormulaLookup(data: MarketData, symbol: string) {
  const live = data.watchMetrics?.[symbol];
  const cache = new Map<string, number | boolean | undefined>();
  const active = new Set<string>();
  function lookup(name: string): number | boolean | undefined {
    if (cache.has(name)) return cache.get(name);
    if (active.has(name)) return undefined;
    const builtIn = Object.hasOwn(live ?? {}, name) ? live?.[name] : undefined;
    if (typeof builtIn === 'number') return builtIn;
    const custom = Object.hasOwn(data.customWatchMetrics ?? {}, name) ? data.customWatchMetrics?.[name] : undefined;
    if (!custom) {
      const metricId = watchMetricId(name);
      const resolved = metricId && panelFieldValue(metricId.replace('-', '_'), symbol,
        data.resolvedMetrics?.[symbol], data.fundamentals?.[symbol]);
      return typeof resolved === 'number' || typeof resolved === 'boolean' ? resolved : watchPriceField(data, symbol, name);
    }
    if (active.size >= MAX_WATCH_DEPTH) return undefined;
    active.add(name);
    const value = compileWatchFormula(custom)?.(lookup);
    active.delete(name);
    cache.set(name, value);
    return value;
  }
  return lookup;
}

export function watchFormulaValue(data: MarketData, symbol: string, formula: string) {
  return compileWatchFormula(formula)?.(watchFormulaLookup(data, symbol));
}

export function hasWatchScreenRules(screen?: WatchScreen) {
  return Boolean(screen?.condition || screen?.rules?.length);
}

export function watchColumnValue(data: MarketData, column: WatchColumn, symbol: string) {
  if (column.metricKey && !column.formula) {
    const value = panelFieldValue(column.metricKey, symbol, data.resolvedMetrics?.[symbol], data.fundamentals?.[symbol]);
    return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;
  }
  if (!column.formula) return watchValue(column.id, symbol, data);
  const key = column.formula.trim().toUpperCase();
  const metricId = Object.hasOwn(data.customWatchMetrics ?? {}, key) ? undefined : metricIdFromFormula(key);
  const resolved = metricId ? data.resolvedMetrics?.[symbol]?.[metricId] : undefined;
  if (typeof resolved === 'string') return resolved;
  if (typeof resolved === 'boolean') return resolved ? 'Yes' : 'No';
  const value = watchFormulaValue(data, symbol, column.formula);
  if (typeof value === 'boolean' && !column.showBoolean) return value ? 'Yes' : 'No';
  return typeof value === 'number' ? value : undefined;
}

function watchSourceItem(data: MarketData, source: WatchSource) {
  return (source.kind === 'folder' ? data.folders : data.lists).find(item => item.id === source.id);
}

export function watchSourceKey(source: WatchSource) {
  return `${source.kind}:${source.id}`;
}

export function canUseWatchSource(data: MarketData, target: WatchSource, source: WatchSource) {
  const visited = new Set([watchSourceKey(target)]);
  let current: WatchSource | undefined = source;
  while (current) {
    const key = watchSourceKey(current);
    const item = watchSourceItem(data, current);
    if (!item || visited.has(key)) return false;
    visited.add(key);
    current = item.screen?.source;
  }
  return true;
}

export function watchSymbolsFor(data: MarketData, target: WatchSource, withoutConditions = false): string[] {
  return watchSelection(data, target, withoutConditions).symbols;
}

export function watchSelection(data: MarketData, target: WatchSource | Screener, withoutConditions = false) {
  const visited = new Set<string>();
  const conditions: Array<ReturnType<typeof compileWatchFormula>> = [];
  const rules: Array<ReturnType<typeof compileScanRule>> = [];
  const direction = !withoutConditions && 'direction' in target ? target.direction : 'all';
  let source = target;
  for (;;) {
    const key = watchSourceKey(source);
    const item = watchSourceItem(data, source);
    if (!item || visited.has(key)) return { symbols: [] as string[], unresolved: 0, excluded: 0, invalid: true };
    visited.add(key);
    if (!withoutConditions) {
      if (item.screen?.condition) conditions.push(compileWatchFormula(item.screen.condition));
      if (item.screen?.rules) rules.push(...item.screen.rules.map(compileScanRule));
    }
    if (item.screen?.source) {
      source = item.screen.source;
      continue;
    }
    const own = 'symbols' in item ? item.symbols : data.lists.filter(list =>
      watchFolderPath(data.folders, list.folderId).some(folder => folder.id === item.id)).flatMap(list => list.symbols);
    const symbols = [...new Set(own)];
    if (!conditions.length && !rules.length && direction === 'all') return { symbols, unresolved: 0, excluded: 0 };
    let unresolved = 0;
    const matches = symbols.filter(symbol => {
      let missing = false;
      if (direction !== 'all') {
        const daily = data.watchMetrics?.[symbol]?.PCT_D;
        if (daily === undefined) missing = true;
        else if (!(direction === 'up' ? daily > 0 : daily < 0)) return false;
      }
      const lookup = watchFormulaLookup(data, symbol);
      for (const condition of conditions) {
        const result = condition?.(lookup);
        if (result === false) return false;
        if (result !== true) missing = true;
      }
      const values = scanValues(data, symbol, lookup);
      for (const rule of rules) {
        const result = rule(values);
        if (result === false) return false;
        if (result === undefined) missing = true;
      }
      if (missing) unresolved++;
      return !missing;
    });
    return { symbols: matches, unresolved, excluded: symbols.length - matches.length - unresolved };
  }
}
