import type { ChartLibrary, TemplateSettings } from '../chart/chartSettings.ts';
import { DEFAULT_CHART_LIBRARY } from '../chart/chartSettings.ts';
import { APP_CATALOG } from '../dashboard/catalog.ts';
import { COMPANY_COLUMNS, DEFAULT_MARKET } from '../dashboard/marketData.ts';
import type { MarketData, WatchlistState } from '../dashboard/marketData.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { accountKeys, accountMarket, marketView as localView } from '../dashboard/accountMarket.ts';
import type { AccountMarket } from '../dashboard/accountMarket.ts';
import { allDashboards, initialWorkspace, keepWorkspaceView, parseWorkspace, workspaceView } from '../workspace.ts';
import type { AssetAlert, Dashboard, DashboardPanel, Workspace } from '../workspace.ts';
import { isWorkspaceKey, stableJson, type WorkspaceDocuments } from './workspaceProtocol.ts';

export class LocalDependencyError extends Error {
  constructor() {
    super('This change would remove local-only data. Keep the local version or move the affected data first.');
  }
}

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid workspace documents.');
}

// Local readers intentionally accept extensions. Sync has a narrower contract:
// list every transferable field, including nested settings. A leaf may contain
// primitives or arrays of primitives. Dynamic keys are for validated maps only.
type Fields = { [name: string]: Fields | true };
function fields(names: string, children: Fields = {}): Fields {
  return { ...Object.fromEntries(names.split(' ').map(key => [key, true])), ...children };
}
function dictionary(child: Fields | true = true): Fields {
  return { '*': child };
}
function select(value: unknown, shape: Fields | true): unknown {
  if (Array.isArray(value)) return value.map(item => select(item, shape));
  if (value === null || typeof value !== 'object') {
    check(value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value));
    return value;
  }
  check(shape !== true);
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    check(!['__proto__', 'prototype', 'constructor'].includes(key));
    const child = Object.hasOwn(shape, key) ? shape[key] : shape['*'];
    if (child && item !== undefined) result[key] = select(item, child);
  }
  return result;
}

const source = fields('kind id');
const screen = fields('condition', { source, rules: fields('field operator mode value') });
const rule = fields('condition threshold color');
const columns = fields('id metricKey width label coloredText coloredBackground showBoolean formula booleanFormula formulaMode divider', {
  textRules: rule, backgroundRules: rule, booleanComparison: fields('condition threshold'), booleanValues: dictionary(),
});
const watchlist = fields('comparisonSymbols themeWatchlists listId pinnedWatchSymbols hasWatchlistPages hasUniverseDefaults hasEmptyMarketDefaults closedWatchFolders treeCollapsed treeOnRight treeResizable treeWidth searchAllAssets watchDate', {
  folders: fields('id name pinned pinOrder parentId closed', { screen }),
  lists: fields('id name pinned pinOrder view folderId symbols favorite flag color', {
    charts: fields('template style interval range direction size count favoriteInterval favoriteRange favoriteIntervals favoriteRanges'),
    seasonality: fields('model month style direction size count'),
    screen, columns, sort: fields('id direction', { previous: fields('id direction') }),
  }),
  columnTemplates: fields('name favorite', { columns }),
  flags: dictionary(), screener: fields('kind id direction'),
});
const metrics = fields('hiddenFundamentals metricsAnnual metricsResultTables closedMetricGroups metricLayout metricResultSeparators metricsPanelLayout', {
  metricBoundarySeparators: fields('above below'), metricsResultHeights: fields('above below'),
  metricDividerStyles: dictionary(fields('orientation length unit thickness offset')),
});
// Both owned and legacy unowned customWatchMetrics may be Builder source.
// Column expressions and screener rules use the watchlist formula language.
const market = fields('symbol activeMetricsProfile', {
  ...watchlist, ...metrics, linkSymbols: dictionary(),
  metricsCompanyProfile: fields('visible tabs'), metricsProfiles: fields('id name pinned', metrics),
  assetClasses: dictionary(), metricsClassTemplates: dictionary(),
  customIndexes: fields('id name symbols start base benchmark'),
});

