import type { Dashboard, Workspace } from '../workspace.ts';
import { DEFAULT_MARKET, isFixedWatchlist, watchlistState } from './marketData.ts';
import type { MarketData, WatchFolder, WatchList, WatchlistState } from './marketData.ts';
import { noteItemOrder, noteTicker, readNoteBook } from './marketNotes.ts';
import type { NoteBook } from './marketNotes.ts';

// Account resources have one owner. A panel keeps its selection, search, date,
// sidebar, comparison and link settings even when it shares the same list.
export const accountKeys = [
  'folders', 'lists', 'columnTemplates', 'themeWatchlists', 'flags', 'pinnedWatchSymbols',
  'hasWatchlistPages', 'hasUniverseDefaults', 'hasEmptyMarketDefaults',
  'customWatchMetrics', 'customWatchMetricOwners', 'notes', 'noteBook', 'favoriteNoteTools',
  'metricsProfiles', 'metricsClassTemplates', 'assetClasses', 'customIndexes',
] as const satisfies readonly (keyof MarketData)[];
export type AccountMarket = Pick<MarketData, typeof accountKeys[number]>;

export function accountMarket(data: MarketData): AccountMarket {
  const resources = Object.fromEntries(accountKeys.map(key => [key, data[key]])) as AccountMarket;
  resources.folders = data.folders.map(({ closed: _, ...folder }) => folder);
  return resources;
}

export function marketView<T extends WatchlistState>(data: T): T {
  const view = { ...data };
  const closed = data.folders.length ? data.folders.filter(folder => folder.closed).map(folder => folder.id)
    : data.closedWatchFolders;
  for (const key of accountKeys) delete (view as Partial<MarketData>)[key];
  return { ...view, folders: [], lists: [], closedWatchFolders: closed?.length ? closed : undefined,
    ...('notes' in data ? { notes: {} } : {}) };
}

export function accountView(data: MarketData, account: AccountMarket): MarketData {
  const listId = data.listId && account.lists.some(list => list.id === data.listId) ? data.listId : undefined;
  const screen = data.screener;
  const screener = screen && (screen.kind === 'list' ? account.lists : account.folders).some(item => item.id === screen.id)
    ? screen : undefined;
  const activeMetricsProfile = account.metricsProfiles?.some(item => item.id === data.activeMetricsProfile)
    ? data.activeMetricsProfile : undefined;
  const closed = new Set(data.folders.length ? data.folders.filter(folder => folder.closed).map(folder => folder.id)
    : data.closedWatchFolders);
  const folders = closed.size ? account.folders.map(folder => closed.has(folder.id) ? { ...folder, closed: true } : folder)
    : account.folders;
  return { ...data, ...account, folders, closedWatchFolders: undefined, listId, screener, activeMetricsProfile };
}

export function withAccountMarket(state: Workspace, account: AccountMarket): Workspace {
  function bind(page: Dashboard): Dashboard {
    const marketData = accountView(page.marketData ?? DEFAULT_MARKET, account);
    const panels = page.panels?.map(panel => panel.watchlist
      ? { ...panel, watchlist: watchlistState(accountView({ ...DEFAULT_MARKET, ...panel.watchlist }, account)) } : panel);
    return { ...page, marketData, ...(panels && { panels }) };
  }
  return { ...state, accountMarket: account, looseDashboards: state.looseDashboards.map(bind),
    folders: state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(bind) })) };
}

function union<T>(a: T[] = [], b: T[] = []) {
  return [...new Set([...a, ...b])];
}

function mergeList(a: WatchList, b: WatchList): WatchList {
  const history = { ...a.history };
  for (const [date, symbols] of Object.entries(b.history ?? {})) history[date] = union(history[date], symbols);
  const columns = [...(a.columns ?? [])];
  for (const column of b.columns ?? []) if (!columns.some(item => item.id === column.id)) columns.push(column);
  return { ...b, ...a, symbols: union(a.symbols, b.symbols),
    ...(columns.length && { columns }), ...(Object.keys(history).length && { history }) };
}

function unusedId(id: string, taken: Set<string>) {
  let index = 1;
  const candidate = () => id.slice(0, 79 - String(index).length) + '-' + index;
  while (taken.has(candidate())) index++;
  return candidate();
}

