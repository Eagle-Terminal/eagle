import type { SeparatorOrientation } from './dashboard/SeparatorActions.tsx';
import { isAppPage, isSettingsPageId } from './settingsNavigation.ts';
import type { AppPage, SettingsPageId } from './settingsNavigation.ts';
import { defaultAppearance, isTheme, validAppearance, validProfile, validTickerSettings } from './appearance.ts';
import type { Appearance, Profile, Theme, TickerSettings } from './appearance.ts';
import { isSupportChannel, validSupportHistory, validSupportMessage } from './supportHistory.ts';
import type { SupportChannel, SupportHistory, SupportMessage } from './supportHistory.ts';
import { copyAppearanceSection, DEFAULT_CHART, DEFAULT_CHART_LIBRARY, validChartLibrary, validChartSettings, withDefaultActions } from './chart/chartSettings.ts';
import { isApplySection } from './chart/chartAppearance.ts';
import type { ApplySection } from './chart/chartAppearance.ts';
import type { ChartLibrary, ChartSettings } from './chart/chartSettings.ts';
import { validChartView, validChartViews } from './chart/chartView.ts';
import type { ChartViews, SavedChartView } from './chart/chartView.ts';
import { SYNC_FIELDS, validChartSync } from './chart/chartSync.ts';
import type { ChartSyncKey, ChartSyncSettings } from './chart/chartSync.ts';
import { mergeDrawingBooks } from './chart/drawingStorage.ts';
import { DEFAULT_PREFERENCES, validDashboardPreferences } from './dashboard/preferences.ts';
import type { DashboardPreference, DashboardPreferences, PreferenceScope } from './dashboard/preferences.ts';
import { APP_CATALOG, APP_SECTIONS, CATALOG_SECTIONS, catalogSectionApps } from './dashboard/catalog.ts';
import type { CatalogEntry, CatalogInsertion, CatalogPreferences, CatalogSection } from './dashboard/catalog.ts';
import { DEFAULT_FLAG_FAVORITES, DEFAULT_LINK_COLOR, DEFAULT_MARKET, restoreWatchColumns, updateLegacyMarket, validMarketData, validTicker, WATCH_FLAG_IDS } from './dashboard/marketData.ts';
import { DEFAULT_WIDGETS, validWidgetPreferences } from './dashboard/widgetPreferences.ts';
import type { WidgetPreferences } from './dashboard/widgetPreferences.ts';
import type { MarketData, WatchFlag } from './dashboard/marketData.ts';
import { DEFAULT_GRID } from './dashboard/engine/core.ts';
import { joinedDividers, resizeJoinedDivider } from './dashboard/engine/joinedDividers.ts';

const CLASSIC_FOLDER_ID = 'eagle-classic';
const CLASSIC_FOLDER_NAME = 'Classic';
const classicDashboards = ['Home', 'Markets', 'Journal', 'Themes', 'Research'];
export const HOME_DASHBOARD_ID = classicDashboardId('Home');

export const MARKETS_DASHBOARD_ID = 'eagle-markets:dashboard';
const homeFolder = { id: 'eagle-folder:home', name: 'Home' };
const marketsFolder = { id: 'eagle-folder:chart', name: 'Markets' };
const fixedFolders = [
  homeFolder,
  marketsFolder,
  { id: 'eagle-folder:research', name: 'Research' },
  { id: 'eagle-folder:journal', name: 'Journal' },
];

function classicDashboardId(name: string) {
  return `${CLASSIC_FOLDER_ID}:${name.toLowerCase()}`;
}

export function isFixedFolder(folder: Folder) {
  return fixedFolders.some(item => item.name === folder.name);
}

export function isFixedDashboard(id: string) {
  return id === HOME_DASHBOARD_ID || id === MARKETS_DASHBOARD_ID;
}

function homeDashboard(): Dashboard {
  return { id: HOME_DASHBOARD_ID, name: 'Home', bookmarked: false };
}

type DividerShape = 'line' | 'dot';
type DashboardDivider = { dashboardId: string; side: 'left' | 'right'; shape?: DividerShape };
export const BRAND_DIVIDER = { dashboardId: null, side: 'right' } as const;
export type TopbarDivider = DashboardDivider | (typeof BRAND_DIVIDER & { shape?: DividerShape });
/** Painel da grade de um dashboard, em células. `kind` aponta para um app do catálogo de Add Apps. */
export const PANEL_SIZES = ['small', 'normal', 'large'] as const;
export type PanelSize = typeof PANEL_SIZES[number];
export type DashboardPanel = { id: string; kind: string; x: number; y: number; w: number; h: number; overlay?: true; separatorOrientation?: SeparatorOrientation; separatorBetween?: string; title?: string; size?: PanelSize; watchlistSidebarSize?: PanelSize; large?: true; chartSettings?: ChartSettings; color?: WatchFlag; chartView?: ChartViews };
export type Dashboard = {
  id: string;
  name: string;
  bookmarked: boolean;
  bookmarkOrder?: number;
  generalBookmark?: boolean;
  generalBookmarkOrder?: number;
  separatorAfter?: boolean;
  panels?: DashboardPanel[];
  marketData?: MarketData;
  chartSync?: ChartSyncSettings;
  flag?: WatchFlag;
  preferences?: DashboardPreferences;
  theme?: Theme;
  ticker?: TickerSettings;
};
export type Folder = { id: string; name: string; dashboards: Dashboard[] };
export type LocatedDashboard = Dashboard & { folderId: string | null; folderName?: string };
export type AssetAlert = { id: string; symbol: string; direction: 'above' | 'below'; price: number };

function validAssetAlert(alert: AssetAlert) {
  return !!alert && typeof alert.id === 'string' && !!alert.id && typeof alert.symbol === 'string' && validTicker(alert.symbol) &&
    (alert.direction === 'above' || alert.direction === 'below') && Number.isFinite(alert.price) && alert.price > 0;
}

export type Workspace = {
  version: 4;
  folders: Folder[];
  looseDashboards: Dashboard[];
  chartLibrary?: ChartLibrary;
  catalogApps?: CatalogEntry[];
  catalogPreferences?: CatalogPreferences;
  dashboardDefaults?: DashboardPreferences;
  favoriteFlags?: WatchFlag[];
  activeFolderId: string | null;
  activeDashboardId: string | null;
  settingsSection?: SettingsPageId | AppPage;
  toolbarWidgets?: WidgetPreferences;
  appearance?: Appearance;
  profile?: Profile;
  supportHistory?: SupportHistory;
  assetAlerts?: AssetAlert[];
  brandDivider?: boolean;
  brandDividerShape?: DividerShape;
  topbarDividers?: DashboardDivider[];
};

export function dashboardPreferences(state: Workspace, dashboard?: Dashboard) {
  return { ...DEFAULT_PREFERENCES, ...state.dashboardDefaults, ...dashboard?.preferences };
}