const average = fields('on period type source color lowerTf behindPrice');
const visibility = fields('on from to');
const indicatorDefaults = fields('period color width behindPrice colorByBar abovePrice paneRatio visibleOn', {
  study: dictionary(), outputs: fields('legendValues dataBox hideInputs lineStyle precision axisBadges'),
  kma: fields('axisBadges', { lines: { '1D': average, '1W': average, '1M': average, '5m': average } }),
  rs: fields('benchmark months newHigh newHighBeforePrice crossovers offset down newHighColor newHighBeforePriceColor', { averages: average }),
  visibility: { Minutes: visibility, Hours: visibility, Days: visibility, Weeks: visibility, Months: visibility },
});
const template = fields('type', {
  indicators: fields('id kind', indicatorDefaults),
  appearance: fields('background up down grid crosshair scale showLegend showOhlc showVolume', {
    advanced: dictionary(), dataBox: fields('field show'),
    dataBar: fields('show selected', { styles: dictionary(fields('label text background', { rules: fields('operator value text background') })) }),
  }),
});
const stroke = fields('enabled color width style');
const drawing = {
  style: fields('lineColor lineWidth lineStyle extendLeft extendRight leftEnd rightEnd fillEnabled fillColor fillOpacity textColor fontSize bold italic underline textAlignH textAlignV backgroundEnabled backgroundColor borderEnabled borderColor wrap wrapWidth levelLineWidth levelLineStyle singleColor', {
    levels: fields('value color enabled text'), middleLine: stroke, trendLine: stroke,
  }),
  options: fields('statsPosition showMiddlePoint showPriceLabels showPriceRange showPercentPriceRange showBarsRange showDateTimeRange showDistance showAngle alwaysShowStats showPriceLabel showTimeLabel showLevels showPrices showPercents showLevelText labelH labelV extendLines reverse showPips showVolume middleArrow labelBackground labelPosition visibleOn'),
};
const chart = {
  chartSettings: fields('timeframe staticMode', {
    ...template, staticRange: fields('kind barWidth gap years months days custom start end'),
    drawingBook: dictionary(fields('id type text locked hidden', { ...drawing, points: fields('time price') })),
    drawings: fields('magnet quickDraw lockAll hideAll hideAnnotations'),
  }),
  chartView: dictionary(fields('symbol interval follow bars offset from to anchorTime anchorPosition scale priceLow priceHigh')),
};
const library = fields('favorites favoriteSeparators customTimeframes actionsMigrated', {
  favoriteGroups: fields('id label members'),
  templates: fields('name icon symbol timeframe id', { settings: template, view: fields('bars offset') }),
  favoriteSlots: dictionary(), drawingFavorites: dictionary(), drawingDefaults: dictionary(drawing),
  drawingTemplates: dictionary(fields('name', drawing)), indicatorDefaults: dictionary(indicatorDefaults),
});

const views = (view: Fields) => fields('active', { view, templates: fields('name', { view }) });
const flow = fields('token window');
const panel = fields('id kind x y w h overlay separatorOrientation separatorBetween size watchlistSidebarSize watchlistSelection large color cotMarketId customIndexId', {
  wing: fields('side of at'), bubbleChart: fields('source x y size'),
  heatMap: views(fields('source color size')), performanceChart: views(fields('source field direction')),
  seasonality: fields('ticker month style'), news: fields('feed scope'),
  grotection: fields('leaders', { source, rows: fields('id', { test: fields('kind period type level') }) }),
  dexFlow: flow, cvd: flow, rvol: flow, whale: fields('token window tier'), transfers: fields('token window tier'),
  depth: fields('token range size'), marketStatus: fields('places'), worldMap: fields('view range aside'),
  industryRanks: fields('level mode columns sort'), topMovers: fields('session date sort'),
  analystRatings: fields('action date', { sort: fields('column descending') }),
  newHighsLows: fields('level view', { filters: fields('price volume dollarVolume') }),
  stageAnalysis: fields('level display visible', { sort: fields('key order') }), themeTracker: fields('period'),
  earningsCalendar: fields('view week hidden', { ranges: fields('marketCap epsGrowth salesGrowth epsSurprise salesSurprise') }),
  economicCalendar: fields('view date impacts country'), reportSources: source,
});
const preferences = fields('joined verticalScroll clock date');
const dashboard = fields('id name bookmarked bookmarkOrder generalBookmark generalBookmarkOrder separatorAfter flag theme', {
  panels: panel, preferences, chartSync: fields('interval type crosshair time panZoom dateRange drawings'),
  ticker: fields('enabled paused speed', { source: fields('dashboardId listId') }),
});
const toolbar = fields('brandDivider brandDividerShape', {
  toolbarWidgets: fields('magnifier fullScreen marketStatus marketSound market timeZone zoom lensSize'),
  topbarDividers: fields('dashboardId side shape'),
});
const defaults = fields('favoriteFlags', { dashboardDefaults: preferences });
const alerts = { assetAlerts: fields('id symbol direction price duration popUp createdAt expiresAt enabled completed', {
  conditions: fields('field direction value'),
}) };
const navigation = fields('version looseDashboards', { folders: fields('id name dashboards') });
const builtins = new Set(APP_CATALOG.map(app => app.kind));
const privatePanel = (item: DashboardPanel) => !builtins.has(item.kind);
const privateFavorite = (key: string) => key.startsWith('indicator:builder:');
const panelKey = (bucket: string, id: string, panelId: string) => `${bucket}.${id.length}.${id}.${panelId}`;

