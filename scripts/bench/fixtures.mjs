// Synthetic workspaces only: no personal data and no real quotes.
import { APP_CATALOG_KINDS } from './kinds.mjs';
import { serializeWorkspace } from '../../src/dashboard/workspaceCompatibility.ts';
import { DEFAULT_MARKET } from '../../src/dashboard/marketData.ts';
import { HISTORY_SEARCH } from '../../src/chart/historyUniverse.ts';
import { initialWorkspace, parseWorkspace } from '../../src/workspace.ts';

const known = HISTORY_SEARCH.map(item => item.ticker);
/** Real universe first; synthetic tickers past its end. */
export const tickers = count => Array.from({ length: count }, (_, i) => known[i] ?? 'ZZ' + i.toString(36).toUpperCase());
const formulas = ['PRICE', 'PCT_D', 'PCT_WTD', 'ADR', 'ATR', 'RSI14', 'EMA20', 'SMA50', 'PRICE / SMA50'];
export const watchColumns = [{ id: 'Ticker' }, ...formulas.map((name, i) => ({
  id: 'custom:Formula:00000000-0000-4000-8000-' + String(i).padStart(12, '0'), formula: name, label: name, width: 80 })), { id: 'Theme' }];

function market(count, columns = watchColumns) {
  const symbols = tickers(count);
  return { ...DEFAULT_MARKET, symbol: symbols[0],
    lists: DEFAULT_MARKET.lists.map(list => list.id === 'favorites' ? { ...list, symbols, columns } : list),
    companies: Object.fromEntries(symbols.slice(0, 500).map((symbol, i) => [symbol, { theme: 'Theme ' + i % 24, sector: 'Sector ' + i % 11 }])) };
}

/** Tiles `kinds` on the 36-column grid, `across` per row. */
function tile(id, kinds, across) {
  const rows = Math.ceil(kinds.length / across);
  const w = Math.floor(36 / across), h = Math.max(6, Math.floor(36 / rows));
  return kinds.map((kind, i) => ({ id: id + '-' + i, kind, x: i % across * w, y: Math.floor(i / across) * h, w, h }));
}

const busy = ['chart', 'watchlist', 'fundamentals', 'notes', 'heat-map', 'market-breadth', 'top-movers', 'performance-chart',
  'market-brief', 'bubble-chart', 'economic-calendar', 'earnings-calendar', 'theme-tracker', 'news', 'seasonality', 'alerts',
  'position-size-calculator', 'open-positions', 'industry-ranks', 'new-highs-lows', 'stage-analysis', 'cot-positioning', 'fear-greed', 'world-map', 'market-status'];
const dashboard = (id, kinds, across, count = 100) => ({ id, name: id, bookmarked: true, marketData: market(count), panels: tile(id, kinds, across) });

const scenarios = {
  p0: () => ({ id: 'p0', name: 'p0', bookmarked: true, panels: [] }),
  p1: () => dashboard('p1', ['watchlist'], 1),
  p4: () => dashboard('p4', busy.slice(0, 4), 2),
  p8: () => dashboard('p8', busy.slice(0, 8), 4),
  p16: () => dashboard('p16', busy.slice(0, 16), 4),
  p25: () => dashboard('p25', busy, 5),
  p50: () => dashboard('p50', APP_CATALOG_KINDS, 6),
  charts: () => dashboard('charts', ['chart', 'chart', 'chart', 'chart'], 2),
};
for (const count of [50, 100, 500, 1000, 2000, 5000]) {
  scenarios['wl' + count] = () => dashboard('wl' + count, ['watchlist', 'notes', 'position-size-calculator'], 2, count);
}

export function fixture(names, active = names[0]) {
  const state = initialWorkspace();
  const [folder] = state.folders;
  const next = { ...state, activeDashboardId: active, activeFolderId: folder.id,
    folders: state.folders.map(item => item === folder ? { ...item, dashboards: [...item.dashboards, ...names.map(name => scenarios[name]())] } : item) };
  const json = serializeWorkspace(next);
  if (parseWorkspace(json)?.activeDashboardId !== active) throw new Error('Invalid bench workspace: ' + names);
  return json;
}
