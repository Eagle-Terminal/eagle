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

export type WatchFolder = { id: string; name: string; closed?: boolean };
export type WatchList = { id: string; name: string; folderId: string | null; symbols: string[]; favorite?: boolean };
export type MarketData = {
  folders: WatchFolder[];
  lists: WatchList[];
  notes: Record<string, string>;
};

export const DEMO_MARKET: MarketData = {
  folders: [{ id: 'universe', name: 'Universe' }],
  lists: [
    { id: 'screen', name: 'SCREENER', folderId: 'universe', symbols: DEMO_STOCKS.map(stock => stock.symbol) },
    { id: 'favorites', name: 'Fav', folderId: 'universe', symbols: ['ORBX', 'NRTX'], favorite: true },
  ],
  notes: {},
};

export function validMarketData(value: unknown): value is MarketData {
  if (!value || typeof value !== 'object') return false;
  const { folders, lists, notes } = value as MarketData;
  const validItem = (item: WatchFolder | WatchList) => item && typeof item.id === 'string' && item.id.length > 0 &&
    typeof item.name === 'string' && item.name.trim().length > 0 && item.name.length <= 80;
  if (!Array.isArray(folders) || !folders.every(folder =>
    validItem(folder) && (folder.closed === undefined || typeof folder.closed === 'boolean'))) return false;
  const folderIds = new Set(folders.map(folder => folder.id));
  return folderIds.size === folders.length && Array.isArray(lists) && lists.every(list =>
    validItem(list) && (list.folderId === null || folderIds.has(list.folderId)) &&
    (list.favorite === undefined || typeof list.favorite === 'boolean') &&
    Array.isArray(list.symbols) && list.symbols.every(symbol => typeof symbol === 'string' && /^[A-Z0-9.-]{1,12}$/.test(symbol)) &&
    new Set(list.symbols).size === list.symbols.length) &&
    new Set(lists.map(list => list.id)).size === lists.length &&
    !!notes && typeof notes === 'object' && !Array.isArray(notes) &&
    Object.entries(notes).every(([symbol, note]) => /^[A-Z0-9.-]{1,12}$/.test(symbol) && typeof note === 'string' && note.length <= 5000);
}

export function marketStock(symbol: string) {
  return DEMO_STOCKS.find(stock => stock.symbol === symbol);
}
