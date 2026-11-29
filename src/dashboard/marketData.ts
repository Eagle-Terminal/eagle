import { NOTE_TOOL_IDS, validNoteBook } from './marketNotes.ts';
import type { NoteBook, NoteToolId } from './marketNotes.ts';
import { compileWatchFormula } from './watchFormula.ts';

type SampleStock = {
  symbol: string;
  theme: string;
  daily: number;
  weekly: number;
  rating: number;
  price: number;
  movingAverage200: number;
  adr: number;
};

export const DEMO_STOCKS: SampleStock[] = [
  { symbol: 'ORBX', theme: 'Aerospace', daily: 3.42, weekly: 5.18, rating: 78, price: 108, movingAverage200: 93, adr: 5.8 },
  { symbol: 'NRTX', theme: 'Semiconductors', daily: 2.16, weekly: 4.09, rating: 92, price: 72, movingAverage200: 78, adr: 4.1 },
  { symbol: 'LUMA', theme: 'Clean energy', daily: 1.78, weekly: -0.82, rating: 61, price: 41, movingAverage200: 34, adr: 6.2 },
  { symbol: 'VYRA', theme: 'Infrastructure', daily: -0.64, weekly: 2.73, rating: 49, price: 85, movingAverage200: 81, adr: 2.4 },
  { symbol: 'QORA', theme: 'Software', daily: -1.12, weekly: -2.19, rating: 35, price: 35, movingAverage200: 39, adr: 4.9 },
  { symbol: 'VELX', theme: 'Robotics', daily: 0.85, weekly: 1.56, rating: 67, price: 62, movingAverage200: 57, adr: 5.2 },
];

export const WATCH_COLUMNS = {
  Ticker: 66, Theme: 126, 'Barras 1D': 72, 'Barras 1W': 72, '%D': 68, '%WTD': 68,
  'RS Stocks 1D': 92, 'RS Composite 1D': 110, 'RS EPS 1D': 80, 'ADR vs LOD': 85, ATR21E: 68, ATR50S: 68,
  EPS: 68, 'Dividend Yield': 96, 'Market Cap': 88,
} as const;

export type WatchColumnId = keyof typeof WATCH_COLUMNS;
export type WatchColumn = { id: WatchColumnId; width?: number; label?: string; coloredText?: boolean; coloredBackground?: boolean; showBoolean?: boolean; booleanValues?: Record<string, boolean>; formula?: string; booleanFormula?: string; formulaMode?: 'calculation' | 'code' };
export type WatchSort = { id: WatchColumnId; direction: 'ascending' | 'descending' | 'alphabetical' };
export const isNumericWatchColumn = (id: WatchColumnId) => id !== 'Ticker' && id !== 'Theme';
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
const UNIVERSE_ID = 'universe';
const UNIVERSE_DEFAULTS: WatchList[] = [
  { id: 'universe-sp500', name: 'S&P500', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-nasdaq', name: 'Nasdaq', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-dow-jones', name: 'Dow Jones', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-sectors', name: 'Sectors', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-indices', name: 'Indices', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-after-hours', name: 'After hours', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-dividends', name: 'Dividendos', folderId: UNIVERSE_ID, symbols: [] },
  { id: 'universe-fundamentals', name: 'Fundamentos', folderId: UNIVERSE_ID, symbols: [] },
];
function matchesUniverseDefault(list: WatchList, preset: WatchList) {
  return preset.id === list.id || (list.folderId === UNIVERSE_ID && list.name.trim().toLowerCase() === preset.name.toLowerCase());
}

export function isFixedWatchlist(list: WatchList) {
  return UNIVERSE_DEFAULTS.some(preset => matchesUniverseDefault(list, preset));
}

export function canDeleteWatchItem(data: MarketData, kind: 'folder' | 'list', id: string) {
  return kind === 'folder' ? id !== UNIVERSE_ID : !data.lists.some(list => list.id === id && isFixedWatchlist(list));
}

const MY_WATCHLISTS: WatchFolder = { id: 'my-watchlists', name: 'My watchlists' };
export const WATCH_COLUMN_IDS = Object.keys(WATCH_COLUMNS) as WatchColumnId[];
export const DEFAULT_WATCH_COLUMNS: WatchColumn[] = WATCH_COLUMN_IDS.slice(0, 12).map(id => ({ id }));
export const MIN_WATCH_COLUMN_WIDTH = 44;
export const MAX_WATCH_COLUMN_WIDTH = 480;
export const validTicker = (symbol: string) => /^[A-Z0-9.-]{1,12}$/.test(symbol);