export type Action =
  | { type: 'batch-dashboards'; actions: Extract<Action, { type: 'copy-dashboard' | 'move-dashboard' | 'delete-dashboard' }>[] }
  | { type: 'update-appearance'; changes: Partial<Appearance> }
  | { type: 'update-profile'; changes: Profile }
  | { type: 'add-support-message'; channel: SupportChannel; message: SupportMessage }
  | { type: 'set-dashboard-themes'; ids: string[]; theme?: Theme }
  | { type: 'set-dashboard-ticker'; id: string; folderId: string | null; changes: Partial<TickerSettings> }
  | { type: 'copy-dashboard'; id: string; folderId: string | null; destinationId: string | null; copyId: string }
  | { type: 'update-chart-library'; update: (library: ChartLibrary) => ChartLibrary }
  | { type: 'update-chart-settings'; folderId: string | null; id: string; panelId: string; update: (settings: ChartSettings) => ChartSettings; symbol?: string }
  | { type: 'set-chart-view'; folderId: string | null; id: string; panelId: string; view: SavedChartView }
  | { type: 'apply-chart-appearance'; folderId: string | null; id: string; panelId: string; section?: ApplySection }
  | { type: 'set-chart-sync'; folderId: string | null; id: string; panelId: string; key: ChartSyncKey; enabled: boolean }
  | { type: 'add-asset-alert'; alert: AssetAlert }
  | { type: 'set-toolbar-widgets'; changes: Partial<WidgetPreferences> }
  | { type: 'set-dashboard-preference'; id: string; folderId: string | null; key: DashboardPreference; value: boolean; scope: PreferenceScope }
  | { type: 'create-catalog-app' | 'edit-catalog-app'; app: CatalogEntry }
  | { type: 'delete-catalog-app'; kind: string }
  | { type: 'move-catalog-app'; kind: string; from: CatalogSection; to: CatalogSection; insertion?: CatalogInsertion }
  | { type: 'set-catalog-section'; section: CatalogSection; expanded: boolean }
  | { type: 'add-topbar-divider'; divider: TopbarDivider }
  | { type: 'remove-topbar-divider'; dividers: TopbarDivider[] }
  | { type: 'set-topbar-divider-shape'; dividers: TopbarDivider[]; shape: DividerShape }
  | { type: 'select-folder'; id: string | null }
  | { type: 'select-dashboard'; id: string }
  | { type: 'open-settings'; section: SettingsPageId | AppPage }
  | { type: 'reset-view' }
  | { type: 'toggle-favorite-flag'; flag: WatchFlag }
  | { type: 'set-dashboard-flag'; folderId: string | null; id: string; flag?: WatchFlag }
  | { type: 'toggle-dashboard'; folderId: string | null; id: string; scope: 'general' | 'folder' }
  | { type: 'create-folder'; id: string; name: string }
  | { type: 'rename-folder'; id: string; name: string }
  | { type: 'delete-folder'; id: string }
  | { type: 'create-dashboard'; folderId: string | null; id: string; name: string }
  | { type: 'toggle-dashboard-separator'; folderId: string | null; id: string }
  | { type: 'rename-dashboard'; folderId: string | null; id: string; name: string }
  | { type: 'move-dashboard'; folderId: string | null; id: string; destinationId: string | null }
  | { type: 'delete-dashboard'; folderId: string | null; id: string }
  | { type: 'update-market-data'; folderId: string | null; id: string; undoable?: boolean; update: (current: MarketData) => MarketData }
  | { type: 'set-watchlist-size'; folderId: string | null; id: string; panelId: string; part: 'table' | 'sidebar'; size: PanelSize }
  | { type: 'set-panel-color'; folderId: string | null; id: string; panelId: string; color: WatchFlag }
  | { type: 'resize-joined-divider'; folderId: string | null; id: string; dividerId: string; position: number; delta: number }
  | { type: 'set-dashboard-panels'; folderId: string | null; id: string; panels: DashboardPanel[];
      presentation?: { panelId: string; size: PanelSize } | { panelId: string; title: string } };

function marketsDashboard(dashboards: Dashboard[]): Dashboard {
  let name = marketsFolder.name;
  for (let suffix = 2; hasName(dashboards, name); suffix++) name = `Markets (${suffix})`;
  return {
    id: MARKETS_DASHBOARD_ID,
    name,
    bookmarked: true,
    panels: [
      { id: 'markets-fundamentals', kind: 'fundamentals', x: 0, y: 0, w: 8, h: 20 },
      { id: 'markets-notes', kind: 'notes', x: 0, y: 20, w: 8, h: 16 },
      { id: 'markets-chart', kind: 'chart', x: 8, y: 0, w: 28, h: 23 },
      { id: 'markets-watchlist', kind: 'watchlist', x: 8, y: 23, w: 28, h: 13 },
    ],
  };
}

function withMarketsDashboard(folder: Folder): Folder {
  if (folder.name !== marketsFolder.name || folder.dashboards.some(item => item.id === MARKETS_DASHBOARD_ID)) return folder;
  return { ...folder, dashboards: [marketsDashboard(folder.dashboards), ...folder.dashboards] };
}

export function initialWorkspace(): Workspace {
  return {
    version: 4,
    folders: fixedFolders.map(folder => withMarketsDashboard({ ...folder, dashboards: folder === homeFolder ? [homeDashboard()] : [] })),
    looseDashboards: [],
    activeFolderId: null,
    activeDashboardId: HOME_DASHBOARD_ID,
  };
}

export function activeFolder(state: Workspace) {
  return state.folders.find(folder => folder.id === state.activeFolderId);
}

export function allDashboards(state: Workspace): LocatedDashboard[] {
  return [
    ...state.looseDashboards.map(item => ({ ...item, folderId: null })),
    ...state.folders.flatMap(folder => folder.dashboards.map(item => ({ ...item, folderId: folder.id, folderName: folder.name }))),
  ];
}

function closeSettings(state: Workspace): Workspace {
  if (!state.settingsSection) return state;
  const { settingsSection, ...dashboardView } = state;
  return dashboardView;
}

export function workspaceView({ activeFolderId, activeDashboardId, settingsSection }: Workspace) {
  return { activeFolderId, activeDashboardId, settingsSection };
}

export function keepWorkspaceView(saved: Workspace, current: ReturnType<typeof workspaceView>): Workspace {
  const { activeFolderId, activeDashboardId, settingsSection } = current;
  return {
    ...closeSettings(saved),
    ...(settingsSection ? { settingsSection } : {}),
    activeFolderId: saved.folders.some(folder => folder.id === activeFolderId) ? activeFolderId : null,
    activeDashboardId: activeDashboardId !== null && hasDashboardId(saved, activeDashboardId) ? activeDashboardId : null,
  };
}

export function visibleDashboards(state: Workspace, dashboards = allDashboards(state)) {
  const folderId = state.activeFolderId;
  const scope = folderId === null ? 'general' : 'folder';
  const pinned = dashboards.filter(item => (folderId === null || item.folderId === folderId) && dashboardIsPinned(item, scope));
  const order = (item: LocatedDashboard) => dashboardPinOrder(item, scope);
  // Pins saved before ordering keep their list order ahead of newly recorded pins.
  pinned.sort((a, b) => order(a) - order(b));

  const open = dashboards.find(item => item.id === state.activeDashboardId);
  if (open && (folderId === null || open.folderId === folderId) && !dashboardIsPinned(open, scope)) pinned.push(open);
  return pinned;
}

export function dashboardIsPinned(dashboard: LocatedDashboard, scope: 'general' | 'folder') {
  return dashboard[dashboardPinFields(dashboard.folderId, scope, dashboard.id).flag] === true;
}

export function dashboardPinOrder(dashboard: LocatedDashboard, scope: 'general' | 'folder') {
  return dashboard[dashboardPinFields(dashboard.folderId, scope, dashboard.id).order] ?? 0;
}

function dashboardPinFields(folderId: string | null, scope: 'general' | 'folder', dashboardId: string) {
  return scope === 'general' && folderId !== null && !isFixedDashboard(dashboardId)
    ? { flag: 'generalBookmark', order: 'generalBookmarkOrder' } as const
    : { flag: 'bookmarked', order: 'bookmarkOrder' } as const;
}

