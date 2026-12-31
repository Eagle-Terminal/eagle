import { validTheses } from './dashboard/theses.ts';
import type { Thesis } from './dashboard/theses.ts';
import { validStrategies, validStrategyColumns, validStrategyFolders } from './dashboard/strategies.ts';
import { validResultColumns, validResultPeriod } from './dashboard/strategyResults.ts';
import type { ResultColumn, ResultPeriod } from './dashboard/strategyResults.ts';
import type { ColumnState } from './dashboard/panelColumns.tsx';
import type { Strategy, StrategyColumn, StrategyColumnState, StrategyFolder } from './dashboard/strategies.ts';
import type { SeparatorOrientation } from './dashboard/SeparatorActions.tsx';
import { isAppPage, isSettingsPageId } from './settingsNavigation.ts';
import type { AppPage, SettingsPageId } from './settingsNavigation.ts';
import { defaultAppearance, isTheme, validAppearance, validProfile, validTickerSettings } from './appearance.ts';
import type { Appearance, Profile, Theme, TickerSettings } from './appearance.ts';
import { EMPTY_TERMINAL, terminalReducer, validAiTerminal } from './dashboard/aiTerminal.ts';
import type { AiTerminalState, TerminalCommand } from './dashboard/aiTerminal.ts';
import { isSupportChannel, validSupportHistory, validSupportMessage } from './supportHistory.ts';
import type { SupportChannel, SupportHistory, SupportMessage } from './supportHistory.ts';
import { DEFAULT_PREFERENCES, validDashboardPreferences } from './dashboard/preferences.ts';
import type { DashboardPreference, DashboardPreferences, PreferenceScope } from './dashboard/preferences.ts';
import { APP_CATALOG, APP_SECTIONS, CATALOG_SECTIONS, catalogSectionApps, MAX_PANEL_SOURCE } from './dashboard/catalog.ts';
import type { CatalogEntry, CatalogInsertion, CatalogPreferences, CatalogSection } from './dashboard/catalog.ts';
import { restoreBuilderFields } from './dashboard/workspaceCompatibility.ts';
import { accountKeys, accountMarket, accountView, migrateAccountMarket, withAccountMarket } from './dashboard/accountMarket.ts';
import type { AccountMarket } from './dashboard/accountMarket.ts';
import { copyAppearanceSection, DEFAULT_CHART, DEFAULT_CHART_LIBRARY, validChartLibrary, validChartSettings, withDefaultActions } from './chart/chartSettings.ts';
import { isApplySection } from './chart/chartAppearance.ts';
import { validChartView, validChartViews } from './chart/chartView.ts';
import type { ChartViews, SavedChartView } from './chart/chartView.ts';
import type { ApplySection } from './chart/chartAppearance.ts';
import type { ChartLibrary, ChartSettings } from './chart/chartSettings.ts';
import { SYNC_FIELDS, validChartSync } from './chart/chartSync.ts';
import type { ChartSyncKey, ChartSyncSettings } from './chart/chartSync.ts';
import { mergeDrawingBooks } from './chart/drawingStorage.ts';
import { DEFAULT_FLAG_FAVORITES, DEFAULT_LINK_COLOR, DEFAULT_MARKET, restoreWatchColumns, updateLegacyMarket, validMarketData, validTicker, WATCH_FLAG_IDS, watchlistState } from './dashboard/marketData.ts';
import { DEFAULT_WIDGETS, validWidgetPreferences } from './dashboard/widgetPreferences.ts';
import type { WidgetPreferences } from './dashboard/widgetPreferences.ts';
import type { MarketData, WatchFlag, WatchSource, WatchlistState } from './dashboard/marketData.ts';
import { addPanel, DEFAULT_GRID, newPanelPlacement } from './dashboard/engine/core.ts';
import { joinedDividers, resizeJoinedDivider } from './dashboard/engine/joinedDividers.ts';
import { validCotMarketId } from './dashboard/cotPositioning.ts';
import { validAnalystRatingsSettings } from './dashboard/analystRatings.ts';
import type { AnalystRatingsSettings } from './dashboard/analystRatings.ts';
import { validTopMoversSettings } from './dashboard/topMovers.ts';
import type { TopMoversSettings } from './dashboard/topMovers.ts';
import { validJournalRange } from './dashboard/journalView.ts';
import type { JournalRange } from './dashboard/journalView.ts';
import { emptyModelBooks, emptyNotebook, restoreJournalNotebook, restoreModelBooks, validJournalNotebook, validModelBooks } from './dashboard/journalLibrary.ts';
import type { JournalNotebook, ModelBook } from './dashboard/journalLibrary.ts';
import { validJournalTrade, validJournalTrades, validJournalTradeReview } from './dashboard/journalTrades.ts';
import type { JournalTrade, JournalTradeReview } from './dashboard/journalTrades.ts';
import { validOpenPosition, validOpenPositionsSettings } from './dashboard/openPositions.ts';
import type { OpenPosition, OpenPositionDraft, OpenPositionsSettings } from './dashboard/openPositions.ts';
import { validIndustryRanks } from './dashboard/industryRanks.ts';
import type { IndustryRanksSettings } from './dashboard/industryRanks.ts';
import { validGrotection } from './dashboard/grotection.ts';
import { validDexFlow } from './dashboard/dexFlow.ts';
import { validTransfers } from './dashboard/largeTransfers.ts';
import { validMarketStatus } from './dashboard/marketHours.ts';
import { validDepth } from './dashboard/liquidityDepth.ts';
import { validWhale } from './dashboard/whaleFlow.ts';
import { validNews } from './dashboard/news.ts';
import type { GrotectionSettings } from './dashboard/grotection.ts';
import type { DexFlowSettings } from './dashboard/dexFlow.ts';
import type { TransferSettings } from './dashboard/largeTransfers.ts';
import type { MarketStatusSettings } from './dashboard/marketHours.ts';
import { validWorldMap } from './dashboard/worldMarkets.ts';
import type { WorldMapSettings } from './dashboard/worldMarkets.ts';
import type { DepthSettings } from './dashboard/liquidityDepth.ts';
import type { WhaleSettings } from './dashboard/whaleFlow.ts';
import type { NewsSettings } from './dashboard/news.ts';
import { validSeasonality } from './dashboard/seasonality.ts';
import type { SeasonalitySettings } from './dashboard/seasonality.ts';
import { validPerformanceChart } from './dashboard/performanceChart.ts';
import type { PerformanceSettings } from './dashboard/performanceChart.ts';
import { validHeatMap } from './dashboard/heatMap.ts';
import type { HeatMapSettings } from './dashboard/heatMap.ts';
import { validBubbleChart } from './dashboard/bubbleChart.ts';
import type { BubbleChartSettings } from './dashboard/bubbleChart.ts';
import { validNewHighsLows } from './dashboard/newHighsLows.ts';
import type { NewHighsLowsSettings } from './dashboard/newHighsLows.ts';
import { validStageAnalysis } from './dashboard/stageAnalysis.ts';
import type { StageAnalysisSettings } from './dashboard/stageAnalysis.ts';
import { validThemeTracker } from './dashboard/themeTracker.ts';
import type { ThemeTrackerSettings } from './dashboard/themeTracker.ts';
import { validEarningsSettings } from './dashboard/earningsCalendar.ts';
import type { EarningsSettings } from './dashboard/earningsCalendar.ts';
import { validEconomicSettings } from './dashboard/economicCalendar.ts';
import type { EconomicSettings } from './dashboard/economicCalendar.ts';
import { validReportSelection } from './dashboard/reports.ts';
import { validPositionSize } from './dashboard/positionSize.ts';
import type { PositionSizeSettings } from './dashboard/positionSize.ts';
import { assetAlertIsExpired, checkAssetAlerts, validAssetAlert, validAssetAlertTrigger } from './dashboard/assetAlerts.ts';
import type { AssetAlert, AssetAlertDraft, AssetAlertTrigger } from './dashboard/assetAlerts.ts';