function sharedSettings(settings?: TemplateSettings) {
  return settings && { ...settings, indicators: settings.indicators.filter(item => item.kind !== 'builder') };
}

function sharedLibrary(value: ChartLibrary) {
  return {
    ...value, favorites: value.favorites.filter(key => !privateFavorite(key)),
    favoriteGroups: value.favoriteGroups?.map(group => ({ ...group, members: group.members.filter(key => !privateFavorite(key)) })),
    favoriteSlots: value.favoriteSlots && Object.fromEntries(Object.entries(value.favoriteSlots).filter(([key]) => !privateFavorite(key))),
    templates: value.templates.map(item => ({ ...item, settings: sharedSettings(item.settings) })),
  };
}

const accountFields = new Set<string>(accountKeys);
const accountShape = Object.fromEntries(Object.entries(market).filter(([key]) => accountFields.has(key)));
const marketView = Object.fromEntries(Object.entries(market).filter(([key]) => !accountFields.has(key)));
const panelView = Object.fromEntries(Object.entries(watchlist).filter(([key]) => !accountFields.has(key)));
const emptyAccount = stableJson(select(DEFAULT_MARKET, accountShape));
const emptyMarket = stableJson(select(DEFAULT_MARKET, market));
const emptyLibrary = stableJson(DEFAULT_CHART_LIBRARY);

function project(state: Workspace, legacy = false): WorkspaceDocuments {
  const docs: WorkspaceDocuments = {};
  function write(key: string, data: object, shape: Fields, baseline?: string) {
    check(isWorkspaceKey(key) && !Object.hasOwn(docs, key));
    const value = select(data, shape) as Record<string, unknown>;
    if (Object.keys(value).length && (!baseline || stableJson(value) !== baseline)) docs[key] = value;
  }
  const id = (item: Dashboard) => item.id;
  write('navigation', {
    version: 1, looseDashboards: state.looseDashboards.map(id),
    folders: state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(id) })),
  }, navigation);
  if (!legacy && state.accountMarket) write('account.market', state.accountMarket, accountShape, emptyAccount);
  for (const page of allDashboards(state)) {
    const panels = page.panels?.filter(item => !privatePanel(item));
    write('dashboard.' + page.id, { ...page, panels: panels?.length ? panels : undefined }, dashboard);
    if (page.marketData) write('market.' + page.id, legacy ? page.marketData : localView(page.marketData), legacy ? market : marketView, legacy ? emptyMarket : undefined);
    for (const item of panels ?? []) {
      if (item.kind === 'chart') write(panelKey('chart', page.id, item.id),
        { chartSettings: sharedSettings(item.chartSettings), chartView: item.chartView }, chart);
      if (item.watchlist) write(panelKey('watchlist', page.id, item.id), legacy ? item.watchlist : localView(item.watchlist), legacy ? watchlist : panelView, '{}');
    }
  }
  if (state.chartLibrary) write('chartLibrary', sharedLibrary(state.chartLibrary), library, emptyLibrary);
  write('preferences', state, defaults);
  write('toolbar', state, toolbar);
  write('alerts', state, alerts);
  return docs;
}

export function projectWorkspace(state: Workspace): WorkspaceDocuments {
  const checked = parseWorkspace(serializeWorkspace(state));
  check(checked);
  return project(checked);
}

// Keep private entries in their previous positions without letting their order
// or identities influence the shared order.
function insertLocal<T>(remote: T[], local: T[] | undefined, keep: (value: T) => boolean) {
  const result = [...remote];
  local?.forEach((value, index) => {
    if (keep(value)) result.splice(index, 0, value);
  });
  return result;
}

function restoreSettings(local?: TemplateSettings, remote?: TemplateSettings) {
  if (!local?.indicators.some(item => item.kind === 'builder')) return;
  if (!remote) throw new LocalDependencyError();
  remote.indicators = insertLocal(remote.indicators, local.indicators, item => item.kind === 'builder');
}