function nextPinOrder(state: Workspace) {
  return allDashboards(state).reduce((max, item) => Math.max(max, item.bookmarkOrder ?? 0, item.generalBookmarkOrder ?? 0), 0) + 1;
}

export function topbarDividerGaps(dashboardIds: string[], state: Pick<Workspace, 'brandDivider' | 'brandDividerShape' | 'topbarDividers'>) {
  const indexes = new Map(dashboardIds.map((id, index) => [id, index]));
  const gaps = new Map<number, TopbarDivider[]>();
  if (state.brandDivider !== false) {
    const divider = state.brandDividerShape ? { ...BRAND_DIVIDER, shape: state.brandDividerShape } : BRAND_DIVIDER;
    gaps.set(0, [divider]);
  }
  for (const divider of state.topbarDividers ?? []) {
    const index = indexes.get(divider.dashboardId);
    if (index === undefined) continue;
    const gap = divider.side === 'left' ? index : index + 1;
    const existing = gaps.get(gap);
    if (existing) existing.push(divider);
    else gaps.set(gap, [divider]);
  }
  return gaps;
}

function sameDivider(a: TopbarDivider, b: TopbarDivider) {
  return a.side === b.side && a.dashboardId === b.dashboardId;
}

function removeDividers(state: Workspace, matches: (divider: TopbarDivider) => boolean): Workspace {
  const remaining = state.topbarDividers?.filter(divider => !matches(divider));
  return remaining?.length === state.topbarDividers?.length ? state : { ...state, topbarDividers: remaining };
}

