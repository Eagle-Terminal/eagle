import { HISTORY_PILOT_SYMBOLS, INDEX_ETFS, SECTOR_ETFS } from '../chart/historyUniverse.ts';
import { UNIVERSE_WATCHLIST_ID } from './marketData.ts';
import type { MarketData, WatchColumn, WatchList } from './marketData.ts';

const field = (id: number, label: string, formula: string): WatchColumn =>
  ({ id: `custom:Formula:f451f120-d97c-4c8f-8335-4f3d9bd2cff${id}`, label, formula });
const prices: WatchColumn[] = [{ id: 'Ticker' }, field(1, 'Price', 'PRICE'), field(2, 'Change %', 'PCT_D')];
const stocks = HISTORY_PILOT_SYMBOLS.filter(ticker => ticker !== 'SPY' && ticker !== 'QQQ');
const presets = new Map<string, { name: string; symbols: readonly string[]; columns: WatchColumn[] }>([
  [UNIVERSE_WATCHLIST_ID, { name: 'Universe', symbols: HISTORY_PILOT_SYMBOLS, columns: [...prices, { id: 'Sector' }, { id: 'Industry' }] }],
  ['universe-sectors', { name: 'Sectors', symbols: SECTOR_ETFS, columns: [...prices, field(3, 'Week %', 'PCT_WTD')] }],
  ['universe-indices', { name: 'Indices', symbols: INDEX_ETFS, columns: [...prices, field(3, 'Week %', 'PCT_WTD')] }],
  ['universe-after-hours', { name: 'After hours', symbols: HISTORY_PILOT_SYMBOLS, columns: [...prices,
    field(4, 'Post', 'POST_PRICE'), field(5, 'Post %', '(POST_PRICE / POST_REFERENCE - 1) * 100')] }],
  ['universe-dividends', { name: 'Dividendos', symbols: stocks, columns: [...prices, field(6, 'Yield %', 'DIVIDEND_YIELD')] }],
  ['universe-fundamentals', { name: 'Fundamentos', symbols: stocks, columns: [...prices,
    field(7, 'EPS TTM', 'EPS'), field(8, 'Cap (B)', 'MARKET_CAP / 1000000000'), { id: 'Industry' }] }],
]);

export function isStarterList(list: WatchList) {
  const preset = presets.get(list.id);
  return !!preset && list.name === preset.name && list.columns?.length === preset.columns.length &&
    list.columns.every((column, i) => column.id === preset.columns[i].id) &&
    list.symbols.length === preset.symbols.length && list.symbols.every((ticker, i) => ticker === preset.symbols[i]);
}
export function isStarterUniverse(list: WatchList) {
  return list.id === UNIVERSE_WATCHLIST_ID && isStarterList(list);
}

// Limit initialization to the original blank presets. Preserve edits, including lists cleared after a prior session.
export function liveMarketDefaults(data: MarketData): MarketData {
  if (data.hasLiveMarketDefaults) return data;
  let changed = false;
  const lists = data.lists.map(list => {
    const preset = presets.get(list.id);
    if (!preset || list.name !== preset.name || list.folderId !== 'universe' || list.symbols.length ||
        Object.keys(list).some(key => !['id', 'name', 'folderId', 'symbols', 'history'].includes(key) && list[key as keyof WatchList] !== undefined) ||
        Object.values(list.history ?? {}).some(symbols => symbols.length)) return list;
    changed = true;
    return { ...list, columns: preset.columns.map(column => ({ ...column })), symbols: [...preset.symbols] };
  });
  return changed ? { ...data, hasLiveMarketDefaults: true, lists, symbol: data.symbol ?? (lists.some(isStarterUniverse) ? HISTORY_PILOT_SYMBOLS[0] : undefined) } : data;
}