export type WatchSource = { kind: 'folder' | 'list'; id: string };
export type WatchScreen = { source?: WatchSource; condition: string };
export type Screener = { kind: 'folder' | 'list'; id: string; direction: 'all' | 'up' | 'down' };
export type WatchFolder = { id: string; name: string; closed?: boolean; screen?: WatchScreen };
export type WatchList = { id: string; name: string; folderId: string | null; symbols: string[]; favorite?: boolean; pinned?: boolean; columns?: WatchColumn[]; sort?: WatchSort; flag?: WatchFlag; screen?: WatchScreen; history?: Record<string, string[]> };
export type MarketData = {
  folders: WatchFolder[];
  lists: WatchList[];
  notes: Record<string, string>;
  noteBook?: NoteBook;
  favoriteNoteTools?: NoteToolId[];
  hiddenFundamentals?: string[];
  metricsAnnual?: boolean;
  closedMetricGroups?: string[];
  listId?: string;
  symbol?: string;
  screener?: Screener;
  flags?: Record<string, WatchFlag>;
  pinnedWatchSymbols?: string[];
  customWatchMetrics?: Record<string, string>;
  watchMetrics?: Record<string, Record<string, number>>;
  hasWatchlistPages?: true;
  hasUniverseDefaults?: true;
  treeCollapsed?: boolean;
  treeOnRight?: boolean;
  searchAllAssets?: boolean;
  watchDate?: string;
};

export type UpdateMarket = (update: (current: MarketData) => MarketData) => Promise<boolean>;

export const DEMO_MARKET: MarketData = {
  folders: [{ id: UNIVERSE_ID, name: 'Universe' }, MY_WATCHLISTS],
  hasWatchlistPages: true,
  hasUniverseDefaults: true,
  lists: [
    { id: 'favorites', name: 'Favorites', folderId: UNIVERSE_ID, symbols: ['ORBX', 'NRTX'], favorite: true },
    ...UNIVERSE_DEFAULTS,
  ],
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
    favorites.favorite === true && favorites.symbols.join(',') === 'ORBX,NRTX';
  // Convert only the untouched starter set. A customized list may be intentional.
  if (defaultFolder && data.lists.length === 2 && untouchedFavorites && legacy?.name === 'SCREENER' &&
      legacy.folderId === UNIVERSE_ID && !legacy.favorite && legacy.symbols.join(',') === DEMO_STOCKS.map(stock => stock.symbol).join(',')) {
    data = { ...data, lists: [{ ...favorites, name: 'Favorites' }] };
  }

  const folders = data.folders.some(folder => folder.id === UNIVERSE_ID)
    ? data.folders : [{ id: UNIVERSE_ID, name: 'Universe' }, ...data.folders];
  const lists = data.lists.map(list => UNIVERSE_DEFAULTS.some(item => item.id === list.id) && list.folderId !== UNIVERSE_ID
    ? { ...list, folderId: UNIVERSE_ID } : list);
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
    column && WATCH_COLUMN_IDS.includes(column.id) &&
    (column.label === undefined || typeof column.label === 'string' && !!column.label.trim() && column.label.length <= 80) &&
    (column.showBoolean === undefined || typeof column.showBoolean === 'boolean') &&
    (column.booleanValues === undefined || !!column.booleanValues && typeof column.booleanValues === 'object' &&
      !Array.isArray(column.booleanValues) && Object.entries(column.booleanValues).every(([symbol, value]) =>
        validTicker(symbol) && typeof value === 'boolean')) &&
    (column.formulaMode === undefined || column.formulaMode === 'calculation' || column.formulaMode === 'code') &&
    (column.formula === undefined || validFormula(column.formula)) &&
    (column.booleanFormula === undefined || validFormula(column.booleanFormula)) &&
    (column.coloredText === undefined || typeof column.coloredText === 'boolean') &&
    (column.coloredBackground === undefined || typeof column.coloredBackground === 'boolean') && (column.width === undefined ||
      Number.isInteger(column.width) && column.width >= MIN_WATCH_COLUMN_WIDTH && column.width <= MAX_WATCH_COLUMN_WIDTH)) &&
    new Set(columns.map(column => column.id)).size === columns.length;
}