export function dashboardTabQualifiers(dashboards: LocatedDashboard[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const looseNames = new Set<string>();
  for (const { name, folderId } of dashboards) {
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
    if (folderId === null) looseNames.add(key);
  }
  return dashboards.map(({ name, folderName }) => {
    const key = name.toLocaleLowerCase();
    if (!duplicates.has(key)) return undefined;
    if (!folderName) return 'Sem pasta';
    return looseNames.has(key) ? `Pasta ${folderName}` : folderName;
  });
}

export const MAX_NAME_LENGTH = 80;

export function hasName(items: { id: string; name: string }[], name: string, exceptId?: string) {
  const key = name.toLocaleLowerCase();
  return items.some(item => item.id !== exceptId && item.name.toLocaleLowerCase() === key);
}

// Rows are not capped: a saved layout taller than the grid keeps its height (see the engine README).
function validPanels(panels: DashboardPanel[]) {
  const ids = new Set<string>();
  const cell = (value: number, min: number) => Number.isSafeInteger(value) && value >= min;
  return Array.isArray(panels) && panels.every(panel => {
    if (!panel || typeof panel.id !== 'string' || !panel.id || ids.has(panel.id) || typeof panel.kind !== 'string' || !panel.kind) return false;
    ids.add(panel.id);
    return (panel.kind === 'separator' ? panel.overlay === true &&
      (panel.separatorOrientation === undefined || panel.separatorOrientation === 'horizontal' || panel.separatorOrientation === 'vertical') &&
      (panel.separatorBetween === undefined || typeof panel.separatorBetween === 'string')
      : panel.overlay === undefined && panel.separatorOrientation === undefined && panel.separatorBetween === undefined) &&
      (panel.size === undefined || PANEL_SIZES.includes(panel.size)) &&
      (panel.chartSettings === undefined || panel.kind === 'chart' && validChartSettings(panel.chartSettings)) &&
      (panel.chartView === undefined || panel.kind === 'chart' && validChartViews(panel.chartView)) &&
      (panel.watchlistSidebarSize === undefined || panel.kind === 'watchlist' && PANEL_SIZES.includes(panel.watchlistSidebarSize)) &&
      (panel.color === undefined || WATCH_FLAG_IDS.includes(panel.color)) &&
      (panel.large === undefined || panel.large === true) && (panel.title === undefined || (typeof panel.title === 'string' && validName(panel.title))) &&
      cell(panel.x, 0) && cell(panel.y, 0) && cell(panel.w, 1) && cell(panel.h, 1) && panel.x + panel.w <= DEFAULT_GRID.columns;
  });
}

function validCatalogEntry(app: CatalogEntry) {
  return app && (app.source === undefined || typeof app.source === 'string' && app.source.length <= 10000) && typeof app.kind === 'string' && app.kind.startsWith('custom:') && app.kind.length > 'custom:'.length &&
    typeof app.name === 'string' && validName(app.name) && APP_SECTIONS.includes(app.section);
}

function validCatalogPreferences(preferences: CatalogPreferences, apps: CatalogEntry[]) {
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return false;
  const { closed, favorites, sections, order } = preferences;
  const kinds = new Set([...APP_CATALOG, ...apps].map(app => app.kind));
  return (closed === undefined || (Array.isArray(closed) && closed.every(section => CATALOG_SECTIONS.includes(section)))) &&
    (favorites === undefined || (Array.isArray(favorites) && favorites.every(kind => kinds.has(kind)) &&
      new Set(favorites).size === favorites.length)) &&
    (sections === undefined || (sections !== null && typeof sections === 'object' && !Array.isArray(sections) &&
      Object.entries(sections).every(([kind, section]) => kinds.has(kind) && section !== undefined && APP_SECTIONS.includes(section)))) &&
    (order === undefined || (order !== null && typeof order === 'object' && !Array.isArray(order) &&
      Object.entries(order).every(([section, items]) => CATALOG_SECTIONS.includes(section as CatalogSection) &&
        Array.isArray(items) && items.every(kind => kinds.has(kind)) && new Set(items).size === items.length)));
}

function validName(name: string) {
  return name.trim().length > 0 && name.length <= MAX_NAME_LENGTH;
}

function identityExists(state: Workspace, id: string) {
  return state.folders.some(folder => folder.id === id) || hasDashboardId(state, id);
}

function hasDashboardId(state: Pick<Workspace, 'looseDashboards' | 'folders'>, id: string) {
  return state.looseDashboards.some(item => item.id === id) || state.folders.some(folder => folder.dashboards.some(item => item.id === id));
}

function dashboardGroup(state: Workspace, folderId: string | null) {
  return folderId === null ? state.looseDashboards : state.folders.find(folder => folder.id === folderId)?.dashboards;
}

function updateDashboards(state: Workspace, folderId: string | null, dashboards: Dashboard[]): Workspace {
  if (folderId === null) return { ...state, looseDashboards: dashboards };
  return { ...state, folders: state.folders.map(folder => folder.id === folderId ? { ...folder, dashboards } : folder) };
}

function dashboardWithoutFolder(dashboard: Dashboard): Dashboard {
  const { generalBookmark, generalBookmarkOrder, bookmarkOrder: _, ...item } = dashboard;
  const loose = { ...item, bookmarked: generalBookmark === true };
  return loose.bookmarked && generalBookmarkOrder !== undefined ? { ...loose, bookmarkOrder: generalBookmarkOrder } : loose;
}

function releaseFolderDashboards(looseDashboards: Dashboard[], folderDashboards: Dashboard[]) {
  const names = new Set([...looseDashboards, ...folderDashboards].map(item => item.name.toLocaleLowerCase()));
  const looseNames = new Set(looseDashboards.map(item => item.name.toLocaleLowerCase()));
  return folderDashboards.map(dashboard => {
    const item = dashboardWithoutFolder(dashboard);
    if (!looseNames.has(item.name.toLocaleLowerCase())) return item;
    for (let index = 2; ; index++) {
      const suffix = ` (${index})`;
      const name = item.name.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
      if (names.has(name.toLocaleLowerCase())) continue;
      names.add(name.toLocaleLowerCase());
      return { ...item, name };
    }
  });
}

export function workspaceReducer(state: Workspace, action: Action): Workspace {
  switch (action.type) {
    case 'batch-dashboards': return action.actions.reduce(workspaceReducer, state);
    case 'open-settings':
      return state.settingsSection === action.section ? state : { ...state, settingsSection: action.section };
    case 'reset-view':
      return { ...closeSettings(state), activeFolderId: null, activeDashboardId: HOME_DASHBOARD_ID };
    case 'update-appearance': {
      const appearance = { ...(state.appearance ?? defaultAppearance), ...action.changes };
      return validAppearance(appearance) ? { ...state, appearance } : state;
    }
    case 'set-dashboard-themes': {
      const { ids, theme } = action;
      if (theme !== undefined && !isTheme(theme)) return state;
      const selected = new Set(ids);
      if (!allDashboards(state).some(item => selected.has(item.id) && item.theme !== theme)) return state;
      const setTheme = (item: Dashboard) => selected.has(item.id) && item.theme !== theme ? { ...item, theme } : item;
      return { ...state, looseDashboards: state.looseDashboards.map(setTheme), folders: state.folders.map(folder => ({
        ...folder, dashboards: folder.dashboards.map(setTheme),
      })) };
    }
    case 'update-profile': {
      const profile = { ...state.profile, ...action.changes };
      if (profile.photo === undefined) delete profile.photo;
      return validProfile(profile) ? { ...state, profile } : state;
    }
    case 'add-support-message': {
      const { channel, message } = action;
      if (!isSupportChannel(channel) || !validSupportMessage(message)) return state;
      const history = state.supportHistory?.[channel] ?? [];
      if (history.some(item => item.id === message.id)) return state;
      return { ...state, supportHistory: { ...state.supportHistory, [channel]: [...history, message] } };
    }
    case 'update-chart-library': {
      const current = withDefaultActions(state.chartLibrary ?? DEFAULT_CHART_LIBRARY);
      const chartLibrary = action.update(current);
      return chartLibrary === current || !validChartLibrary(chartLibrary) ? state : { ...state, chartLibrary };
    }
    case 'add-asset-alert': {
      const alerts = state.assetAlerts ?? [];
      if (!validAssetAlert(action.alert) || alerts.some(alert => alert.id === action.alert.id)) return state;
      return { ...state, assetAlerts: [...alerts, action.alert] };
    }
    case 'set-toolbar-widgets': {
      const toolbarWidgets = { ...(state.toolbarWidgets ?? DEFAULT_WIDGETS), ...action.changes };
      return validWidgetPreferences(toolbarWidgets) ? { ...state, toolbarWidgets } : state;
    }
    case 'toggle-favorite-flag': {
      if (!WATCH_FLAG_IDS.includes(action.flag)) return state;
      const favorites = state.favoriteFlags ?? DEFAULT_FLAG_FAVORITES;
      return { ...state, favoriteFlags: favorites.includes(action.flag)
        ? favorites.filter(flag => flag !== action.flag)
        : [...favorites, action.flag] };
    }
    case 'set-dashboard-preference': {
      const { id, folderId, key, value, scope } = action;
      if (!validDashboardPreferences({ [key]: value })) return state;
      if (scope === 'page') {
        const dashboards = dashboardGroup(state, folderId);
        if (!dashboards?.some(dashboard => dashboard.id === id)) return state;
        return updateDashboards(state, folderId, dashboards.map(dashboard => dashboard.id === id
          ? { ...dashboard, preferences: { ...dashboard.preferences, [key]: value } }
          : dashboard));
      }

      const clearOverride = (dashboard: Dashboard) => {
        if (dashboard.preferences?.[key] === undefined) return dashboard;
        const { [key]: _, ...otherPreferences } = dashboard.preferences;
        return { ...dashboard, preferences: Object.keys(otherPreferences).length ? otherPreferences : undefined };
      };
      return {
        ...state,
        dashboardDefaults: { ...state.dashboardDefaults, [key]: value },
        looseDashboards: state.looseDashboards.map(clearOverride),
        folders: state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(clearOverride) })),
      };
    }
    case 'edit-catalog-app': {
      const { app } = action;
      const saved = state.catalogApps ?? [];
      if (!validCatalogEntry(app) || !saved.some(item => item.kind === app.kind) ||
        [...APP_CATALOG, ...saved].some(item => item.kind !== app.kind && item.name.toLowerCase() === app.name.toLowerCase())) return state;
      return { ...state, catalogApps: saved.map(item => item.kind === app.kind ? app : item) };
    }
    case 'create-catalog-app': {
      const app = { ...action.app, name: action.app.name.trim() };
      const saved = state.catalogApps ?? [];
      const duplicate = [...APP_CATALOG, ...saved].some(item =>
        item.kind === app.kind || item.name.toLocaleLowerCase() === app.name.toLocaleLowerCase());
      return duplicate || !validCatalogEntry(app) ? state : { ...state, catalogApps: [...saved, app] };
    }
    case 'set-catalog-section': {
      if (!CATALOG_SECTIONS.includes(action.section)) return state;
      const preferences = state.catalogPreferences ?? {};
      const closed = preferences.closed ?? [];
      if (action.expanded === !closed.includes(action.section)) return state;
      return {
        ...state,
        catalogPreferences: {
          ...preferences,
          closed: action.expanded ? closed.filter(section => section !== action.section) : [...closed, action.section],
        },
      };
    }
    case 'move-catalog-app': {
      const { kind, from, to, insertion } = action;
      if (!CATALOG_SECTIONS.includes(to) || (from === to && !insertion)) return state;
      const apps = [...APP_CATALOG, ...(state.catalogApps ?? [])];
      const app = apps.find(item => item.kind === kind);
      if (!app) return state;
      const preferences = state.catalogPreferences ?? {};
      const favorites = preferences.favorites ?? [];
      const currentSection = preferences.sections?.[kind] ?? app.section;
      if (from === 'FAVORITES' ? !favorites.includes(kind) : from !== currentSection) return state;
      let next = preferences;
      if (from !== to) {
        if (to === 'FAVORITES') {
          if (favorites.includes(kind)) return state;
          next = { ...preferences, favorites: [...favorites, kind] };
        } else {
          const sections = { ...preferences.sections };
          if (to === app.section) delete sections[kind];
          else sections[kind] = to;
          next = { ...preferences, sections, favorites: from === 'FAVORITES' ? favorites.filter(item => item !== kind) : favorites };
        }
      }

      if (insertion) {
        const order = catalogSectionApps(apps, to, next).map(entry => entry.kind).filter(item => item !== kind);
        const index = order.indexOf(insertion.kind);
        if (index === -1) return state;
        order.splice(index + (insertion.side === 'after' ? 1 : 0), 0, kind);
        next = { ...next, order: { ...next.order, [to]: order } };
      }
      return { ...state, catalogPreferences: next };
    }
    case 'delete-catalog-app': {
      const { kind } = action;
      const apps = state.catalogApps;
      if (!apps?.some(app => app.kind === kind)) return state;
      function removePanels(dashboard: Dashboard): Dashboard {
        if (!dashboard.panels?.some(panel => panel.kind === kind)) return dashboard;
        return { ...dashboard, panels: dashboard.panels.filter(panel => panel.kind !== kind) };
      }
      return {
        ...state,
        catalogApps: apps.filter(app => app.kind !== kind),
        ...(state.catalogPreferences && {
          catalogPreferences: {
            ...state.catalogPreferences,
            favorites: state.catalogPreferences.favorites?.filter(item => item !== kind),
            sections: Object.fromEntries(Object.entries(state.catalogPreferences.sections ?? {}).filter(([item]) => item !== kind)),
            order: Object.fromEntries(Object.entries(state.catalogPreferences.order ?? {}).map(([section, items]) =>
              [section, items.filter(item => item !== kind)])),
          },
        }),
        looseDashboards: state.looseDashboards.map(removePanels),
        folders: state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(removePanels) })),
      };
    }
    case 'add-topbar-divider': {
      const { divider } = action;
      if (divider.dashboardId === null) return state.brandDivider === false ? { ...state, brandDivider: true } : state;
      const dividers = state.topbarDividers ?? [];
      if (!hasDashboardId(state, divider.dashboardId)) return state;
      if (dividers.some(item => sameDivider(item, divider))) return state;
      return { ...state, topbarDividers: [...dividers, divider] };
    }
    case 'remove-topbar-divider':
    case 'set-topbar-divider-shape': {
      const matches = (item: TopbarDivider) => action.dividers.some(divider => sameDivider(item, divider));
      const includesBrand = state.brandDivider !== false && matches(BRAND_DIVIDER);
      if (action.type === 'remove-topbar-divider') {
        const updated = removeDividers(state, matches);
        return includesBrand ? { ...updated, brandDivider: false } : updated;
      }

      const { shape } = action;
      const brandChanged = includesBrand && (state.brandDividerShape ?? 'line') !== shape;
      const tabsChanged = state.topbarDividers?.some(item => matches(item) && (item.shape ?? 'line') !== shape);
      if (!brandChanged && !tabsChanged) return state;
      return {
        ...state,
        ...(brandChanged ? { brandDividerShape: shape } : {}),
        ...(tabsChanged ? { topbarDividers: state.topbarDividers?.map(item => matches(item) ? { ...item, shape } : item) } : {}),
      };
    }
    case 'select-folder': {
      if (action.id !== null && !state.folders.some(item => item.id === action.id)) return state;
      const activeFolderId = state.activeFolderId === action.id ? null : action.id;
      if (state.activeFolderId === activeFolderId) return state;
      return { ...state, activeFolderId };
    }
    case 'select-dashboard': {
      const dashboard = allDashboards(state).find(item => item.id === action.id);
      if (!dashboard) return state;
      const activeFolderId = state.activeFolderId === dashboard.folderId ? state.activeFolderId : null;
      if (!state.settingsSection && state.activeFolderId === activeFolderId && state.activeDashboardId === action.id) return state;
      return { ...closeSettings(state), activeFolderId, activeDashboardId: action.id };
    }
    case 'create-folder': {
      const name = action.name.trim();
      if (!validName(name) || hasName(state.folders, name) || identityExists(state, action.id)) return state;
      return { ...state, folders: [...state.folders, { id: action.id, name, dashboards: [] }], activeFolderId: action.id };
    }
    case 'rename-folder': {
      const folder = state.folders.find(item => item.id === action.id);
      if (!folder || isFixedFolder(folder)) return state;
      const name = action.name.trim();
      if (!validName(name) || hasName(state.folders, name, action.id)) return state;
      return { ...state, folders: state.folders.map(folder => folder.id === action.id ? { ...folder, name } : folder) };
    }
    case 'delete-folder': {
      const folder = state.folders.find(item => item.id === action.id);
      if (!folder || isFixedFolder(folder)) return state;
      return {
        ...state,
        folders: state.folders.filter(item => item.id !== action.id),
        looseDashboards: [...state.looseDashboards, ...releaseFolderDashboards(state.looseDashboards, folder.dashboards)],
        activeFolderId: state.activeFolderId === action.id ? null : state.activeFolderId,
      };
    }
    case 'create-dashboard': {
      const dashboards = dashboardGroup(state, action.folderId);
      const name = action.name.trim();
      if (!dashboards || !validName(name) || hasName(dashboards, name) || identityExists(state, action.id)) return state;
      const updated = updateDashboards(state, action.folderId, [...dashboards, { id: action.id, name, bookmarked: false }]);
      return { ...closeSettings(updated), activeDashboardId: action.id };
    }
    case 'set-dashboard-ticker':
    case 'copy-dashboard':
    case 'set-dashboard-flag':
    case 'toggle-dashboard':
    case 'toggle-dashboard-separator':
    case 'rename-dashboard':
    case 'move-dashboard':
    case 'delete-dashboard':
    case 'update-market-data':
    case 'update-chart-settings':
    case 'set-chart-view':
    case 'apply-chart-appearance':
    case 'set-chart-sync':
    case 'set-watchlist-size':
    case 'set-panel-color':
    case 'resize-joined-divider':
    case 'set-dashboard-panels': {
      const dashboards = dashboardGroup(state, action.folderId);
      const dashboard = dashboards?.find(item => item.id === action.id);
      if (!dashboards || !dashboard) return state;
      const replace = (item: Dashboard) => updateDashboards(state, action.folderId, dashboards.map(candidate => candidate.id === item.id ? item : candidate));

      if (action.type === 'set-dashboard-ticker') {
        const ticker = { enabled: false, ...dashboard.ticker, ...action.changes };
        return validTickerSettings(ticker) ? replace({ ...dashboard, ticker }) : state;
      }
      if (action.type === 'copy-dashboard') {
        const destination = dashboardGroup(state, action.destinationId);
        if (!destination || !action.copyId || identityExists(state, action.copyId)) return state;
        let name = dashboard.name;
        for (let index = 1; hasName(destination, name); index++) {
          const suffix = index === 1 ? ' (copy)' : ' (copy ' + index + ')';
          name = dashboard.name.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
        }
        const { bookmarkOrder, generalBookmark, generalBookmarkOrder, ...source } = dashboard;
        const ticker = source.ticker && { ...source.ticker, source: source.ticker.source?.dashboardId === dashboard.id
          ? { ...source.ticker.source, dashboardId: action.copyId } : source.ticker.source };
        const copy = { ...source, name, ticker, id: action.copyId, bookmarked: false };
        return updateDashboards(state, action.destinationId, [...destination, copy]);
      }
      if (action.type === 'set-dashboard-flag') {
        if (action.flag !== undefined && !WATCH_FLAG_IDS.includes(action.flag)) return state;
        return replace({ ...dashboard, flag: action.flag });
      }
      if (action.type === 'toggle-dashboard') {
        if (action.scope === 'folder' && action.folderId === null) return state;
        const { flag, order } = dashboardPinFields(action.folderId, action.scope, dashboard.id);
        if (dashboard[flag]) {
          const { [order]: _, ...item } = dashboard;
          return replace({ ...item, [flag]: false });
        }
        return replace({ ...dashboard, [flag]: true, [order]: nextPinOrder(state) });
      }
      if (action.type === 'update-market-data') {
        const current = dashboard.marketData ?? DEFAULT_MARKET;
        const marketData = action.update(current);
        return marketData === current || !validMarketData(marketData) ? state :
          replace({ ...dashboard, marketData });
      }
      if (action.type === 'set-chart-view') {
        const panel = dashboard.panels?.find(item => item.id === action.panelId && item.kind === 'chart');
        const { view } = action;
        if (!panel || !validChartView(view)) return state;
        const saved = panel.chartView?.[view.interval];
        if (saved && (Object.keys(view) as (keyof SavedChartView)[]).every(key => saved[key] === view[key])) return state;
        return replace({ ...dashboard, panels: dashboard.panels!.map(item => item === panel ?
          { ...panel, chartView: { ...panel.chartView, [view.interval]: view } } : item) });
      }
      if (action.type === 'update-chart-settings' || action.type === 'apply-chart-appearance' || action.type === 'set-chart-sync') {
        const panel = dashboard.panels?.find(item => item.id === action.panelId && item.kind === 'chart');
        const panels = dashboard.panels;
        if (!panels || !panel) return state;
        const current = panel.chartSettings ?? DEFAULT_CHART;
        if (action.type === 'apply-chart-appearance') {
          // Sem secao, copia a aparencia inteira; com secao, so os campos dela, como o Apply do Lab.
          const section = action.section;
          if (section !== undefined && !isApplySection(section)) return state;
          return replace({ ...dashboard, panels: panels.map(item => {
            if (item === panel || item.kind !== 'chart') return item;
            const settings = item.chartSettings ?? DEFAULT_CHART;
            const appearance = section ? copyAppearanceSection(settings.appearance, current.appearance, section) : current.appearance;
            return { ...item, chartSettings: { ...settings, appearance } };
          }) });
        }
        if (action.type === 'set-chart-sync') {
          if (!SYNC_FIELDS.some(([key]) => key === action.key)) return state;
          const chartSync = { ...dashboard.chartSync, [action.key]: action.enabled };
          const setting = action.key === 'interval' ? 'timeframe' : action.key === 'type' ? 'type' : undefined;
          const shared = action.enabled && action.key === 'drawings' ? {
            drawingBook: mergeDrawingBooks([...panels.filter(item => item.kind === 'chart' && item !== panel)
              .map(item => item.chartSettings?.drawingBook), current.drawingBook]),
          } : action.enabled && setting ? { [setting]: current[setting] } : null;
          return replace({ ...dashboard, chartSync, panels: shared ? panels.map(item =>
            item.kind !== 'chart' ? item : { ...item, chartSettings: { ...(item.chartSettings ?? DEFAULT_CHART), ...shared } }) : panels });
        }
        const chartSettings = action.update(current);
        if (action.symbol !== undefined && !validTicker(action.symbol) || !validChartSettings(chartSettings)) return state;
        const market = dashboard.marketData ?? DEFAULT_MARKET;
        const nextDashboard = action.symbol && action.symbol !== market.symbol ?
          { ...dashboard, marketData: { ...market, symbol: action.symbol } } : dashboard;
        if (chartSettings === current && nextDashboard === dashboard) return state;
        const syncTimeframe = dashboard.chartSync?.interval && chartSettings.timeframe !== current.timeframe;
        const syncType = dashboard.chartSync?.type && chartSettings.type !== current.type;
        const syncDrawings = dashboard.chartSync?.drawings && chartSettings.drawingBook !== current.drawingBook;
        return replace({ ...nextDashboard, panels: (nextDashboard.panels ?? panels).map(item => {
          if (item.id === panel.id) return { ...item, chartSettings };
          if (item.kind !== 'chart' || !syncTimeframe && !syncType && !syncDrawings) return item;
          const previous = item.chartSettings ?? DEFAULT_CHART;
          return { ...item, chartSettings: { ...previous, timeframe: syncTimeframe ? chartSettings.timeframe : previous.timeframe,
            type: syncType ? chartSettings.type : previous.type,
            drawingBook: syncDrawings ? chartSettings.drawingBook : previous.drawingBook } };
        }) });
      }
      if (action.type === 'set-watchlist-size') {
        const panels = dashboard.panels;
        if (!panels || !PANEL_SIZES.includes(action.size)) return state;
        const panel = panels.find(item => item.id === action.panelId && item.kind === 'watchlist');
        if (!panel) return state;
        const previousSize = panel.size ?? (panel.large ? 'large' : 'normal');
        const next = action.part === 'sidebar' ? { ...panel, watchlistSidebarSize: action.size }
          : { ...panel, size: action.size, large: undefined, watchlistSidebarSize: panel.watchlistSidebarSize ?? previousSize };
        return replace({ ...dashboard, panels: panels.map(item => item === panel ? next : item) });
      }
      if (action.type === 'set-panel-color') {
        if (!WATCH_FLAG_IDS.includes(action.color)) return state;
        const panels = dashboard.panels;
        const panel = panels?.find(item => item.id === action.panelId);
        if (!panels || !panel) return state;
        const effective = panel.color ?? DEFAULT_LINK_COLOR;
        if (effective === action.color) return state;
        // Semeia o símbolo do novo grupo com o que o painel já mostra, para a cor nova não abrir vazia.
        const market = dashboard.marketData ?? DEFAULT_MARKET;
        const currentSymbol = effective === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[effective];
        let marketData = dashboard.marketData;
        if (currentSymbol && action.color !== DEFAULT_LINK_COLOR && market.linkSymbols?.[action.color] === undefined) {
          marketData = { ...market, linkSymbols: { ...market.linkSymbols, [action.color]: currentSymbol } };
        }
        const nextPanel = action.color === DEFAULT_LINK_COLOR
          ? (() => { const { color: _removed, ...rest } = panel; return rest; })()
          : { ...panel, color: action.color };
        return replace({ ...dashboard, marketData, panels: panels.map(item => item === panel ? nextPanel : item) });
      }
      if (action.type === 'resize-joined-divider') {
        const panels = dashboard.panels;
        if (!panels || !dashboardPreferences(state, dashboard).joined) return state;
        const dividers = joinedDividers(panels);
        const divider = dividers.find(item => item.id === action.dividerId && item.position === action.position);
        if (!divider) return state;
        const next = resizeJoinedDivider(panels, dividers, divider, action.delta);
        return next === panels || !validPanels(next) ? state : replace({ ...dashboard, panels: next });
      }
      if (action.type === 'set-dashboard-panels') {
        if (!validPanels(action.panels)) return state;
        const currentPanels = dashboard.panels ?? [];
        const savedPanels = new Map(currentPanels.map(panel => [panel.id, panel]));
        const joined = dashboardPreferences(state, dashboard).joined;
        const geometry = (panels: DashboardPanel[]) => panels.filter(panel => !panel.overlay)
          .map(({ id, kind, x, y, w, h }) => [id, kind, x, y, w, h]);
        if (joined && (action.presentation || JSON.stringify(geometry(action.panels)) !== JSON.stringify(geometry(currentPanels)))) return state;
        if (action.panels.some(panel => {
          const saved = savedPanels.get(panel.id);
          return saved && panel.kind !== saved.kind;
        })) return state;
        const sync = dashboard.chartSync;
        const source = dashboard.panels?.find(panel => panel.kind === 'chart');
        const sourceSettings = source?.chartSettings ?? DEFAULT_CHART;
        const inherited = source && (sync?.interval || sync?.type || sync?.drawings) ? { ...DEFAULT_CHART,
          timeframe: sync.interval ? sourceSettings.timeframe : DEFAULT_CHART.timeframe,
          type: sync.type ? sourceSettings.type : DEFAULT_CHART.type,
          drawingBook: sync.drawings ? sourceSettings.drawingBook : undefined,
        } : undefined;
        const panels = action.panels.filter(panel =>
          !panel.kind.startsWith('custom:') || state.catalogApps?.some(app => app.kind === panel.kind)).map(panel => {
          const saved = savedPanels.get(panel.id);
          if (!saved) {
            const { chartView: _, chartSettings: __, ...rest } = panel;
            return panel.kind === 'chart' && inherited ? { ...rest, chartSettings: inherited } : rest;
          }
          if (joined && !panel.overlay) return saved;
          // Layout gestures carry a snapshot of the grid. Keep the latest non-layout settings by panel ID.
          const { x, y, w, h } = panel;
          const layout = { ...saved, x, y, w, h };
          if (panel.kind === 'separator') return { ...layout, separatorOrientation: panel.separatorOrientation, separatorBetween: panel.separatorBetween };
          const edit = action.presentation;
          if (edit?.panelId !== saved.id) return layout;
          if ('size' in edit && saved.kind !== 'watchlist' && PANEL_SIZES.includes(edit.size)) {
            const { large: _, ...rest } = layout;
            return { ...rest, size: edit.size };
          }
          if ('title' in edit && saved.kind !== 'chart' && (edit.title === '' || validName(edit.title))) {
            const { title: _, ...rest } = layout;
            return edit.title ? { ...rest, title: edit.title } : rest;
          }
          return layout;
        });
        return validPanels(panels) ? replace({ ...dashboard, panels }) : state;
      }
      if (isFixedDashboard(dashboard.id)) return state;
      if (action.type === 'toggle-dashboard-separator') {
        return replace({ ...dashboard, separatorAfter: !dashboard.separatorAfter });
      }
      if (action.type === 'rename-dashboard') {
        const name = action.name.trim();
        if (!validName(name) || hasName(dashboards, name, dashboard.id)) return state;
        return replace({ ...dashboard, name });
      }

      const remaining = dashboards.filter(item => item.id !== dashboard.id);
      if (action.type === 'move-dashboard') {
        const destination = dashboardGroup(state, action.destinationId);
        if (!destination || action.destinationId === action.folderId || hasName(destination, dashboard.name)) return state;
        let moved = dashboard;
        if (action.destinationId === null) moved = dashboardWithoutFolder(dashboard);
        else if (action.folderId === null) {
          const { bookmarkOrder, ...item } = dashboard;
          moved = { ...item, generalBookmark: dashboard.bookmarked, bookmarked: false };
          if (dashboard.bookmarked && bookmarkOrder !== undefined) moved.generalBookmarkOrder = bookmarkOrder;
        } else if (dashboard.bookmarked) {
          moved = { ...dashboard, bookmarkOrder: nextPinOrder(state) };
        }
        const sourceUpdated = updateDashboards(state, action.folderId, remaining);
        return updateDashboards(sourceUpdated, action.destinationId, [...destination, moved]);
      }

      const withoutDividers = removeDividers(state, item => item.dashboardId === dashboard.id);
      const updated = updateDashboards(withoutDividers, action.folderId, remaining);
      return state.activeDashboardId === dashboard.id ? { ...updated, activeDashboardId: null } : updated;
    }
  }
}