export type { AssetAlert } from './dashboard/assetAlerts.ts';

const CLASSIC_FOLDER_ID = 'eagle-classic';
const CLASSIC_FOLDER_NAME = 'Classic';
const classicDashboards = ['Home', 'Markets', 'Journal', 'Themes', 'Research'];
export const HOME_DASHBOARD_ID = classicDashboardId('Home');

export const MARKETS_DASHBOARD_ID = 'eagle-markets:dashboard';
const homeFolder = { id: 'eagle-folder:home', name: 'Home' };
const marketsFolder = { id: 'eagle-folder:chart', name: 'Markets' };
const journalFolder = { id: 'eagle-folder:journal', name: 'Journal' };
const fixedFolders = [
  homeFolder,
  marketsFolder,
  { id: 'eagle-folder:research', name: 'Research' },
  journalFolder,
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
/* Uma asa pertence a um gráfico: fica presa a uma das quatro bordas daquele painel,
   fora da grade, e a pessoa arrasta de borda em borda. A asa é um painel comum, por
   isso guarda os mesmos ajustes (watchlist própria, cor de link, tamanho) e passa
   pelas mesmas ações. Em PanelWing, "of" é o id do gráfico dono e "at" é onde ela
   fica ao longo da borda, de 0 (começo) a 1 (fim) — nunca no meio do gráfico. */
export const WING_SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type WingSide = typeof WING_SIDES[number];
export type PanelWing = { side: WingSide; of: string; at: number };
export type DashboardPanel = { id: string; kind: string; wing?: PanelWing; x: number; y: number; w: number; h: number; overlay?: true; separatorOrientation?: SeparatorOrientation; separatorBetween?: string; size?: PanelSize; watchlistSidebarSize?: PanelSize; watchlist?: WatchlistState; watchlistSelection?: string | null; large?: true; bubbleChart?: BubbleChartSettings; heatMap?: HeatMapSettings; performanceChart?: PerformanceSettings; seasonality?: SeasonalitySettings; grotection?: GrotectionSettings; news?: NewsSettings; dexFlow?: DexFlowSettings; cvd?: DexFlowSettings; rvol?: DexFlowSettings; whale?: WhaleSettings; depth?: DepthSettings; transfers?: TransferSettings; marketStatus?: MarketStatusSettings; worldMap?: WorldMapSettings; industryRanks?: IndustryRanksSettings; topMovers?: TopMoversSettings; analystRatings?: AnalystRatingsSettings; cotMarketId?: string; customIndexId?: string; openPositions?: OpenPositionsSettings; newHighsLows?: NewHighsLowsSettings; stageAnalysis?: StageAnalysisSettings; themeTracker?: ThemeTrackerSettings; earningsCalendar?: EarningsSettings; economicCalendar?: EconomicSettings; positionSize?: PositionSizeSettings; reportSources?: WatchSource[]; strategyColumns?: (StrategyColumnState | StrategyColumn)[]; strategyFolderId?: string | null; strategyTreeCollapsed?: true;
  resultColumns?: ColumnState<ResultColumn>[]; resultPeriod?: ResultPeriod; chartSettings?: ChartSettings; color?: WatchFlag; chartView?: ChartViews; };
export type PanelOptions = Partial<Omit<DashboardPanel, 'id' | 'kind' | 'x' | 'y' | 'w' | 'h' |
  'overlay' | 'separatorOrientation' | 'separatorBetween' | 'chartSettings' | 'chartView' | 'color' | 'watchlistSidebarSize' | 'watchlist' | 'watchlistSelection'>>;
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
export type Workspace = {
  version: 4;
  folders: Folder[];
  looseDashboards: Dashboard[];
  accountMarket?: AccountMarket;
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
  aiTerminal?: AiTerminalState;
  openPositions?: OpenPosition[];
  journalSetup?: true | 2 | 3 | 4;
  journalDateRange?: JournalRange;
  journalTrades?: JournalTrade[];
  journalNotebook?: JournalNotebook;
  journalTheses?: Thesis[];
  /* Da conta, como as watchlists: a estratégia criada numa página existe em todas. */
  strategies?: Strategy[];
  /** As pastas de estratégia, como as watchlists: criadas numa página, existem em todas. */
  strategyFolders?: StrategyFolder[];
  journalModelBooks?: ModelBook[];
  assetAlerts?: AssetAlert[];
  assetAlertTriggers?: AssetAlertTrigger[];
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
  | { type: 'update-ai-terminal'; command: TerminalCommand }
  | { type: 'add-support-message'; channel: SupportChannel; message: SupportMessage }
  | { type: 'set-dashboard-themes'; ids: string[]; theme?: Theme }
  | { type: 'set-dashboard-ticker'; id: string; folderId: string | null; changes: Partial<TickerSettings> }
  | { type: 'copy-dashboard'; id: string; folderId: string | null; destinationId: string | null; copyId: string }
  | { type: 'add-open-position'; position: OpenPosition }
  | { type: 'set-journal-date-range'; range: JournalRange }
  | { type: 'add-journal-trade'; trade: JournalTrade }
  | { type: 'edit-journal-trade'; trade: JournalTrade; previous: JournalTrade }
  | { type: 'remove-journal-trade'; id: string }
  | { type: 'review-journal-trade'; id: string; review: JournalTradeReview }
  | { type: 'update-journal-notebook'; update: (notebook: JournalNotebook) => JournalNotebook }
  | { type: 'update-journal-theses'; update: (reports: Thesis[]) => Thesis[] }
  | { type: 'update-strategies'; update: (strategies: Strategy[]) => Strategy[] }
  | { type: 'update-strategy-folders'; update: (folders: StrategyFolder[]) => StrategyFolder[] }
  | { type: 'update-journal-model-books'; update: (books: ModelBook[]) => ModelBook[] }
  | { type: 'edit-open-position'; id: string; changes: Partial<OpenPositionDraft> }
  | { type: 'remove-open-position'; id: string }
  | { type: 'update-chart-library'; update: (library: ChartLibrary) => ChartLibrary }
  | { type: 'update-chart-settings'; folderId: string | null; id: string; panelId: string; update: (settings: ChartSettings) => ChartSettings; symbol?: string }
  | { type: 'set-chart-view'; folderId: string | null; id: string; panelId: string; view: SavedChartView }
  | { type: 'update-panel-options'; folderId: string | null; id: string; panelId: string; options: PanelOptions }
  | { type: 'apply-chart-appearance'; folderId: string | null; id: string; panelId: string; section?: ApplySection }
  | { type: 'set-chart-sync'; folderId: string | null; id: string; panelId: string; key: ChartSyncKey; enabled: boolean }
  | { type: 'add-asset-alert'; alert: AssetAlert }
  | { type: 'edit-asset-alert'; id: string; changes: AssetAlertDraft }
  | { type: 'set-asset-alert-enabled'; id: string; enabled: boolean }
  | { type: 'delete-asset-alert'; id: string }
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
  | { type: 'update-market-data'; folderId: string | null; id: string; watchlistPanelId?: string; undoable?: boolean; update: (current: MarketData) => MarketData }
  | { type: 'select-watchlist-symbol'; folderId: string | null; id: string; panelId: string; symbol: string }
  | { type: 'set-watchlist-size'; folderId: string | null; id: string; panelId: string; part: 'table' | 'sidebar'; size: PanelSize }
  | { type: 'set-panel-color'; folderId: string | null; id: string; panelId: string; color: WatchFlag }
  | { type: 'resize-joined-divider'; folderId: string | null; id: string; dividerId: string; position: number; delta: number }
  | { type: 'set-dashboard-panels'; folderId: string | null; id: string; panels: DashboardPanel[] }
  | { type: 'add-wing'; folderId: string | null; id: string; panelId: string; chartId: string; kind: string }
  | { type: 'move-wing'; folderId: string | null; id: string; panelId: string; side: WingSide; at: number }
  | { type: 'remove-wing'; folderId: string | null; id: string; panelId: string }
  | { type: 'add-dashboard-panel'; folderId: string | null; id: string; panel: DashboardPanel };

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

const journalPages = [
  { slug: 'dashboard', name: 'Dashboard', panels: [
    { kind: 'journal-exposure', x: 0, y: 0, w: 16, h: 11 },
    { kind: 'journal-open-risk', x: 0, y: 11, w: 16, h: 6 },
    { kind: 'journal-recent-trades', x: 16, y: 25, w: 20, h: 11 },
    { kind: 'journal-performance', x: 16, y: 0, w: 20, h: 11 },
    { kind: 'journal-pnl-curve', x: 16, y: 11, w: 20, h: 14 },
    { kind: 'journal-calendar', x: 0, y: 17, w: 16, h: 19 },
  ] },
  { slug: 'trades', name: 'Trades', panels: [{ kind: 'journal-trades', x: 0, y: 0, w: 36, h: 36 }] },
  { slug: 'notebook', name: 'Notebook', panels: [{ kind: 'journal-notebook', x: 0, y: 0, w: 36, h: 36 }] },
  { slug: 'model-books', name: 'Model Books', panels: [{ kind: 'journal-model-books', x: 0, y: 0, w: 36, h: 36 }] },
];

const legacyJournalGrid = [
  { x: 0, y: 0, w: 14, h: 12 },
  { x: 0, y: 12, w: 14, h: 8 },
  { x: 0, y: 20, w: 14, h: 14 },
  { x: 14, y: 0, w: 22, h: 12 },
  { x: 14, y: 12, w: 22, h: 22 },
  { x: 0, y: 34, w: 36, h: 20 },
];

function journalPanelLayout(page: typeof journalPages[number], dashboardId: string): DashboardPanel[] {
  return page.panels.map((panel, index) => ({ ...panel, id: dashboardId + (index ? ':' + panel.kind : ':panel') }));
}

function upgradeJournalDashboard(dashboard: Dashboard): Dashboard {
  const page = journalPages.find(item => dashboard.id === 'eagle-journal:' + item.slug ||
    dashboard.id.startsWith('eagle-journal:' + item.slug + ':'));
  if (!page) return dashboard;
  const panels = dashboard.panels ?? [];
  if (page.slug === 'model-books' && !panels.length) return { ...dashboard, panels: journalPanelLayout(page, dashboard.id) };
  const oldKinds: Record<string, string> = { dashboard: 'open-positions', notebook: 'notes', trades: 'journal-trades' };
  const seed = panels.find(panel => panel.id === dashboard.id + ':panel' && panel.kind === oldKinds[page.slug]);
  if (!seed) return dashboard;
  const originalSizes: Record<string, number[]> = { dashboard: [22, 12], notebook: [24, 24], trades: [36, 24] };
  const [width, height] = originalSizes[page.slug];
  if (panels.length === 1 && seed.w === width && seed.h === height && seed.x === 0 && seed.y === 0) {
    return { ...dashboard, panels: journalPanelLayout(page, dashboard.id) };
  }
  const { openPositions: _oldSettings, ...layout } = seed;
  return { ...dashboard, panels: panels.map(panel => panel === seed ? { ...layout, kind: page.panels[0].kind } : panel) };
}

function withJournalDashboards(state: Workspace): Workspace {
  if (state.journalSetup === 4) return state;
  const folder = state.folders.find(item => item.name === journalFolder.name);
  if (!folder) return state;
  const existing = folder.dashboards;
  const defaults = state.journalSetup ? [] : journalPages.flatMap(page => {
    if (hasName(existing, page.name)) return [];
    const baseId = `eagle-journal:${page.slug}`;
    let id = baseId;
    for (let suffix = 2; identityExists(state, id); suffix++) id = `${baseId}:${suffix}`;
    return [{ id, name: page.name, bookmarked: false, panels: journalPanelLayout(page, id) }];
  });
  const upgraded = state.journalSetup === true ? existing.map(upgradeJournalDashboard) : existing;
  const dashboards = state.journalSetup ? upgraded.map(dashboard => {
    const page = journalPages.find(item => dashboard.id === 'eagle-journal:' + item.slug ||
      dashboard.id.startsWith('eagle-journal:' + item.slug + ':'));
    if (!page) return dashboard;
    const panels = dashboard.panels ?? [];
    const preset = journalPanelLayout(page, dashboard.id);
    const previous = page.slug === 'dashboard' ? legacyJournalGrid :
      [{ x: 0, y: 0, w: 36, h: page.slug === 'trades' ? 32 : 34 }];
    const expectedLength = page.slug === 'dashboard' && state.journalSetup === 2 ? previous.length - 1 : previous.length;
    const matchesDefault = panels.length === expectedLength && panels.every((panel, index) => {
      const match = preset[index];
      const { x, y, w, h } = previous[index];
      return panel.id === match.id && panel.kind === match.kind && panel.x === x && panel.y === y && panel.w === w && panel.h === h;
    });
    if (!matchesDefault) return dashboard;
    const migrated = { ...dashboard, panels: preset.map((panel, index) => ({ ...panels[index], ...panel })) };
    if (page.slug === 'dashboard' && state.journalSetup === 3 && dashboard.preferences?.verticalScroll === true) {
      const { verticalScroll: _seededScroll, ...preferences } = dashboard.preferences;
      if (Object.keys(preferences).length) migrated.preferences = preferences;
      else delete migrated.preferences;
    }
    return migrated;
  }) : [...existing, ...defaults]
    .sort((left, right) => {
      const order = (dashboard: Dashboard) => {
        const index = journalPages.findIndex(page => page.name.toLowerCase() === dashboard.name.toLowerCase());
        return index < 0 ? journalPages.length : index;
      };
      return order(left) - order(right);
    });
  const oldNotebook = existing.find(dashboard => dashboard.id === 'eagle-journal:notebook' ||
    dashboard.id.startsWith('eagle-journal:notebook:'))?.marketData?.noteBook;
  const journalNotebook = state.journalNotebook ?? (oldNotebook && validJournalNotebook(oldNotebook) ? oldNotebook : undefined);
  return { ...state, journalSetup: 4, ...(journalNotebook ? { journalNotebook } : {}), folders: state.folders.map(item => item === folder ? { ...item, dashboards } : item) };
}

export function initialWorkspace(): Workspace {
  return withJournalDashboards({
    version: 4,
    folders: fixedFolders.map(folder => withMarketsDashboard({ ...folder, dashboards: folder === homeFolder ? [homeDashboard()] : [] })),
    looseDashboards: [],
    activeFolderId: null,
    activeDashboardId: HOME_DASHBOARD_ID,
  });
}

export function activeFolder(state: Workspace) {
  return state.folders.find(folder => folder.id === state.activeFolderId);
}

const locate = (item: Dashboard, folder?: Folder): LocatedDashboard =>
  folder ? { ...item, folderId: folder.id, folderName: folder.name } : { ...item, folderId: null };

// For the screen only: a dashboard that did not change keeps the same located object, so its page does not render again.
// Sync and backup always read the state as it is.
const located = new WeakMap<Dashboard, LocatedDashboard>();
export function locateOnce(item: Dashboard, folder?: Folder): LocatedDashboard {
  let found = located.get(item);
  if (!found || found.folderId !== (folder?.id ?? null) || found.folderName !== folder?.name) {
    located.set(item, found = locate(item, folder));
  }
  return found;
}

export function allDashboards(state: Workspace, place = locate): LocatedDashboard[] {
  return [
    ...state.looseDashboards.map(item => place(item)),
    ...state.folders.flatMap(folder => folder.dashboards.map(item => place(item, folder))),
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
  if (!Array.isArray(panels)) return false;
  return panels.every(panel => {
    if (!panel || typeof panel.id !== 'string' || !panel.id || ids.has(panel.id) || typeof panel.kind !== 'string' || !panel.kind) return false;
    ids.add(panel.id);
    return (panel.kind === 'separator' ? panel.overlay === true &&
      (panel.separatorOrientation === undefined || panel.separatorOrientation === 'horizontal' || panel.separatorOrientation === 'vertical') &&
      (panel.separatorBetween === undefined || typeof panel.separatorBetween === 'string')
      : panel.overlay === undefined && panel.separatorOrientation === undefined && panel.separatorBetween === undefined) &&
      (panel.size === undefined || PANEL_SIZES.includes(panel.size)) &&
      (panel.watchlistSidebarSize === undefined || panel.kind === 'watchlist' && PANEL_SIZES.includes(panel.watchlistSidebarSize)) &&
      (panel.watchlist === undefined || panel.kind === 'watchlist' && !!panel.watchlist &&
        validMarketData({ ...DEFAULT_MARKET, ...watchlistState(panel.watchlist) })) &&
      (panel.watchlistSelection === undefined || panel.kind === 'watchlist' &&
        (panel.watchlistSelection === null || typeof panel.watchlistSelection === 'string' && validTicker(panel.watchlistSelection))) &&
      (panel.openPositions === undefined || panel.kind === 'open-positions' && validOpenPositionsSettings(panel.openPositions)) &&
      (panel.cotMarketId === undefined || panel.kind === 'cot-positioning' && validCotMarketId(panel.cotMarketId)) &&
      (panel.analystRatings === undefined || panel.kind === 'upgrades-downgrades' && validAnalystRatingsSettings(panel.analystRatings)) &&
      (panel.topMovers === undefined || panel.kind === 'top-movers' && validTopMoversSettings(panel.topMovers)) &&
      (panel.industryRanks === undefined || panel.kind === 'industry-ranks' && validIndustryRanks(panel.industryRanks)) &&
      (panel.chartView === undefined || panel.kind === 'chart' && validChartViews(panel.chartView)) &&
      (panel.chartSettings === undefined || panel.kind === 'chart' && validChartSettings(panel.chartSettings)) &&
      (panel.color === undefined || WATCH_FLAG_IDS.includes(panel.color)) &&
      (panel.seasonality === undefined || panel.kind === 'seasonality' && validSeasonality(panel.seasonality)) &&
      (panel.grotection === undefined || panel.kind === 'grotection' && validGrotection(panel.grotection)) &&
      (panel.news === undefined || panel.kind === 'news' && validNews(panel.news)) &&
      (panel.dexFlow === undefined || panel.kind === 'dex-volume' && validDexFlow(panel.dexFlow)) &&
      (panel.cvd === undefined || panel.kind === 'on-chain-cvd' && validDexFlow(panel.cvd)) &&
      (panel.rvol === undefined || panel.kind === 'dex-rvol' && validDexFlow(panel.rvol)) &&
      (panel.whale === undefined || panel.kind === 'whale-volume' && validWhale(panel.whale)) &&
      (panel.depth === undefined || panel.kind === 'dex-depth' && validDepth(panel.depth)) &&
      (panel.transfers === undefined || panel.kind === 'large-transfers' && validTransfers(panel.transfers)) &&
      (panel.marketStatus === undefined || panel.kind === 'market-status' && validMarketStatus(panel.marketStatus)) &&
      (panel.worldMap === undefined || panel.kind === 'world-map' && validWorldMap(panel.worldMap)) &&
      (panel.customIndexId === undefined || panel.kind === 'custom-index' && typeof panel.customIndexId === 'string') &&
      (panel.performanceChart === undefined || panel.kind === 'performance-chart' && validPerformanceChart(panel.performanceChart)) &&
      (panel.heatMap === undefined || panel.kind === 'heat-map' && validHeatMap(panel.heatMap)) &&
      (panel.bubbleChart === undefined || panel.kind === 'bubble-chart' && validBubbleChart(panel.bubbleChart)) &&
      (panel.newHighsLows === undefined || panel.kind === 'new-highs-lows' && validNewHighsLows(panel.newHighsLows)) &&
      (panel.strategyColumns === undefined || panel.kind === 'strategies' && validStrategyColumns(panel.strategyColumns)) &&
      (panel.strategyFolderId === undefined || panel.kind === 'strategies' &&
        (panel.strategyFolderId === null || typeof panel.strategyFolderId === 'string' && panel.strategyFolderId.length <= 80)) &&
      (panel.strategyTreeCollapsed === undefined || panel.kind === 'strategies' && panel.strategyTreeCollapsed === true) &&
      (panel.resultColumns === undefined || panel.kind === 'strategy-results' && validResultColumns(panel.resultColumns)) &&
      (panel.resultPeriod === undefined || panel.kind === 'strategy-results' && validResultPeriod(panel.resultPeriod)) &&
      (panel.stageAnalysis === undefined || panel.kind === 'stage-analysis' && validStageAnalysis(panel.stageAnalysis)) &&
      (panel.themeTracker === undefined || panel.kind === 'theme-tracker' && validThemeTracker(panel.themeTracker)) &&
      (panel.earningsCalendar === undefined || panel.kind === 'earnings-calendar' && validEarningsSettings(panel.earningsCalendar)) &&
      (panel.economicCalendar === undefined || panel.kind === 'economic-calendar' && validEconomicSettings(panel.economicCalendar)) &&
      (panel.reportSources === undefined || panel.kind === 'reports' && validReportSelection(panel.reportSources)) &&
      (panel.positionSize === undefined || panel.kind === 'position-size-calculator' && validPositionSize(panel.positionSize)) &&
      (panel.large === undefined || panel.large === true) &&
      (panel.wing === undefined || panel.kind !== 'separator' && !!panel.wing &&
        WING_SIDES.includes(panel.wing.side) && typeof panel.wing.of === 'string' && panel.wing.of !== panel.id &&
        typeof panel.wing.at === 'number' && panel.wing.at >= 0 && panel.wing.at <= 1) &&
      cell(panel.x, 0) && cell(panel.y, 0) && cell(panel.w, 1) && cell(panel.h, 1) && panel.x + panel.w <= DEFAULT_GRID.columns;
  });
}

function initializeWatchlists(panels: DashboardPanel[], source: MarketData) {
  let first = true;
  let changed = false;
  const next = panels.map(panel => {
    if (panel.kind !== 'watchlist') return panel;
    // A asa usa o catálogo da conta, com seleção e lateral próprias.
    const primary = !panel.wing && first;
    if (!panel.wing) first = false;
    if (primary || panel.watchlist) return panel;
    changed = true;
    return { ...panel, watchlist: watchlistState(source) };
  });
  return changed ? next : panels;
}

function validCatalogEntry(app: CatalogEntry) {
  return app && (app.engine === undefined || app.engine === 'jsx' && typeof app.source === 'string') &&
    (app.source === undefined || typeof app.source === 'string' && app.source.length <= (app.engine ? MAX_PANEL_SOURCE : 10000)) &&
    typeof app.kind === 'string' && app.kind.startsWith('custom:') && app.kind.length > 'custom:'.length &&
    typeof app.name === 'string' && validName(app.name) && APP_SECTIONS.includes(app.section);
}

const RETIRED_MINI_CHART = 'mini-chart';

function removeCatalogPreference(preferences: CatalogPreferences, kind: string): CatalogPreferences {
  const { favorites, sections, order } = preferences;
  if (!favorites?.includes(kind) && !sections?.[kind] && !Object.values(order ?? {}).some(items => items?.includes(kind))) {
    return preferences;
  }
  return {
    ...preferences,
    favorites: favorites?.filter(item => item !== kind),
    sections: sections && Object.fromEntries(Object.entries(sections).filter(([item]) => item !== kind)),
    order: order && Object.fromEntries(Object.entries(order).map(([section, items]) =>
      [section, items?.filter(item => item !== kind)])),
  };
}

function validCatalogPreferences(preferences: CatalogPreferences, apps: CatalogEntry[]) {
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return false;
  const { closed, favorites, sections, order } = preferences;
  // Accept the retired entry when loading previous workspaces, then remove its preferences.
  const kinds = new Set([...APP_CATALOG.map(app => app.kind), ...apps.map(app => app.kind), RETIRED_MINI_CHART]);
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
    case 'update-ai-terminal': {
      const current = state.aiTerminal ?? EMPTY_TERMINAL;
      const aiTerminal = terminalReducer(current, action.command);
      return aiTerminal === current ? state : { ...state, aiTerminal };
    }
    case 'add-support-message': {
      const { channel, message } = action;
      if (!isSupportChannel(channel) || !validSupportMessage(message)) return state;
      const history = state.supportHistory?.[channel] ?? [];
      if (history.some(item => item.id === message.id)) return state;
      return { ...state, supportHistory: { ...state.supportHistory, [channel]: [...history, message] } };
    }
    case 'set-journal-date-range':
      return validJournalRange(action.range) ? { ...state, journalDateRange: action.range } : state;
    case 'add-journal-trade': {
      const trades = state.journalTrades ?? [];
      if (!validJournalTrade(action.trade) || trades.some(trade => trade.id === action.trade.id)) return state;
      return { ...state, journalTrades: [...trades, action.trade] };
    }
    case 'edit-journal-trade': {
      const trades = state.journalTrades ?? [];
      const current = trades.find(trade => trade.id === action.trade.id);
      if (!current || !validJournalTrade(action.trade) || JSON.stringify(current) !== JSON.stringify(action.previous)) return state;
      return { ...state, journalTrades: trades.map(trade => trade === current ? action.trade : trade) };
    }
    case 'review-journal-trade': {
      const trades = state.journalTrades ?? [];
      if (!validJournalTradeReview(action.review) || !trades.some(trade => trade.id === action.id)) return state;
      return { ...state, journalTrades: trades.map(trade => trade.id === action.id ? { ...trade, review: action.review } : trade) };
    }
    case 'update-journal-notebook': {
      const current = state.journalNotebook ?? emptyNotebook;
      const next = action.update(current);
      return next !== current && validJournalNotebook(next) ? { ...state, journalNotebook: next } : state;
    }
    case 'update-journal-theses': {
      const current = state.journalTheses ?? [];
      const next = action.update(current);
      return next !== current && validTheses(next) ? { ...state, journalTheses: next } : state;
    }
    case 'update-strategies': {
      const current = state.strategies ?? [];
      const next = action.update(current);
      return next !== current && validStrategies(next) ? { ...state, strategies: next } : state;
    }
    case 'update-strategy-folders': {
      const current = state.strategyFolders ?? [];
      const next = action.update(current);
      if (next === current || !validStrategyFolders(next)) return state;
      /* Pasta apagada não leva a estratégia junto: ela volta para a raiz, onde continua
         à vista. Sumir com o trabalho da pessoa por causa de uma pasta seria pior. */
      const ids = new Set(next.map(folder => folder.id));
      const orfa = (item: Strategy) => !!item.folderId && !ids.has(item.folderId);
      const strategies = state.strategies?.some(orfa)
        ? state.strategies.map(item => orfa(item) ? { ...item, folderId: null } : item)
        : state.strategies;
      return { ...state, strategyFolders: next, ...(strategies && { strategies }) };
    }
    case 'update-journal-model-books': {
      const current = state.journalModelBooks ?? emptyModelBooks;
      const next = action.update(current);
      return next !== current && validModelBooks(next) ? { ...state, journalModelBooks: next } : state;
    }
    case 'remove-journal-trade': {
      const trades = state.journalTrades ?? [];
      if (!trades.some(trade => trade.id === action.id)) return state;
      return { ...state, journalTrades: trades.filter(trade => trade.id !== action.id) };
    }
    case 'add-open-position': {
      const positions = state.openPositions ?? [];
      if (!validOpenPosition(action.position) || positions.some(position => position.id === action.position.id)) return state;
      return { ...state, openPositions: [...positions, action.position] };
    }
    case 'edit-open-position':
    case 'remove-open-position': {
      const positions = state.openPositions ?? [];
      const current = positions.find(position => position.id === action.id);
      if (!current) return state;
      if (action.type === 'remove-open-position') return { ...state, openPositions: positions.filter(position => position !== current) };
      const next = { ...current, ...action.changes };
      return validOpenPosition(next) ? { ...state, openPositions: positions.map(position => position === current ? next : position) } : state;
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
    case 'edit-asset-alert':
    case 'set-asset-alert-enabled':
    case 'delete-asset-alert': {
      const alerts = state.assetAlerts ?? [];
      const current = alerts.find(alert => alert.id === action.id);
      if (!current) return state;
      if (action.type === 'delete-asset-alert') return { ...state, assetAlerts: alerts.filter(alert => alert !== current) };
      if (current.completed) return state;
      if (action.type === 'set-asset-alert-enabled' &&
        (assetAlertIsExpired(current, Date.now()) || action.enabled === (current.enabled !== false))) return state;
      const next = action.type === 'edit-asset-alert' ? { ...current, ...action.changes } : { ...current, enabled: action.enabled };
      return validAssetAlert(next) ? { ...state, assetAlerts: alerts.map(alert => alert === current ? next : alert) } : state;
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
          catalogPreferences: removeCatalogPreference(state.catalogPreferences, kind),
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
      const page = { id: action.id, name, bookmarked: false, ...(state.accountMarket && { marketData: state.accountMarket }) };
      const updated = updateDashboards(state, action.folderId, [...dashboards, page]);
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
    case 'select-watchlist-symbol':
    case 'update-chart-settings':
    case 'set-chart-view':
    case 'update-panel-options':
    case 'apply-chart-appearance':
    case 'set-chart-sync':
    case 'set-panel-color':
    case 'set-watchlist-size':
    case 'resize-joined-divider':
    case 'add-wing':
    case 'move-wing':
    case 'remove-wing':
    case 'add-dashboard-panel':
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
        const shared = state.accountMarket ? accountView(dashboard.marketData ?? DEFAULT_MARKET, state.accountMarket) : dashboard.marketData ?? DEFAULT_MARKET;
        const panel = dashboard.panels?.find(item => item.kind === 'watchlist' && item.id === action.watchlistPanelId);
        if (action.watchlistPanelId !== undefined && !panel) return state;
        const current = panel?.watchlist ? { ...shared, ...watchlistState(panel.watchlist), symbol: panel.watchlistSelection ?? undefined } : shared;
        const marketData = action.update(current);
        if (marketData === current || !validMarketData(marketData)) return state;
        const changed = panel?.watchlist
          ? replace({ ...dashboard, panels: dashboard.panels!.map(item => item === panel
            ? { ...panel, watchlist: watchlistState(marketData) } : item) })
          : replace({ ...dashboard, marketData });
        const updated = accountKeys.some(key => marketData[key] !== current[key])
          ? withAccountMarket(changed, accountMarket(marketData)) : changed;
        if (panel?.watchlist) return updated;
        const captured = checkAssetAlerts(state.assetAlerts ?? [], state.assetAlertTriggers ?? [], current.watchMetrics, marketData.watchMetrics, Date.now());
        return captured ? { ...updated, assetAlerts: captured.alerts, assetAlertTriggers: captured.history } : updated;
      }
      if (action.type === 'select-watchlist-symbol') {
        const { symbol } = action;
        const panels = dashboard.panels;
        const panel = panels?.find(item => item.id === action.panelId && item.kind === 'watchlist');
        if (!panels || !panel || !validTicker(symbol)) return state;
        const market = dashboard.marketData ?? DEFAULT_MARKET;
        const color = panel.color ?? DEFAULT_LINK_COLOR;
        const linked = color === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[color];
        if (linked === symbol && (panel.watchlistSelection === undefined || panel.watchlistSelection === symbol)) return state;
        const marketData = color === DEFAULT_LINK_COLOR ? { ...market, symbol }
          : { ...market, linkSymbols: { ...market.linkSymbols, [color]: symbol } };
        if (panels.filter(item => item.kind === 'watchlist').length === 1 && panel.watchlistSelection === undefined) {
          return replace({ ...dashboard, marketData });
        }
        const next = panels.map(item => {
          if (item.kind !== 'watchlist') return item;
          if (item === panel) return { ...item, watchlistSelection: symbol };
          if (item.watchlistSelection !== undefined) return item;
          const ownColor = item.color ?? DEFAULT_LINK_COLOR;
          return { ...item, watchlistSelection: (ownColor === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[ownColor]) ?? null };
        });
        return replace({ ...dashboard, marketData, panels: next });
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
      if (action.type === 'update-panel-options') {
        const panel = dashboard.panels?.find(item => item.id === action.panelId);
        if (!panel) return state;
        const panels = dashboard.panels!.map(item => item === panel ? { ...panel, ...action.options } : item);
        return validPanels(panels) ? replace({ ...dashboard, panels }) : state;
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
        const color = panel.color ?? DEFAULT_LINK_COLOR;
        let marketData = dashboard.marketData;
        if (action.symbol !== undefined) {
          if (color === DEFAULT_LINK_COLOR && market.symbol !== action.symbol) marketData = { ...market, symbol: action.symbol };
          if (color !== DEFAULT_LINK_COLOR && market.linkSymbols?.[color] !== action.symbol) {
            marketData = { ...market, linkSymbols: { ...market.linkSymbols, [color]: action.symbol } };
          }
        }
        if (chartSettings === current && marketData === dashboard.marketData) return state;
        const syncTimeframe = dashboard.chartSync?.interval && chartSettings.timeframe !== current.timeframe;
        const syncType = dashboard.chartSync?.type && chartSettings.type !== current.type;
        const syncDrawings = dashboard.chartSync?.drawings && chartSettings.drawingBook !== current.drawingBook;
        return replace({ ...dashboard, marketData, panels: panels.map(item => {
          if (item === panel) return { ...item, chartSettings };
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
      if (action.type === 'add-wing') {
        const panels = dashboard.panels ?? [];
        if (!action.panelId || panels.some(panel => panel.id === action.panelId)) return state;
        // A asa só existe junto de um gráfico da página: é a borda dele que ela ocupa.
        if (!panels.some(panel => panel.id === action.chartId && panel.kind === 'chart')) return state;
        if (!action.kind || action.kind === 'separator') return state;
        if (action.kind.startsWith('custom:') && !state.catalogApps?.some(app => app.kind === action.kind)) return state;
        /* Nasce encostada na borda esquerda, descendo a partir do topo, porque é de lá
           que a pessoa arrasta para a borda que quiser. */
        const onLeft = panels.filter(panel => panel.wing?.of === action.chartId && panel.wing.side === 'left').length;
        const wing: PanelWing = { side: 'left', of: action.chartId, at: Math.min(0.94, 0.08 + onLeft * 0.1) };
        /* A asa mora fora da grade, mas o painel guarda uma célula válida porque é o
           mesmo formato gravado: quem desenha a grade filtra as asas antes. */
        const made: DashboardPanel = { id: action.panelId, kind: action.kind, wing, x: 0, y: 0, w: 1, h: 1 };
        // A watchlist de uma asa é sempre própria: a pessoa escolhe ali a lista que quer ver.
        const panel = action.kind === 'watchlist'
          ? { ...made, watchlist: watchlistState(dashboard.marketData ?? DEFAULT_MARKET) } : made;
        const next = [...panels, panel];
        return validPanels(next) ? replace({ ...dashboard, panels: next }) : state;
      }
      if (action.type === 'move-wing') {
        const panels = dashboard.panels;
        const panel = panels?.find(item => item.id === action.panelId && item.wing !== undefined);
        if (!panels || !panel || !WING_SIDES.includes(action.side) || !Number.isFinite(action.at)) return state;
        const at = Math.min(1, Math.max(0, action.at));
        const wing = panel.wing!;
        if (wing.side === action.side && Math.abs(wing.at - at) < 0.002) return state;
        return replace({ ...dashboard, panels: panels.map(item => item === panel
          ? { ...item, wing: { ...wing, side: action.side, at } } : item) });
      }
      if (action.type === 'remove-wing') {
        const panels = dashboard.panels;
        const panel = panels?.find(item => item.id === action.panelId && item.wing !== undefined);
        if (!panels || !panel) return state;
        return replace({ ...dashboard, panels: panels.filter(item => item !== panel) });
      }
      if (action.type === 'set-dashboard-panels' || action.type === 'add-dashboard-panel') {
        const currentPanels = dashboard.panels ?? [];
        const savedPanels = new Map(currentPanels.map(panel => [panel.id, panel]));
        const { joined, verticalScroll } = dashboardPreferences(state, dashboard);
        let requested: DashboardPanel[];
        if (action.type === 'add-dashboard-panel') {
          const { panel } = action;
          if (joined || panel.overlay || savedPanels.has(panel.id) || !validPanels([panel]) ||
            panel.kind.startsWith('custom:') && !state.catalogApps?.some(app => app.kind === panel.kind)) return state;
          const placement = newPanelPlacement(currentPanels, panel.w, panel.h, DEFAULT_GRID, verticalScroll);
          if (!placement) return state;
          requested = addPanel(currentPanels, { ...panel, ...placement.rect }, placement.split);
        } else {
          requested = action.panels;
        }
        // Uma asa sem o gráfico dono deixa de existir: apagar o gráfico leva as asas dele junto.
        requested = requested.filter(panel => {
          const host = panel.wing?.of;
          return host === undefined || requested.some(item => item.id === host);
        });
        if (!validPanels(requested)) return state;
        const geometry = (panels: DashboardPanel[]) => panels.filter(panel => !panel.overlay)
          .map(({ id, kind, x, y, w, h }) => [id, kind, x, y, w, h]);
        if (joined && JSON.stringify(geometry(requested)) !== JSON.stringify(geometry(currentPanels))) return state;
        if (requested.some(panel => {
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
        const panels = requested.filter(panel =>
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
          return layout;
        });
        return validPanels(panels) ? replace({ ...dashboard, panels: initializeWatchlists(panels, dashboard.marketData ?? DEFAULT_MARKET) }) : state;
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
/* Uma asa órfã, ou gravada em formato que esta versão não conhece, é descartada
   sozinha: perder uma asa não pode custar a página inteira a quem abriu o Eagle antes. */
function dropStrayWings(dashboard: Dashboard) {
  const panels = dashboard.panels!;
  let changed = false;
  const kept: DashboardPanel[] = [];
  const placed = new Map<string, number>();
  for (const panel of panels) {
    const wing = panel?.wing as PanelWing | string | undefined;
    if (wing === undefined) { kept.push(panel); continue; }
    if (typeof wing !== 'object' || typeof wing.of !== 'string' || !panels.some(host => host?.id === wing.of)) { changed = true; continue; }
    if (typeof wing.at === 'number') { kept.push(panel); continue; }
    /* Gravada antes de a asa poder andar pela borda: entra descendo a borda, como as
       novas, para duas não caírem exatamente uma em cima da outra. */
    changed = true;
    const slot = placed.get(wing.of + '|' + wing.side) ?? 0;
    placed.set(wing.of + '|' + wing.side, slot + 1);
    kept.push({ ...panel, wing: { ...wing, at: Math.min(0.94, 0.08 + slot * 0.1) } });
  }
  if (changed) dashboard.panels = kept;
  return dashboard.panels!;
}

export function parseWorkspace(value: string): Workspace | null {
  try {
    const saved = JSON.parse(value) as Workspace | PreviousWorkspace | LegacyWorkspace | null;
    if (!Array.isArray(saved?.folders)) return null;
    const state = saved.version === 1 ? upgradeLegacyWorkspace(saved) : saved;
    if (state?.version !== 2 && state?.version !== 3 && state?.version !== 4) return null;
    if (state.version === 4) {
      restoreBuilderFields(state);
      if (state.accountMarket) {
        const data = restoreWatchColumns({ ...DEFAULT_MARKET, ...state.accountMarket, retainCompanyColumns: true });
        if (!validMarketData(data)) return null;
        Object.assign(state, withAccountMarket(state, accountMarket(data)));
      }
    }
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
      (item.panels === undefined || validPanels(dropStrayWings(item))) &&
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
    if (state.journalSetup !== undefined && state.journalSetup !== true && state.journalSetup !== 2 && state.journalSetup !== 3 && state.journalSetup !== 4) return null;
    if (state.journalDateRange !== undefined && !validJournalRange(state.journalDateRange)) return null;
    if (state.journalNotebook !== undefined && !validJournalNotebook(state.journalNotebook)) return null;
    if (state.journalTheses !== undefined && !validTheses(state.journalTheses)) return null;
    if (state.strategies !== undefined && !validStrategies(state.strategies)) return null;
    if (state.strategyFolders !== undefined && !validStrategyFolders(state.strategyFolders)) return null;
    if (state.journalModelBooks !== undefined && !validModelBooks(state.journalModelBooks)) return null;
    if (state.journalTrades !== undefined && !validJournalTrades(state.journalTrades)) return null;
    if (state.openPositions !== undefined && (!Array.isArray(state.openPositions) || !state.openPositions.every(validOpenPosition) ||
      new Set(state.openPositions.map(position => position.id)).size !== state.openPositions.length)) return null;
    if (state.assetAlerts !== undefined && (!Array.isArray(state.assetAlerts) || !state.assetAlerts.every(validAssetAlert) ||
      new Set(state.assetAlerts.map(alert => alert.id)).size !== state.assetAlerts.length)) return null;
    if (state.assetAlertTriggers !== undefined && (!Array.isArray(state.assetAlertTriggers) ||
      !state.assetAlertTriggers.every(validAssetAlertTrigger) ||
      new Set(state.assetAlertTriggers.map(trigger => trigger.id)).size !== state.assetAlertTriggers.length)) return null;
    if (state.appearance !== undefined) {
      if (!validAppearance(state.appearance)) return null;
      const { theme, scale, appSounds } = state.appearance;
      state.appearance = { theme, scale, ...(appSounds === undefined ? {} : { appSounds }) };
    }
    if (state.profile !== undefined && !validProfile(state.profile)) return null;
    if (state.aiTerminal !== undefined && !validAiTerminal(state.aiTerminal)) return null;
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
    const upgradeDashboard = (item: Dashboard) => {
      let { panels, marketData } = item;
      if (panels?.some(panel => panel.kind === RETIRED_MINI_CHART || 'title' in panel || 'symbolGroup' in panel || 'panelSymbol' in panel)) {
        panels = panels.filter(panel => panel.kind !== RETIRED_MINI_CHART).map(panel => {
          const { title: _, symbolGroup: _group, panelSymbol: _symbol, ...rest } = panel as DashboardPanel & {
            title?: string; symbolGroup?: unknown; panelSymbol?: unknown;
          };
          return rest;
        });
      }
      if (marketData) {
        marketData = updateLegacyMarket(marketData);
        const book = marketData.noteBook;
        if (book) {
          const restoredBook = restoreJournalNotebook(book);
          if (restoredBook !== book) marketData = { ...marketData, noteBook: restoredBook };
        }
      }
      if (panels) panels = initializeWatchlists(panels, marketData ?? DEFAULT_MARKET);
      return panels === item.panels && marketData === item.marketData ? item : { ...item, panels, marketData };
    };
    const calendars = restored.folders.find(folder => folder.name === 'Calendars');
    const looseDashboards = calendars ? [...restored.looseDashboards, ...releaseFolderDashboards(restored.looseDashboards, calendars.dashboards)] : restored.looseDashboards;
    const workspace = placeHomeDashboard({
      ...restored,
      ...(restored.journalNotebook && { journalNotebook: restoreJournalNotebook(restored.journalNotebook) }),
      ...(restored.journalModelBooks && { journalModelBooks: restoreModelBooks(restored.journalModelBooks) }),
      activeFolderId: calendars?.id === restored.activeFolderId ? null : restored.activeFolderId,
      ...(restored.catalogPreferences && { catalogPreferences: removeCatalogPreference(restored.catalogPreferences, RETIRED_MINI_CHART) }),
      looseDashboards: looseDashboards.map(upgradeDashboard),
      folders: restored.folders.filter(folder => folder !== calendars).map(folder => ({ ...folder, dashboards: folder.dashboards.map(upgradeDashboard) })),
    });
    if (!workspace ||
      !fixedFolders.every(item => workspace.folders.some(folder => folder.name === item.name))) return null;
    const markets = workspace.folders.find(folder => folder.name === marketsFolder.name)!;
    const existing = allDashboards(workspace).find(item => item.id === MARKETS_DASHBOARD_ID);
    if (existing && existing.folderId !== markets.id) return null;
    const complete = withJournalDashboards(existing ? workspace : {
      ...workspace,
      folders: workspace.folders.map(withMarketsDashboard),
    });
    const unified = complete.accountMarket ? withAccountMarket(complete, complete.accountMarket) : migrateAccountMarket(complete);
    if (unified.accountMarket && !validMarketData(unified.accountMarket)) return null;
    return unified;
  } catch { return null; }
}