export function validMarketData(value: unknown): value is MarketData {
  if (!value || typeof value !== 'object') return false;
  const { folders, lists, customWatchMetrics, watchMetrics, notes, noteBook, favoriteNoteTools, hiddenFundamentals, metricsAnnual, closedMetricGroups, listId, symbol, screener, flags, pinnedWatchSymbols, hasWatchlistPages, hasUniverseDefaults, treeCollapsed, treeOnRight, searchAllAssets, watchDate } = value as MarketData;
  const validItem = (item: WatchFolder | WatchList) => item && typeof item.id === 'string' && item.id.length > 0 &&
    typeof item.name === 'string' && item.name.trim().length > 0 && item.name.length <= 80;
  if (!Array.isArray(folders) || !folders.every(folder =>
    validItem(folder) && validWatchScreen(folder.screen) && (folder.closed === undefined || typeof folder.closed === 'boolean'))) return false;
  const folderIds = new Set(folders.map(folder => folder.id));
  return folderIds.size === folders.length && Array.isArray(lists) && lists.every(list =>
    validItem(list) && (list.folderId === null || folderIds.has(list.folderId)) &&
    validWatchScreen(list.screen) && (list.favorite === undefined || typeof list.favorite === 'boolean') &&
    (list.pinned === undefined || typeof list.pinned === 'boolean') &&
    (list.columns === undefined || validColumns(list.columns)) &&
    (list.flag === undefined || WATCH_FLAG_IDS.includes(list.flag) && list.folderId === UNIVERSE_ID) &&
    (list.sort === undefined || list.sort && (list.columns ?? DEFAULT_WATCH_COLUMNS).some(column => column.id === list.sort?.id) &&
      (list.sort.direction === 'ascending' || list.sort.direction === 'descending' ||
        list.sort.direction === 'alphabetical' && !isNumericWatchColumn(list.sort.id))) &&
    validSymbols(list.symbols) && (list.history === undefined || !!list.history && typeof list.history === 'object' &&
      !Array.isArray(list.history) && Object.entries(list.history).every(([date, symbols]) => validWatchDate(date) && validSymbols(symbols)))) &&
    new Set(lists.map(list => list.id)).size === lists.length &&
    (listId === undefined || typeof listId === 'string') &&
    (symbol === undefined || typeof symbol === 'string' && validTicker(symbol)) &&
    (screener === undefined || !!screener && typeof screener.id === 'string' &&
      (screener.kind === 'folder' || screener.kind === 'list') && ['all', 'up', 'down'].includes(screener.direction)) &&
    (flags === undefined || !!flags && typeof flags === 'object' && !Array.isArray(flags) &&
      Object.entries(flags).every(([ticker, flag]) => validTicker(ticker) && WATCH_FLAG_IDS.includes(flag))) &&
    (watchMetrics === undefined || watchMetrics && typeof watchMetrics === 'object' && !Array.isArray(watchMetrics) &&
      Object.entries(watchMetrics).every(([ticker, values]) => validTicker(ticker) && values && typeof values === 'object' &&
        !Array.isArray(values) && Object.entries(values).every(([name, value]) => /^[A-Z_][A-Z_0-9]{0,31}$/.test(name) && Number.isFinite(value)))) &&
    (customWatchMetrics === undefined || customWatchMetrics && typeof customWatchMetrics === 'object' && !Array.isArray(customWatchMetrics) &&
      Object.keys(customWatchMetrics).length <= 50 && Object.entries(customWatchMetrics).every(([name, formula]) => validWatchMetricName(name) && validFormula(formula))) &&
    (pinnedWatchSymbols === undefined || validSymbols(pinnedWatchSymbols)) &&
    (hasWatchlistPages === undefined || hasWatchlistPages === true) &&
    (hasUniverseDefaults === undefined || hasUniverseDefaults === true) &&
    (watchDate === undefined || validWatchDate(watchDate)) &&
    (treeCollapsed === undefined || typeof treeCollapsed === 'boolean') &&
    (treeOnRight === undefined || typeof treeOnRight === 'boolean') &&
    (searchAllAssets === undefined || typeof searchAllAssets === 'boolean') &&
    (noteBook === undefined || validNoteBook(noteBook, validWatchDate, flag => WATCH_FLAG_IDS.includes(flag))) &&
    (favoriteNoteTools === undefined || Array.isArray(favoriteNoteTools) && favoriteNoteTools.length <= NOTE_TOOL_IDS.length &&
      favoriteNoteTools.every(id => NOTE_TOOL_IDS.includes(id)) && new Set(favoriteNoteTools).size === favoriteNoteTools.length) &&
    (closedMetricGroups === undefined || Array.isArray(closedMetricGroups) && closedMetricGroups.length <= 5 && closedMetricGroups.every(group => typeof group === 'string')) &&
    (metricsAnnual === undefined || typeof metricsAnnual === 'boolean') &&
    (hiddenFundamentals === undefined || Array.isArray(hiddenFundamentals) && hiddenFundamentals.length <= 30 &&
      hiddenFundamentals.every(label => typeof label === 'string' && label.length <= 80)) &&
    !!notes && typeof notes === 'object' && !Array.isArray(notes) &&
    Object.entries(notes).every(([symbol, note]) => validTicker(symbol) && typeof note === 'string' && note.length <= 5000);
}