type LegacyWorkspace = {
  version: 1;
  folders: Folder[];
  looseDashboards?: Dashboard[];
  activeFolderId: string | null;
  view: { kind: 'standard' | 'folder' | 'dashboard'; id: string };
  topbarDividers?: { tab: { kind: 'standard' | 'dashboard'; id: string }; side: TopbarDivider['side'] }[];
};

type PreviousWorkspace = Omit<Workspace, 'version'> & { version: 2 | 3 };

function upgradeLegacyWorkspace(saved: LegacyWorkspace): PreviousWorkspace | null {
  const { view, activeFolderId } = saved;
  if (!view || (view.kind !== 'dashboard' && view.kind !== 'standard' && view.kind !== 'folder')) return null;
  if (view.kind === 'folder' && (view.id !== activeFolderId || !saved.folders.some(folder => folder.id === view.id))) return null;
  if (view.kind === 'standard' && view.id !== 'home' && view.id !== 'markets') return null;

  const topbarDividers = saved.topbarDividers?.map(({ tab, side }) => ({
    dashboardId: tab.kind === 'standard' ? classicDashboardId(tab.id) : tab.id,
    side,
  }));
  return {
    version: 2,
    folders: [...saved.folders, {
      id: CLASSIC_FOLDER_ID,
      name: CLASSIC_FOLDER_NAME,
      dashboards: classicDashboards.map(name => ({ id: classicDashboardId(name), name, bookmarked: false })),
    }],
    looseDashboards: saved.looseDashboards === undefined ? [] : saved.looseDashboards,
    activeFolderId,
    activeDashboardId: view.kind === 'dashboard' ? view.id : null,
    ...(topbarDividers === undefined ? {} : { topbarDividers }),
  };
}

