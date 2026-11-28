export type Stock = {
  symbol: string;
  theme: string;
  daily: number;
  weekly: number;
  rating: number;
};

export const DEMO_STOCKS: Stock[] = [
  { symbol: 'ORBX', theme: 'Aeroespacial', daily: 3.42, weekly: 5.18, rating: 78 },
  { symbol: 'NRTX', theme: 'Semicondutores', daily: 2.16, weekly: 4.09, rating: 92 },
  { symbol: 'LUMA', theme: 'Energia limpa', daily: 1.78, weekly: -0.82, rating: 61 },
  { symbol: 'VYRA', theme: 'Infraestrutura', daily: -0.64, weekly: 2.73, rating: 49 },
  { symbol: 'QORA', theme: 'Software', daily: -1.12, weekly: -2.19, rating: 35 },
  { symbol: 'VELX', theme: 'Robótica', daily: 0.85, weekly: 1.56, rating: 67 },
];

export const WATCH_COLUMNS = {
  Ticker: 66, Theme: 126, 'Barras 1D': 72, 'Barras 1W': 72, '%D': 68, '%WTD': 68,
  'RS Stocks 1D': 92, 'RS Composite 1D': 110, 'RS EPS 1D': 80, 'ADR vs LOD': 85, ATR21E: 68, ATR50S: 68,
  EPS: 68, 'Dividend Yield': 96, 'Market Cap': 88,
} as const;

export type WatchColumnId = keyof typeof WATCH_COLUMNS;
export type WatchColumn = { id: WatchColumnId; width?: number };
export const WATCH_COLUMN_IDS = Object.keys(WATCH_COLUMNS) as WatchColumnId[];
export const DEFAULT_WATCH_COLUMNS: WatchColumn[] = WATCH_COLUMN_IDS.slice(0, 12).map(id => ({ id }));
export const MIN_WATCH_COLUMN_WIDTH = 44;
export const MAX_WATCH_COLUMN_WIDTH = 480;
export const validTicker = (symbol: string) => /^[A-Z0-9.-]{1,12}$/.test(symbol);

export type Screener = { kind: 'folder' | 'list'; id: string; direction: 'all' | 'up' | 'down' };
export type WatchFolder = { id: string; name: string; closed?: boolean };
export type WatchList = { id: string; name: string; folderId: string | null; symbols: string[]; favorite?: boolean; columns?: WatchColumn[] };
export type MarketData = {
  folders: WatchFolder[];
  lists: WatchList[];
  notes: Record<string, string>;
  listId?: string;
  symbol?: string;
  screener?: Screener;
};

export const DEMO_MARKET: MarketData = {
  folders: [{ id: 'universe', name: 'Universe' }],
  lists: [
    { id: 'favorites', name: 'Favorites', folderId: 'universe', symbols: ['ORBX', 'NRTX'], favorite: true },
  ],
  notes: {},
};

export function updateLegacyMarket(data: MarketData): MarketData {
  const legacy = data.lists.find(list => list.id === 'screen');
  const favorites = data.lists.find(list => list.id === 'favorites');
  const defaultFolder = data.folders.some(folder => folder.id === 'universe' && folder.name === 'Universe');
  const untouchedFavorites = favorites?.name === 'Fav' && favorites.folderId === 'universe' &&
    favorites.favorite === true && favorites.symbols.join(',') === 'ORBX,NRTX';
  // Convert only the untouched starter set. A customized list may be intentional.
  if (!defaultFolder || data.lists.length !== 2 || !untouchedFavorites || legacy?.name !== 'SCREENER' ||
      legacy.folderId !== 'universe' || legacy.favorite || legacy.symbols.join(',') !== DEMO_STOCKS.map(stock => stock.symbol).join(',')) return data;
  return { ...data, lists: [{ ...favorites, name: 'Favorites' }] };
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

function validColumns(columns: WatchColumn[]) {
  return Array.isArray(columns) && columns.length > 0 && columns.every(column =>
    column && WATCH_COLUMN_IDS.includes(column.id) && (column.width === undefined ||
      Number.isInteger(column.width) && column.width >= MIN_WATCH_COLUMN_WIDTH && column.width <= MAX_WATCH_COLUMN_WIDTH)) &&
    new Set(columns.map(column => column.id)).size === columns.length;
}

export function validMarketData(value: unknown): value is MarketData {
  if (!value || typeof value !== 'object') return false;
  const { folders, lists, notes, listId, symbol, screener } = value as MarketData;
  const validItem = (item: WatchFolder | WatchList) => item && typeof item.id === 'string' && item.id.length > 0 &&
    typeof item.name === 'string' && item.name.trim().length > 0 && item.name.length <= 80;
  if (!Array.isArray(folders) || !folders.every(folder =>
    validItem(folder) && (folder.closed === undefined || typeof folder.closed === 'boolean'))) return false;
  const folderIds = new Set(folders.map(folder => folder.id));
  return folderIds.size === folders.length && Array.isArray(lists) && lists.every(list =>
    validItem(list) && (list.folderId === null || folderIds.has(list.folderId)) &&
    (list.favorite === undefined || typeof list.favorite === 'boolean') &&
    (list.columns === undefined || validColumns(list.columns)) &&
    Array.isArray(list.symbols) && list.symbols.every(symbol => typeof symbol === 'string' && validTicker(symbol)) &&
    new Set(list.symbols).size === list.symbols.length) &&
    new Set(lists.map(list => list.id)).size === lists.length &&
    (listId === undefined || typeof listId === 'string') &&
    (symbol === undefined || typeof symbol === 'string' && validTicker(symbol)) &&
    (screener === undefined || !!screener && typeof screener.id === 'string' &&
      (screener.kind === 'folder' || screener.kind === 'list') && ['all', 'up', 'down'].includes(screener.direction)) &&
    !!notes && typeof notes === 'object' && !Array.isArray(notes) &&
    Object.entries(notes).every(([symbol, note]) => validTicker(symbol) && typeof note === 'string' && note.length <= 5000);
}

export function marketStock(symbol: string) {
  return DEMO_STOCKS.find(stock => stock.symbol === symbol);
}