export function marketStock(symbol: string) {
  return DEMO_STOCKS.find(stock => stock.symbol === symbol);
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

export function watchValue(id: WatchColumnId, symbol: string): string | number | undefined {
  if (id === 'Ticker') return symbol;
  const stock = marketStock(symbol);
  if (!stock) return undefined;
  const values = {
    Theme: stock.theme, 'Barras 1D': 1, 'Barras 1W': 2, '%D': stock.daily, '%WTD': stock.weekly,
    'RS Stocks 1D': stock.rating, 'RS Composite 1D': stock.rating - 8, 'RS EPS 1D': stock.rating + 6,
    'ADR vs LOD': 0.94, ATR21E: 1.12, ATR50S: 1.06, EPS: 2.7, 'Dividend Yield': 1.5, 'Market Cap': 12.4,
  };
  return values[id];
}

export function sortWatchSymbols(symbols: string[], sort?: WatchSort, valueOf = watchValue) {
  if (!sort) return symbols;
  return [...symbols].sort((a, b) => {
    const left = valueOf(sort.id, a), right = valueOf(sort.id, b);
    if (left === undefined) return right === undefined ? 0 : 1;
    if (right === undefined) return -1;
    const order = typeof left === 'number' && typeof right === 'number' ? left - right :
      String(left).localeCompare(String(right), undefined, { numeric: sort.direction !== 'alphabetical' });
    return sort.direction === 'descending' ? -order : order;
  });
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
    isFolder && list.folderId === id ? { ...list, folderId: null, pinned: undefined } : list);
  const activeScreener = data.screener;
  const closesScreener = activeScreener && (activeScreener.kind === 'folder'
    ? isFolder && activeScreener.id === id : removedIds.has(activeScreener.id));
  return {
    ...data,
    folders: isFolder ? data.folders.filter(folder => folder.id !== id) : data.folders,
    lists,
    listId: data.listId && removedIds.has(data.listId) ? undefined : data.listId,
    screener: closesScreener ? undefined : activeScreener,
    flags: data.flags && removedFlags.size
      ? Object.fromEntries(Object.entries(data.flags).filter(([, flag]) => !removedFlags.has(flag))) : data.flags,
  };
}

function duplicateWatchName(name: string, siblings: (WatchFolder | WatchList)[]) {
  const names = new Set(siblings.map(item => item.name.toLocaleLowerCase()));
  for (let index = 1; ; index++) {
    const suffix = index === 1 ? ' (copy)' : ` (copy ${index})`;
    const candidate = name.slice(0, 80 - suffix.length).trimEnd() + suffix;
    if (!names.has(candidate.toLocaleLowerCase())) return candidate;
  }
}