function upgradeClassicWorkspace(state: PreviousWorkspace, classic: Folder): PreviousWorkspace {
  const folders = state.folders.filter(folder => folder.id !== CLASSIC_FOLDER_ID);
  const builtInFolders = fixedFolders.filter(folder => folder !== homeFolder).map(({ id, name }): Folder => {
    const previousName = id === marketsFolder.id ? 'Gráfico' : name;
    const existing = folders.find(folder => folder.name.toLocaleLowerCase() === previousName.toLocaleLowerCase());
    return existing ? { ...existing, name: previousName } : { id, name: previousName, dashboards: [] };
  });
  const previousHome = classic.dashboards.find(item => isFixedDashboard(item.id));
  const home = previousHome ? { ...dashboardWithoutFolder(previousHome), name: 'Home' } : homeDashboard();
  const classicIds = new Set(classicDashboards.map(classicDashboardId));
  const customDashboards = classic.dashboards.filter(item => !classicIds.has(item.id));
  const removedIds = new Set([...classicIds].filter(id => !isFixedDashboard(id)));
  return {
    ...state,
    version: 3,
    folders: [...builtInFolders, ...folders.filter(folder => !builtInFolders.some(item => item.id === folder.id))],
    looseDashboards: [home, ...state.looseDashboards, ...releaseFolderDashboards([home, ...state.looseDashboards], customDashboards)],
    activeFolderId: state.activeFolderId === CLASSIC_FOLDER_ID ? null : state.activeFolderId,
    activeDashboardId: state.activeDashboardId !== null && removedIds.has(state.activeDashboardId) ? null : state.activeDashboardId,
    ...(state.topbarDividers && { topbarDividers: state.topbarDividers.filter(divider => !removedIds.has(divider.dashboardId)) }),
  };
}