function restoreLibrary(local?: ChartLibrary, remote?: ChartLibrary) {
  if (!local) return remote;
  const templates = new Map(remote?.templates.map(item => [item.id, item.settings]));
  for (const item of local.templates) restoreSettings(item.settings, templates.get(item.id));
  const saved = local.favorites.filter(privateFavorite);
  if (!saved.length && !local.builderDefaults) return remote;
  const result = { ...(remote ?? DEFAULT_CHART_LIBRARY), builderDefaults: local.builderDefaults };
  result.favorites = insertLocal(result.favorites, local.favorites, privateFavorite);
  result.favoriteGroups = result.favoriteGroups?.map(group => {
    const members = local.favoriteGroups?.find(item => item.id === group.id)?.members;
    return members ? { ...group, members: insertLocal(group.members, members, privateFavorite) } : group;
  });
  if (result.favoriteSlots) {
    const slots = { ...result.favoriteSlots };
    const taken = new Set(Object.values(slots));
    for (const key of saved) {
      let slot = local.favoriteSlots?.[key] ?? local.favorites.indexOf(key);
      while (taken.has(slot)) slot++;
      check(Number.isSafeInteger(slot));
      slots[key] = slot;
      taken.add(slot);
    }
    result.favoriteSlots = slots;
  }
  return result;
}

function restoreLists(local: WatchlistState | undefined, remote: WatchlistState | undefined) {
  if (!local) return;
  const surviving = new Set(remote?.lists.map(list => list.id));
  if (local.lists.some(list => !surviving.has(list.id) && Object.keys(list.history ?? {}).length))
    throw new LocalDependencyError();
  if (!remote) {
    if (Object.keys(local.customWatchMetrics ?? {}).length) throw new LocalDependencyError();
    return;
  }
  remote.customWatchMetrics = local.customWatchMetrics;
  remote.customWatchMetricOwners = local.customWatchMetricOwners;
  const lists = new Map(local.lists.map(list => [list.id, list]));
  for (const list of remote.lists) list.history = lists.get(list.id)?.history;
}

function restoreMarket(local?: MarketData, remote?: MarketData, account?: AccountMarket) {
  if (!local && !remote) return;
  // A deleted market document resets the shared settings. Keep notes,
  // installed metrics, strategy selections and provider data on this device.
  const data = { ...local, notes: local?.notes ?? {} } as MarketData;
  for (const key of Object.keys(market)) delete data[key as keyof MarketData];
  Object.assign(data, account ?? select(DEFAULT_MARKET, market), remote);
  if (account) data.folders = [];
  const hasCompanyColumns = [...data.lists, ...(data.columnTemplates ?? [])].some(list =>
    list.columns?.some(column => Object.hasOwn(COMPANY_COLUMNS, column.id)));
  if (hasCompanyColumns) data.retainCompanyColumns = true;
  else delete data.retainCompanyColumns;
  if (!account) restoreLists(local, data);
  return data;
}

const privateOptions = ['strategyFolderId', 'strategyColumns', 'strategyTreeCollapsed', 'resultColumns',
  'resultPeriod', 'positionSize', 'openPositions'] as const;

function restorePanels(local: Dashboard, remote?: Dashboard, shared = false) {
  const panels = remote?.panels ?? [];
  const byId = new Map(panels.map(item => [item.id, item]));
  for (const old of local.panels ?? []) {
    if (privatePanel(old)) {
      if (!remote || byId.has(old.id) || old.wing && byId.get(old.wing.of)?.kind !== 'chart') throw new LocalDependencyError();
      continue;
    }
    const match = byId.get(old.id);
    const target = match?.kind === old.kind ? match : undefined;
    restoreSettings(old.chartSettings, target?.chartSettings);
    if (!shared) restoreLists(old.watchlist, target?.watchlist);
    for (const key of privateOptions) {
      if (old[key] === undefined) continue;
      if (!target) throw new LocalDependencyError();
      Object.assign(target, { [key]: old[key] });
    }
  }
  if (remote && local.panels?.some(privatePanel)) remote.panels = insertLocal(panels, local.panels, privatePanel);
}

function protectDeleted(local: Dashboard, shared: boolean) {
  restorePanels(local, undefined, shared);
  const data = local.marketData;
  if (!shared) restoreLists(data, undefined);
  if (data && (Object.keys(data.linkStrategies ?? {}).length || !shared &&
      (Object.keys(data.notes).length || data.noteBook || data.favoriteNoteTools?.length))) throw new LocalDependencyError();
}