// A copied dashboard can contain the same id with a different name. Retain
// both records and keep the original screen and folder references together.
function mergeLists(account: AccountMarket, source: WatchlistState) {
  const folders = new Map(account.folders.map(item => [item.id, item]));
  const lists = new Map(account.lists.map(item => [item.id, item]));
  const folderIds = new Map<string, string>();
  const listIds = new Map<string, string>();
  const usedFolders = new Set([...folders.keys(), ...source.folders.map(item => item.id)]);
  const usedLists = new Set([...lists.keys(), ...source.lists.map(item => item.id)]);
  for (const folder of source.folders) {
    const existing = folders.get(folder.id);
    if (existing && existing.name !== folder.name && !DEFAULT_MARKET.folders.some(item => item.id === folder.id))
      folderIds.set(folder.id, unusedId(folder.id, usedFolders));
  }
  for (const list of source.lists) {
    const existing = lists.get(list.id);
    if (existing && !isFixedWatchlist(list) && (list.name !== existing.name || folderIds.has(list.folderId ?? '')))
      listIds.set(list.id, unusedId(list.id, usedLists));
  }
  function remap<T extends WatchFolder | WatchList>(item: T): T {
    const screen = item.screen?.source;
    if (!screen) return item;
    const id = (screen.kind === 'folder' ? folderIds : listIds).get(screen.id);
    return id ? { ...item, screen: { ...item.screen, source: { ...screen, id } } } : item;
  }
  for (const folder of source.folders) {
    const id = folderIds.get(folder.id) ?? folder.id;
    const parentId = folder.parentId && (folderIds.get(folder.parentId) ?? folder.parentId);
    const existing = folders.get(id);
    folders.set(id, { ...remap(folder), id, parentId, ...existing });
  }
  for (const list of source.lists) {
    const id = listIds.get(list.id) ?? list.id;
    const folderId = list.folderId && (folderIds.get(list.folderId) ?? list.folderId);
    const existing = lists.get(id);
    const next = { ...remap(list), id, folderId };
    lists.set(id, existing ? mergeList(existing, next) : next);
  }
  account.folders = [...folders.values()];
  account.lists = [...lists.values()];
  if (source.listId) source.listId = listIds.get(source.listId) ?? source.listId;
  if (source.screener) {
    const ids = source.screener.kind === 'folder' ? folderIds : listIds;
    source.screener = { ...source.screener, id: ids.get(source.screener.id) ?? source.screener.id };
  }
  if (source.themeWatchlists) account.themeWatchlists = union(account.themeWatchlists,
    source.themeWatchlists.map(id => listIds.get(id) ?? id));
  if (source.pinnedWatchSymbols) account.pinnedWatchSymbols = union(account.pinnedWatchSymbols, source.pinnedWatchSymbols);
  if (source.flags) account.flags = { ...source.flags, ...account.flags };
  if (source.columnTemplates) {
    const templates = [...(account.columnTemplates ?? [])];
    for (const template of source.columnTemplates) {
      if (!templates.some(item => item.name.toLowerCase() === template.name.toLowerCase())) templates.push(template);
    }
    account.columnTemplates = templates;
  }
  if (source.customWatchMetrics) account.customWatchMetrics = { ...source.customWatchMetrics, ...account.customWatchMetrics };
  if (source.customWatchMetricOwners) account.customWatchMetricOwners = { ...source.customWatchMetricOwners, ...account.customWatchMetricOwners };
}

function mergeBook(left: NoteBook, right: NoteBook): NoteBook {
  const entries = { ...left.entries };
  const folders = [...left.folders];
  const order = noteItemOrder(left);
  const ids = new Set([...Object.keys(entries), ...Object.keys(right.entries)]);
  const renamed = new Map<string, string>();
  for (const [key, note] of Object.entries(right.entries)) {
    if (entries[key] && JSON.stringify(entries[key]) !== JSON.stringify(note)) {
      const id = unusedId(key, ids);
      ids.add(id);
      renamed.set(key, id);
      entries[id] = { ...note, ticker: noteTicker(key, note) };
    } else entries[key] = note;
  }
  for (const folder of right.folders) if (!folders.some(item => item.id === folder.id)) folders.push(folder);
  for (const key of noteItemOrder(right)) {
    const id = key.startsWith('note:') && renamed.get(key.slice(5));
    const item = id ? `note:${id}` as const : key;
    if (!order.includes(item)) order.push(item);
  }
  return { entries, folders, order };
}

// Called only on fresh JSON. Once upgraded the account is authoritative, so
// opening an old panel or deleting a list cannot re-import an obsolete copy.
export function migrateAccountMarket(state: Workspace): Workspace {
  if (state.accountMarket) return withAccountMarket(state, state.accountMarket);
  const pages = [...state.looseDashboards, ...state.folders.flatMap(folder => folder.dashboards)];
  const markets = pages.flatMap(page => page.marketData ? [page.marketData] : []);
  const panels = pages.flatMap(page => page.panels?.flatMap(panel => panel.watchlist ? [panel.watchlist] : []) ?? []);
  const [first, ...rest] = [...markets, ...panels];
  if (!first) return state;
  const account = accountMarket({ ...DEFAULT_MARKET, ...first });
  for (const source of rest) mergeLists(account, source);
  for (const source of markets.slice(1)) {
    if (source.noteBook || Object.keys(source.notes).length) {
      account.noteBook = mergeBook(readNoteBook(account.noteBook, account.notes), readNoteBook(source.noteBook, source.notes));
      account.notes = {};
    }
    if (source.favoriteNoteTools) account.favoriteNoteTools = union(account.favoriteNoteTools, source.favoriteNoteTools);
    if (source.assetClasses) account.assetClasses = { ...source.assetClasses, ...account.assetClasses };
    if (source.metricsClassTemplates) account.metricsClassTemplates = { ...source.metricsClassTemplates, ...account.metricsClassTemplates };
    if (source.metricsProfiles) {
      const profiles = [...(account.metricsProfiles ?? [])];
      for (const profile of source.metricsProfiles) {
        if (profiles.some(item => item.id === profile.id)) continue;
        let name = profile.name;
        let suffix = 1;
        while (profiles.some(item => item.name.trim().toLowerCase() === name.trim().toLowerCase())) {
          const label = ' (' + ++suffix + ')';
          name = profile.name.slice(0, 80 - label.length) + label;
        }
        profiles.push({ ...profile, name });
      }
      account.metricsProfiles = profiles;
    }
    if (source.customIndexes) account.customIndexes = [...(account.customIndexes ?? []),
      ...source.customIndexes.filter(item => !account.customIndexes?.some(index => index.id === item.id))];
  }
  return withAccountMarket(state, accountMarket({ ...DEFAULT_MARKET, ...account }));
}