function renameChartFolder(state: PreviousWorkspace): Workspace {
  const folders = state.folders.map(folder => {
    if (folder.name === 'Gráfico') return { ...folder, name: marketsFolder.name };
    if (folder.name.toLocaleLowerCase() !== marketsFolder.name.toLocaleLowerCase()) return folder;
    // Preserve a custom folder with the same name, including its dashboards and saved references.
    let suffix = 2;
    let name = `${marketsFolder.name} (${suffix})`;
    while (hasName(state.folders, name)) name = `${marketsFolder.name} (${++suffix})`;
    return { ...folder, name };
  });
  return { ...state, version: 4, folders };
}

function placeHomeDashboard(workspace: Workspace): Workspace | null {
  const existing = workspace.folders.find(folder => folder.id === homeFolder.id);
  const isHome = (dashboard: Dashboard) => dashboard.id === HOME_DASHBOARD_ID && dashboard.name === homeFolder.name;
  if (existing) {
    if (existing.name !== homeFolder.name || !existing.dashboards.some(isHome)) return null;
    return { ...workspace, folders: [existing, ...workspace.folders.filter(folder => folder !== existing)] };
  }
  const dashboard = workspace.looseDashboards.find(isHome);
  if (!dashboard || hasDashboardId(workspace, homeFolder.id)) return null;
  const folders = workspace.folders.map(folder => {
    if (folder.name.toLocaleLowerCase() !== homeFolder.name.toLocaleLowerCase()) return folder;
    let suffix = 2;
    let name = homeFolder.name + ' (' + suffix + ')';
    while (hasName(workspace.folders, name)) name = homeFolder.name + ' (' + (++suffix) + ')';
    return { ...folder, name };
  });
  return { ...workspace, folders: [{ ...homeFolder, dashboards: [dashboard] }, ...folders],
    looseDashboards: workspace.looseDashboards.filter(item => item !== dashboard) };
}