function hasLegacyLists(documents: WorkspaceDocuments) {
  return Object.entries(documents).some(([key, value]) =>
    (key.startsWith('market.') || key.startsWith('watchlist.')) && Object.hasOwn(value, 'lists'));
}

export function upgradeWorkspaceDocuments(documents: WorkspaceDocuments) {
  if (!hasLegacyLists(documents)) return documents;
  return project(hydrateWorkspace(initialWorkspace(), documents));
}

type Navigation = { folders: { id: string; name: string; dashboards: string[] }[]; looseDashboards: string[] };

export function hydrateWorkspace(local: Workspace, documents: WorkspaceDocuments): Workspace {
  // Always build fresh objects. Do not spread an untrusted document into the
  // workspace, even temporarily. The canonical comparison below also rejects
  // extra keys, dangling documents, implicit migrations and invalid references.
  function read<T>(key: string, shape: Fields): T | undefined {
    if (!Object.hasOwn(documents, key)) return;
    const value = documents[key];
    check(value && typeof value === 'object' && !Array.isArray(value));
    return select(value, shape) as T;
  }
  const nav = read<Navigation>('navigation', navigation);
  check(nav);
  const legacy = hasLegacyLists(documents);
  const saved = local.accountMarket ?? allDashboards(local).find(page => page.marketData)?.marketData;
  const remote = read<AccountMarket>('account.market', accountShape);
  let account: AccountMarket | undefined;
  if (legacy && remote) throw Error('Mixed market documents.');
  if (!legacy && (remote || saved)) {
    const data = { ...DEFAULT_MARKET, ...remote, notes: saved?.notes ?? {}, noteBook: saved?.noteBook,
      favoriteNoteTools: saved?.favoriteNoteTools };
    const hasPrivate = saved?.customWatchMetrics || saved?.noteBook || Object.keys(saved?.notes ?? {}).length ||
      saved?.favoriteNoteTools?.length || saved?.lists.some(list => Object.keys(list.history ?? {}).length);
    if (!remote && hasPrivate && !Object.keys(documents).some(key => key.startsWith('market.') || key.startsWith('watchlist.')))
      throw new LocalDependencyError();
    if (remote || hasPrivate || Object.keys(documents).some(key => key.startsWith('market.') || key.startsWith('watchlist.'))) {
      restoreLists(saved, data);
      account = accountMarket(data);
    }
  }
  const previous = new Map(allDashboards(local).map(page => [page.id, page]));
  const seen = new Set<string>();
  function page(id: string) {
    check(typeof id === 'string' && !seen.has(id));
    seen.add(id);
    const value = read<Dashboard>('dashboard.' + id, dashboard);
    check(value && value.id === id);
    for (const item of value.panels ?? []) {
      check(!privatePanel(item));
      if (item.kind === 'chart') Object.assign(item, read(panelKey('chart', id, item.id), chart));
      if (item.kind === 'watchlist') {
        const view = read<WatchlistState>(panelKey('watchlist', id, item.id), legacy ? watchlist : panelView);
        if (view) item.watchlist = legacy ? view : { ...DEFAULT_MARKET, ...account, ...view, ...(account && { folders: [] }) };
      }
    }
    const old = previous.get(id);
    value.marketData = restoreMarket(old?.marketData, read('market.' + id, legacy ? market : marketView), account);
    if (old) restorePanels(old, value, !legacy);
    previous.delete(id);
    return value;
  }
  const state = { ...local, accountMarket: account };
  for (const key of [...Object.keys(defaults), ...Object.keys(toolbar)]) delete state[key as keyof Workspace];
  Object.assign(state, read('preferences', defaults), read('toolbar', toolbar));
  state.looseDashboards = nav.looseDashboards.map(page);
  state.folders = nav.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(page) }));
  for (const orphan of previous.values()) protectDeleted(orphan, !legacy);
  state.chartLibrary = restoreLibrary(local.chartLibrary, read('chartLibrary', library));
  state.assetAlerts = read<{ assetAlerts: AssetAlert[] }>('alerts', alerts)?.assetAlerts;
  const byId = new Map(state.assetAlerts?.map(item => [item.id, item]));
  for (const alert of local.assetAlerts ?? []) {
    if (alert.note === undefined) continue;
    const target = byId.get(alert.id);
    if (!target) throw new LocalDependencyError();
    target.note = alert.note;
  }
  const restored = parseWorkspace(serializeWorkspace(keepWorkspaceView(state, workspaceView(local))));
  check(restored && stableJson(project(legacy ? state : restored, legacy)) === stableJson(documents));
  return restored;
}