export function duplicateWatchItem(data: MarketData, kind: 'folder' | 'list', id: string): MarketData {
  const copyList = (list: WatchList, folderId: string | null, name: string): WatchList => ({
    ...list, id: crypto.randomUUID(), folderId, name, flag: undefined, history: undefined,
  });

  if (kind === 'list') {
    const source = data.lists.find(list => list.id === id);
    if (!source) return data;
    const siblings = data.lists.filter(list => list.folderId === source.folderId);
    const copy = copyList(source, source.folderId, duplicateWatchName(source.name, siblings));
    return {
      ...data,
      lists: data.lists.flatMap(list => list === source ? [list, copy] : [list]),
      listId: copy.id,
      screener: undefined,
    };
  }

  const source = data.folders.find(folder => folder.id === id);
  if (!source) return data;
  const folder = { ...source, id: crypto.randomUUID(), name: duplicateWatchName(source.name, data.folders), closed: false };
  const lists = data.lists.filter(list => list.folderId === id).map(list => copyList(list, folder.id, list.name));
  return { ...data, folders: data.folders.flatMap(item => item === source ? [item, folder] : [item]), lists: [...data.lists, ...lists] };
}

const baseWatchMetrics = ['PRICE', 'MA200', 'ADR', 'ATR', 'EPS', 'RS', 'MARKET_CAP', 'PCT_D', 'PCT_WTD', 'DIVIDEND_YIELD'] as const;
export const WATCH_FORMULA_FIELDS = baseWatchMetrics.join(', ');
export function validWatchMetricName(name: string) {
  return /^[A-Z_][A-Z_0-9]{0,31}$/.test(name) && name !== 'TRUE' && name !== 'FALSE' &&
    !baseWatchMetrics.some(metric => metric === name);
}
function validFormula(formula: unknown) {
  return typeof formula === 'string' && formula.length <= 240 && Boolean(compileWatchFormula(formula));
}
function validWatchScreen(screen?: WatchScreen) {
  return screen === undefined || Boolean(screen && typeof screen.condition === 'string' &&
    (screen.condition === '' || validFormula(screen.condition)) &&
    (screen.source === undefined || screen.source && (screen.source.kind === 'list' || screen.source.kind === 'folder') &&
      typeof screen.source.id === 'string' && screen.source.id.length > 0));
}

export function watchFormulaValue(data: MarketData, symbol: string, formula: string) {
  const stock = marketStock(symbol);
  const demoValues: Record<string, number> = stock ? {
    PRICE: stock.price, MA200: stock.movingAverage200,
    ADR: stock.adr, ATR: 1.12, EPS: 2.7, RS: stock.rating,
    MARKET_CAP: 12.4, PCT_D: stock.daily, PCT_WTD: stock.weekly, DIVIDEND_YIELD: 1.5,
  } : {};
  const live = data.watchMetrics?.[symbol];
  const cache = new Map<string, number | boolean | undefined>();
  const active = new Set<string>();
  function lookup(name: string): number | boolean | undefined {
    if (cache.has(name)) return cache.get(name);
    if (active.has(name) || active.size >= 20) return undefined;
    const builtIn = Object.hasOwn(live ?? {}, name) ? live?.[name] : live ? undefined : demoValues[name];
    if (typeof builtIn === 'number') return builtIn;
    const custom = Object.hasOwn(data.customWatchMetrics ?? {}, name) ? data.customWatchMetrics?.[name] : undefined;
    if (!custom) return undefined;
    active.add(name);
    const value = compileWatchFormula(custom)?.(lookup);
    active.delete(name);
    cache.set(name, value);
    return value;
  }
  return compileWatchFormula(formula)?.(lookup);
}

export function watchColumnValue(data: MarketData, column: WatchColumn, symbol: string) {
  if (!column.formula) return watchValue(column.id, symbol);
  const value = watchFormulaValue(data, symbol, column.formula);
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

export function watchSymbolsFor(data: MarketData, target: WatchSource): string[] {
  const visited = new Set<string>();
  const conditions: string[] = [];
  let source = target;
  for (;;) {
    const key = watchSourceKey(source);
    const item = watchSourceItem(data, source);
    if (!item || visited.has(key)) return [];
    visited.add(key);
    if (item.screen?.condition) conditions.push(item.screen.condition);
    if (item.screen?.source) {
      source = item.screen.source;
      continue;
    }
    const own = 'symbols' in item ? item.symbols : data.lists.filter(list => list.folderId === item.id).flatMap(list => list.symbols);
    return [...new Set(own)].filter(symbol => conditions.every(condition => watchFormulaValue(data, symbol, condition) === true));
  }
}