// Validate persisted data before it can become navigation state.
export function parseWorkspace(value: string): Workspace | null {
  try {
    const saved = JSON.parse(value) as Workspace | PreviousWorkspace | LegacyWorkspace | null;
    if (!Array.isArray(saved?.folders)) return null;
    const state = saved.version === 1 ? upgradeLegacyWorkspace(saved) : saved;
    if (state?.version !== 2 && state?.version !== 3 && state?.version !== 4) return null;
    const ids = new Set<string>();
    const validIdentity = (item: { id: string; name: string }) => {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.name !== 'string' || !validName(item.name)) return false;
      ids.add(item.id);
      return true;
    };
    const validOrder = (order?: number) => order === undefined || (Number.isSafeInteger(order) && order > 0);
    const validDashboardMarket = (item: Dashboard) => {
      if (item.marketData === undefined) return true;
      const marketData = restoreWatchColumns(item.marketData);
      if (!validMarketData(marketData)) return false;
      item.marketData = marketData;
      return true;
    };
    const validDashboards = (items: Dashboard[]) => Array.isArray(items) && items.every(item =>
      validIdentity(item) && typeof item.bookmarked === 'boolean' &&
      validOrder(item.bookmarkOrder) && validOrder(item.generalBookmarkOrder) &&
      (item.generalBookmark === undefined || typeof item.generalBookmark === 'boolean') &&
      (item.separatorAfter === undefined || typeof item.separatorAfter === 'boolean') &&
      (item.panels === undefined || validPanels(item.panels)) &&
      (item.preferences === undefined || validDashboardPreferences(item.preferences)) &&
      validChartSync(item.chartSync) &&
      (item.flag === undefined || WATCH_FLAG_IDS.includes(item.flag)) &&
      (item.theme === undefined || isTheme(item.theme)) && (item.ticker === undefined || validTickerSettings(item.ticker)) &&
      validDashboardMarket(item),
    );
    if (state.favoriteFlags !== undefined && (!Array.isArray(state.favoriteFlags) ||
      state.favoriteFlags.length !== new Set(state.favoriteFlags).size ||
      !state.favoriteFlags.every(flag => WATCH_FLAG_IDS.includes(flag)))) return null;
    if (state.chartLibrary !== undefined && !validChartLibrary(state.chartLibrary)) return null;
    if (state.dashboardDefaults !== undefined && !validDashboardPreferences(state.dashboardDefaults)) return null;
    if (state.catalogApps !== undefined &&
      (!Array.isArray(state.catalogApps) || !state.catalogApps.every(validCatalogEntry) ||
        new Set(state.catalogApps.map(app => app.kind)).size !== state.catalogApps.length)) return null;
    if (state.catalogPreferences !== undefined &&
      !validCatalogPreferences(state.catalogPreferences, state.catalogApps ?? [])) return null;
    if (!validDashboards(state.looseDashboards)) return null;
    for (const folder of state.folders) {
      if (!validIdentity(folder) || !validDashboards(folder.dashboards)) return null;
    }
    if (state.assetAlerts !== undefined && (!Array.isArray(state.assetAlerts) || !state.assetAlerts.every(validAssetAlert) ||
      new Set(state.assetAlerts.map(alert => alert.id)).size !== state.assetAlerts.length)) return null;
    if (state.appearance !== undefined) {
      if (!validAppearance(state.appearance)) return null;
      const { theme, scale } = state.appearance;
      state.appearance = { theme, scale };
    }
    if (state.profile !== undefined && !validProfile(state.profile)) return null;
    if (state.supportHistory !== undefined && !validSupportHistory(state.supportHistory)) return null;
    const savedSection: unknown = state.settingsSection;
    if (savedSection === 'themes') delete state.settingsSection;
    else if (savedSection !== undefined && !isSettingsPageId(savedSection) && !isAppPage(savedSection)) return null;
    if (state.toolbarWidgets !== undefined && !validWidgetPreferences(state.toolbarWidgets)) return null;
    if (state.brandDivider !== undefined && typeof state.brandDivider !== 'boolean') return null;
    const validShape = (shape?: DividerShape) => shape === undefined || shape === 'line' || shape === 'dot';
    if (!validShape(state.brandDividerShape)) return null;
    if (state.topbarDividers !== undefined && (!Array.isArray(state.topbarDividers) || !state.topbarDividers.every(divider =>
      (divider?.side === 'left' || divider?.side === 'right') && validShape(divider.shape) && hasDashboardId(state, divider.dashboardId),
    ))) return null;
    if (state.activeFolderId !== null && !state.folders.some(folder => folder.id === state.activeFolderId)) return null;
    if (state.activeDashboardId !== null && !hasDashboardId(state, state.activeDashboardId)) return null;
    const classic = state.version === 2
      ? state.folders.find(folder => folder.id === CLASSIC_FOLDER_ID && folder.name === CLASSIC_FOLDER_NAME)
      : undefined;
    if (state.version === 2 && !classic) return null;
    const restored = state.version === 4 ? state : renameChartFolder(classic ? upgradeClassicWorkspace(state, classic) : state);
    const restoreDashboard = (item: Dashboard) => {
      const marketData = item.marketData && updateLegacyMarket(item.marketData);
      let panels = item.panels;
      if (panels?.some(panel => 'symbolGroup' in panel || 'panelSymbol' in panel)) {
        panels = panels.map(panel => {
          const { symbolGroup: _group, panelSymbol: _symbol, ...rest } = panel as DashboardPanel & {
            symbolGroup?: unknown; panelSymbol?: unknown;
          };
          return rest;
        });
      }
      return marketData === item.marketData && panels === item.panels ? item : { ...item, marketData, panels };
    };
    const calendars = restored.folders.find(folder => folder.name === 'Calendars');
    const looseDashboards = calendars ? [...restored.looseDashboards, ...releaseFolderDashboards(restored.looseDashboards, calendars.dashboards)] : restored.looseDashboards;
    const workspace = placeHomeDashboard({
      ...restored,
      activeFolderId: calendars?.id === restored.activeFolderId ? null : restored.activeFolderId,
      looseDashboards: looseDashboards.map(restoreDashboard),
      folders: restored.folders.filter(folder => folder !== calendars).map(folder => ({ ...folder, dashboards: folder.dashboards.map(restoreDashboard) })),
    });
    if (!workspace ||
      !fixedFolders.every(item => workspace.folders.some(folder => folder.name === item.name))) return null;
    const markets = workspace.folders.find(folder => folder.name === marketsFolder.name)!;
    const existing = allDashboards(workspace).find(item => item.id === MARKETS_DASHBOARD_ID);
    if (existing && existing.folderId !== markets.id) return null;
    if (existing) return workspace;
    return {
      ...workspace,
      folders: workspace.folders.map(withMarketsDashboard),
    };
  } catch { return null; }
}
