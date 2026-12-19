import { dashboardScale } from '../appearance.ts';
import { lazy, Suspense, useCallback, startTransition, useMemo, useOptimistic, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreActionsButton } from '../ActionMenu.tsx';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, withDefaultActions } from '../chart/chartSettings.ts';
import { ChartSyncGroup } from '../chart/chartSync.ts';
import type { ChartLibrary } from '../chart/chartSettings.ts';
import type { ChartHeaderControls } from '../chart/ChartPanel.tsx';
import type { DrawingSource } from '../chart/DrawingTree.tsx';
import type { ChartCompany } from '../chart/chartInfo.ts';

import type { Profile } from '../appearance.ts';
import { AddAppsButton } from '../AddAppsButton.tsx';
import { handleUndoShortcut } from '../useWorkspace.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { DashboardPanel, LocatedDashboard, PanelSize } from '../workspace.ts';
import { AppsCatalog } from './AppsCatalog.tsx';
import { DEFAULT_LINK_COLOR, recordWatchlistHistory, UNIVERSE_WATCHLIST_ID, watchLocalDate, watchSourceKey } from './marketData.ts';
import { PREVIEW_DAILY_BARS, PREVIEW_BREADTH_BARS, PREVIEW_EXTREME_COMPANIES, PREVIEW_MARKET, PREVIEW_STAGE_BARS, PREVIEW_STAGE_COMPANIES, previewBreadthStageBars, withPreviewData } from './marketPreview.ts';
import type { MarketData, UpdateMarket, WatchFlag, WatchSource } from './marketData.ts';
import { MetricsPanel } from './MetricsPanel.tsx';
import { ChartComparison } from './MarketChart.tsx';
import { AiTerminal, AiTerminalNewChat } from './AiTerminal.tsx';
import type { AiTerminalState } from './aiTerminal.ts';
import { PREVIEW_NAAIM_PRICES, PREVIEW_NAAIM_REPORTS } from './naaimExposurePreview.ts';
import { CotMarketPicker, CotPositioning } from './CotPositioning.tsx';
import { PREVIEW_COT_MARKETS } from './cotPositioningPreview.ts';
import { MarketBrief } from './MarketBrief.tsx';
import { AnalystRatings, AnalystRatingsToolbar } from './AnalystRatings.tsx';
import { defaultAnalystRatings } from './analystRatings.ts';
import type { AnalystRatingsSettings } from './analystRatings.ts';
import { TopMovers, TopMoversToolbar } from './TopMovers.tsx';
import { defaultTopMovers } from './topMovers.ts';
import type { TopMoversSettings } from './topMovers.ts';
import { AddOpenPosition, OpenPositionColumns, OpenPositions } from './OpenPositions.tsx';
import './journalDemo.css';
import '../chart/chart.css';
import { JournalControls } from './JournalControls.tsx';
import { JournalOverview, isJournalOverview } from './JournalOverview.tsx';
import { easternCalendarDate } from './calendarDates.ts';
import { buildJournalDemo } from './journalDemo.ts';
import { allJournalDates, journalTradesInRange } from './journalView.ts';
import type { JournalRange } from './journalView.ts';
import { journalSummary } from './journalAnalytics.ts';
import { JournalNotebookPanel } from './JournalNotebook.tsx';
import { SharedNotes } from './SharedNotes.ts';
import { TeamPanel } from './TeamPanel.tsx';
import type { TeamProfile, TeamWorkspace } from './teams.ts';
import { useNoteCapture } from './NoteCapture.tsx';
import { emptyNotebook } from './journalLibrary.ts';
import { ModelBooksPanel } from './ModelBooks.tsx';
import type { JournalNotebook, ModelBook } from './journalLibrary.ts';
import { AddJournalTrade, JournalTrades } from './JournalTrades.tsx';
import type { JournalTrade } from './journalTrades.ts';
import { defaultOpenPositions } from './openPositions.ts';
import type { OpenPosition, OpenPositionsSettings } from './openPositions.ts';
import { IndustryRanks, IndustryRanksToolbar } from './IndustryRanks.tsx';
import { defaultIndustryRanks } from './industryRanks.ts';
import type { IndustryRanksSettings } from './industryRanks.ts';
import { Seasonality, SeasonalityControls, SeasonalityStyleSetting } from './Seasonality.tsx';
import { AaiiSentiment } from './AaiiSentiment.tsx';
import { Grotection, GrotectionMarker, GrotectionSettingsPanel } from './Grotection.tsx';
import { DexFlow, DexFlowControls } from './DexFlow.tsx';
import { DexRelativeVolume } from './DexRelativeVolume.tsx';
import { News, NewsControls } from './News.tsx';
import { XFeed } from './XFeed.tsx';
import { LargeTransferControls, LargeTransfers } from './LargeTransfers.tsx';
import { MarketStatusBoard, MarketStatusMarker, MarketStatusSettings } from './MarketStatus.tsx';
import { WorldMapBoard, WorldMapControls } from './WorldMap.tsx';
import { LiquidityDepth, LiquidityDepthControls } from './LiquidityDepth.tsx';
import { OnChainCvd } from './OnChainCvd.tsx';
import { WhaleFlow, WhaleFlowControls } from './WhaleFlow.tsx';
import { CustomIndexMarker, CustomIndexPanel, CustomIndexSettings } from './CustomIndexPanel.tsx';
import type { CustomIndex } from './customIndex.ts';
import type { GrotectionSettings } from './grotection.ts';
import type { DexFlowSettings } from './dexFlow.ts';
import type { TransferSettings } from './largeTransfers.ts';
import type { MarketStatusSettings as MarketStatusChoice } from './marketHours.ts';
import type { WorldMapSettings } from './worldMarkets.ts';
import type { DepthSettings } from './liquidityDepth.ts';
import type { WhaleSettings } from './whaleFlow.ts';
import type { NewsSettings } from './news.ts';
import { CreditQuadrants } from './CreditQuadrants.tsx';
import { EconomicQuadrants } from './EconomicQuadrants.tsx';
import { FearGreed } from './FearGreed.tsx';
import { defaultSeasonality } from './seasonality.ts';
import type { SeasonalitySettings } from './seasonality.ts';
import { PerformanceChart, PerformanceChartToolbar } from './PerformanceChart.tsx';
import type { PerformanceSettings } from './performanceChart.ts';
import { HeatMap, HeatMapToolbar } from './HeatMap.tsx';
import type { HeatMapSettings } from './heatMap.ts';
import { BubbleChart } from './BubbleChart.tsx';
import { MarketBreadth } from './MarketBreadth.tsx';
import { EarningsCalendar } from './EarningsCalendar.tsx';
import { ReportsPanel, ReportsPicker } from './ReportsPanel.tsx';
import { reportScreens } from './reports.ts';
import { PositionSizeCalculator, PositionSizeLink } from './PositionSizeCalculator.tsx';
import { defaultPositionSize } from './positionSize.ts';
import type { PositionSizeSettings } from './positionSize.ts';
import { AlertsPanel } from './AlertsPanel.tsx';
import type { AssetAlert, AssetAlertTrigger } from './assetAlerts.ts';
import { EconomicCalendar, EconomicCalendarControls } from './EconomicCalendar.tsx';
import { defaultEconomicSettings } from './economicCalendar.ts';
import type { EconomicSettings } from './economicCalendar.ts';
import { previewEconomicEvents } from './economicCalendarPreview.ts';
import { defaultEarningsSettings } from './earningsCalendar.ts';
import { previewEarnings } from './earningsCalendarPreview.ts';
import { ThemeTracker, ThemeTrackerPeriods, ThemeTrackerSettingsPanel } from './ThemeTracker.tsx';
import { defaultThemeTracker } from './themeTracker.ts';
import type { ThemeTrackerSettings } from './themeTracker.ts';
import { PREVIEW_THEME_BASKETS, PREVIEW_THEME_QUOTES } from './themeTrackerPreview.ts';
import { NewHighsLows, NewHighsLowsFilter } from './NewHighsLows.tsx';
import { defaultNewHighsLows } from './newHighsLows.ts';
import type { NewHighsLowsSettings } from './newHighsLows.ts';
import { StageAnalysis, StageClassification, StageDisplaySettings } from './StageAnalysis.tsx';
import { defaultStageAnalysis } from './stageAnalysis.ts';
import type { StageAnalysisSettings } from './stageAnalysis.ts';
import { NotesPanel } from './NotesPanel.tsx';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import { usePanelPopups } from './usePanelPopups.ts';
import { closestGap, panelGaps } from './engine/joinedDividers.ts';
import type { JoinedDivider } from './engine/joinedDividers.ts';
import { useJoinedResize } from './useJoinedResize.ts';
import { SeparatorActions } from './SeparatorActions.tsx';
import type { SeparatorOrientation } from './SeparatorActions.tsx';
import { PanelHeader } from './PanelHeader.tsx';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';
import { appsWithCustomEntries } from './catalog.ts';
import type { CatalogApp, CatalogEntry, CatalogPreferences } from './catalog.ts';
import { addPanel, DEFAULT_GRID, GRID_PANEL_DRAG, newPanelPlacement, RESIZE_EDGES, useGridGestures, type ResizeEdge } from './engine/index.ts';

const ChartPanel = lazy(() => import('../chart/ChartPanel.tsx'));
const NaaimExposure = lazy(() => import('./NaaimExposure.tsx'));

const separatorAxis = (panel: DashboardPanel) => panel.separatorOrientation === 'vertical' ? 'x' : 'y';

function separatorGap(panel: DashboardPanel, gaps: readonly JoinedDivider[]) {
  const axis = separatorAxis(panel);
  return gaps.find(gap => gap.axis === axis && gap.id === panel.separatorBetween) ?? closestGap(panel, axis, gaps);
}

const NO_PANELS: DashboardPanel[] = [];
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'from the top edge', s: 'from the bottom edge', e: 'from the right edge', w: 'from the left edge',
  ne: 'from the top-right corner', nw: 'from the top-left corner', se: 'from the bottom-right corner', sw: 'from the bottom-left corner',
};

/** Grade de painéis e catálogo de Add Apps. */
export function DashboardGrid({ dashboard, apply, undo, alerts, alertHistory, openPositions, journalTrades, journalRange = allJournalDates, journalDemo, journalActions, journalNotebook, journalModelBooks, journalMarket, aiTerminal, teams, teamDashboards, teamProfile, teamAccount, onOpenTeamProfile, catalogAnchor, onCatalog, onToggleCatalog, customApps, catalogPreferences, chartLibrary = DEFAULT_CHART_LIBRARY, drawingSources = [], layout = DEFAULT_PREFERENCES, onPreference, onOpenAppPage, themeSettings, appSounds }: {
  dashboard: LocatedDashboard;
  alerts?: AssetAlert[];
  alertHistory?: AssetAlertTrigger[];
  openPositions?: OpenPosition[];
  journalTrades?: JournalTrade[];
  journalRange?: JournalRange;
  journalDemo?: boolean;
  journalActions?: { onDemo: (value: boolean) => void; onRange: (range: JournalRange) => void };
  journalNotebook?: JournalNotebook;
  journalModelBooks?: ModelBook[];
  journalMarket?: MarketData;
  aiTerminal?: AiTerminalState;
  teams?: TeamWorkspace;
  teamDashboards?: readonly LocatedDashboard[];
  teamProfile?: Profile;
  teamAccount?: TeamProfile;
  onOpenTeamProfile?: () => void;
  apply: ApplyAction;
  undo?: () => Promise<boolean>;
  catalogAnchor: HTMLElement | null;
  customApps?: CatalogEntry[];
  catalogPreferences?: CatalogPreferences;
  chartLibrary?: ChartLibrary;
  drawingSources?: readonly DrawingSource[];
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: (key: DashboardPreference, value: boolean, scope: PreferenceScope) => void;
  onCatalog: (anchor: HTMLElement | null) => void;
  themeSettings: ReactNode;
  appSounds?: boolean;
  onOpenAppPage: (page: 'builder' | 'public-library') => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const demoJournal = useMemo(() => journalDemo ? buildJournalDemo(easternCalendarDate()) : undefined, [journalDemo]);
  const journalRows = useMemo(() => journalTradesInRange(demoJournal?.trades ?? journalTrades ?? [], journalRange),
    [journalTrades, journalRange, demoJournal]);
  const journalStats = useMemo(() => journalSummary(journalRows), [journalRows]);
  const journalHistory = demoJournal?.history ?? journalMarket ?? PREVIEW_MARKET;
  const journalSymbol = (demoJournal ? undefined : journalMarket?.symbol) ?? Object.keys(journalHistory.priceHistory ?? journalHistory.priceBars ?? {})[0];
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [panels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  const primaryJournalPanel = journalActions && (
    panels.find(panel => ['journal-performance', 'journal-trades', 'journal-notebook', 'journal-model-books'].includes(panel.kind))
    ?? panels.find(panel => isJournalOverview(panel.kind))
  );
  const market = useMemo(() => dashboard.marketData ? withPreviewData(dashboard.marketData) : PREVIEW_MARKET, [dashboard.marketData]);
  const symbol = market.symbol ?? null;
  const cotMarkets = market.cotMarkets ?? PREVIEW_COT_MARKETS;
  const updateMarket: UpdateMarket = useCallback((update, options) => apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id, ...options,
    update: current => recordWatchlistHistory(update(withPreviewData(current)), watchLocalDate()),
  }), [apply, dashboard.folderId, dashboard.id]);
  const calendarToday = watchLocalDate();
  const earningsEvents = useMemo(() => previewEarnings(calendarToday), [calendarToday]);
  const economicEvents = useMemo(() => previewEconomicEvents(calendarToday), [calendarToday]);
  const selectSymbol = (symbol: string) => void updateMarket(current => current.symbol === symbol ? current : { ...current, symbol }, { undoable: false });
  const chartSync = useMemo(() => new ChartSyncGroup(), [dashboard.id]);
  const chartCount = panels.filter(panel => panel.kind === 'chart').length;
  const chartSymbols = useMemo(() => {
    const companies = market.companies ?? {};
    const tickers = new Set<string>([
      ...market.lists.flatMap(list => list.symbols),
      ...Object.keys(market.watchMetrics ?? {}),
      ...Object.keys(companies),
    ]);
    return [...tickers].sort().map(ticker => ({ ticker, theme: companies[ticker]?.theme }));
  }, [market.lists, market.watchMetrics, market.companies]);
  // Empresa do ativo para a marca d'água do gráfico. O Eagle não guarda nome de empresa;
  // Industry vem do tema e Type da classe do ativo, que são os campos equivalentes aqui.
  const chartCompany = (data: MarketData, ticker: string | null): ChartCompany | undefined => {
    const info = ticker ? data.companies?.[ticker] : undefined;
    return info && { description: info.history, sector: info.sector, industry: info.industry ?? info.theme, type: info.assetClass };
  };
  // Grupos de link por cor: o grupo amarelo (padrão) usa `symbol`; as demais cores usam `linkSymbols`.
  const symbolFor = (color: WatchFlag): string | null =>
    (color === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[color]) ?? null;
  const selectSymbolFor = (color: WatchFlag) => (symbol: string) => void updateMarket(current => {
    if (color === DEFAULT_LINK_COLOR) return current.symbol === symbol ? current : { ...current, symbol };
    return current.linkSymbols?.[color] === symbol ? current
      : { ...current, linkSymbols: { ...current.linkSymbols, [color]: symbol } };
  }, { undoable: false });
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const reportOptions = useMemo(() => reportScreens(market), [market]);
  /* Só as watchlists com papéis servem de universo para o Grotection, My Indexes e News. */
  const grotectionLists = useMemo(() =>
    market.lists.filter(list => list.symbols.length)
      .map(list => ({ id: list.id, name: list.name, symbols: list.symbols })), [market.lists]);
  const [reportPicker, setReportPicker] = useState<{ id: string; anchor: HTMLButtonElement; point?: { x: number; y: number } }>();
  const [separatorMenu, setSeparatorMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const apps = useMemo(() => appsWithCustomEntries(customApps), [customApps]);
  const byKind = useMemo(() => new Map(apps.map(app => [app.kind, app])), [apps]);
  const appName = (kind: string) => byKind.get(kind)?.name ?? kind;
  const catalogOpen = catalogAnchor !== null;
  const { joined, verticalScroll } = layout;
  const panelPopups = usePanelPopups(panels.map(panel => panel.id));
  const noteCapture = useNoteCapture(journalNotebook ?? emptyNotebook, apply);

  const gaps = useMemo(() => panelGaps(panels.filter(panel => !panelPopups.popups.has(panel.id))), [panels, panelPopups.popups]);
  const save = (next: DashboardPanel[]) => startTransition(async () => {
    const nextGaps = panelGaps(next);
    next = next.map(panel => {
      if (panel.kind !== 'separator') return panel;
      const previous = panels.find(item => item.id === panel.id);
      if (!previous || previous === panel ||
        (previous.x === panel.x && previous.y === panel.y && previous.w === panel.w && previous.h === panel.h &&
          previous.separatorOrientation === panel.separatorOrientation)) return panel;
      return { ...panel, separatorBetween: closestGap(panel, separatorAxis(panel), nextGaps)?.id };
    });
    showPanels(next);
    await apply({ type: 'set-dashboard-panels', folderId: dashboard.folderId, id: dashboard.id, panels: next });
  });
  const joinedResize = useJoinedResize(joined ? panels : NO_PANELS, (divider, delta, next) => startTransition(async () => {
    showPanels(next);
    await apply({ type: 'resize-joined-divider', folderId: dashboard.folderId, id: dashboard.id,
      dividerId: divider.id, position: divider.position, delta });
  }));
  const grid = useGridGestures({
    panels: joined ? joinedResize.panels : panels, onChange: save, insertion, gap: joined ? 0 : 6, disabled: joined,
    viewportMode: verticalScroll ? 'scroll' : 'fit',
  });

  function closeCatalog() {
    const opener = catalogAnchor?.isConnected ? catalogAnchor : document.querySelector<HTMLElement>('.topbar-add-apps');
    opener?.focus();
    onCatalog(null);
  }

  const selectableGaps = joined ? joinedResize.dividers : gaps;
  const joinedHighlights = new Set(joined ? panels.filter(panel => panel.kind === 'separator')
    .map(panel => separatorGap(panel, joinedResize.dividers)?.id) : []);
  const selectedSeparator = separatorMenu && panels.find(panel => panel.id === separatorMenu.id);

  function rotateSeparator(panel: DashboardPanel, orientation: SeparatorOrientation) {
    const w = Math.min(DEFAULT_GRID.columns, panel.h);
    const h = Math.min(grid.rows, panel.w);
    if (!gaps.some(gap => gap.axis === (orientation === 'vertical' ? 'x' : 'y'))) return;
    save(panels.map(item => item.id === panel.id ? { ...item, separatorOrientation: orientation, w, h,
      x: Math.min(item.x, DEFAULT_GRID.columns - w), y: Math.min(item.y, grid.rows - h) } : item));
  }

  function newAppPanel(app: CatalogApp, rect: Pick<DashboardPanel, 'x' | 'y' | 'w' | 'h'>): DashboardPanel {
    const panel = { id: crypto.randomUUID(), kind: app.kind, ...rect };
    if (app.kind !== 'seasonality') return panel;
    const ticker = symbol ?? market.lists.find(list => list.id === UNIVERSE_WATCHLIST_ID)?.symbols[0];
    return { ...panel, seasonality: { ...defaultSeasonality, ticker } };
  }

  function add(app: CatalogApp) {
    if (app.kind === 'separator') {
      const gap = selectableGaps.find(candidate => !panels.some(panel => panel.kind === 'separator' && separatorGap(panel, selectableGaps)?.id === candidate.id))
        ?? selectableGaps[0];
      if (!gap) return;
      const vertical = gap.axis === 'x';
      const w = vertical ? 1 : Math.max(1, gap.end - gap.start);
      const h = vertical ? Math.max(1, gap.end - gap.start) : 1;
      const x = vertical ? Math.min(DEFAULT_GRID.columns - 1, Math.floor(gap.position)) : gap.start;
      const y = vertical ? gap.start : Math.min(grid.rows - 1, Math.floor(gap.position));
      save([...panels, { id: crypto.randomUUID(), kind: app.kind, overlay: true, separatorBetween: gap.id,
        separatorOrientation: vertical ? 'vertical' : 'horizontal', x, y, w, h }]);
      return;
    }
    if (joined) return;
    const { rect, split } = newPanelPlacement(panels, app.w, app.h, verticalScroll ? { ...DEFAULT_GRID, rows: grid.rows } : DEFAULT_GRID);
    save(addPanel(panels, newAppPanel(app, rect), split));
  }

  function startCatalogDrag(event: DragEvent<HTMLButtonElement>, app: CatalogApp) {
    if (joined) return;
    const panel = newAppPanel(app, { x: 0, y: 0, w: app.w, h: app.h });
    event.dataTransfer.setData(GRID_PANEL_DRAG, panel.id);
    event.dataTransfer.effectAllowed = 'copyMove';
    setInsertion(panel);
  }

  function linePosition(panel: DashboardPanel, gap: JoinedDivider) {
    const vertical = gap.axis === 'x';
    const length = Math.min(vertical ? panel.h : panel.w, gap.end - gap.start);
    const start = Math.max(gap.start, Math.min(gap.end - length, vertical ? panel.y : panel.x));
    const percent = (columns: number) => columns / DEFAULT_GRID.columns * 100 + '%';
    return vertical ? {
      left: percent(gap.position), top: start * grid.rowHeight, width: 6, height: length * grid.rowHeight,
    } : {
      left: percent(start), top: gap.position * grid.rowHeight, width: percent(length), height: 6,
    };
  }

  return <SharedNotes value={journalNotebook ?? emptyNotebook}>
    {/* The scrollable viewport sets the row height; the grid container must be its direct child. */}
    <div className="dashboard-grid-viewport" data-catalog-open={catalogOpen || undefined} data-scroll={verticalScroll || undefined}>
      <section ref={grid.containerRef} className="dashboard-grid" aria-label={`Panels for ${dashboard.name}`}
        data-gesture={grid.gesture} data-joined={joined || undefined} style={grid.containerStyle} {...grid.containerProps}>
        {!panels.length && !grid.adding && <div className="dashboard-grid-empty">
          <AddAppsButton placement="empty-dashboard" expanded={catalogOpen} onOpen={onToggleCatalog} />
        </div>}
        {grid.items.map(({ panel, rect, state }) => {
          if (panel.kind === 'separator') {
            if (joined) return null;
            const current = state === 'resize' ? { ...panel, separatorBetween: undefined } : { ...panel, ...rect };
            const gap = separatorGap(current, gaps);
            if (!gap) return null;
            const active = separatorMenu?.id === panel.id;
            const orientation = panel.separatorOrientation ?? 'horizontal';
            return <article key={panel.id} className="dashboard-grid-separator" style={linePosition(current, gap)} data-state={state} data-orientation={orientation}
              aria-label="Separator" data-kind="separator">
              <hr aria-label="Dashboard separator" aria-orientation={orientation} />
              <button type="button" className="separator-move" aria-label="Move separator" {...grid.moveHandleProps(panel.id)} />
              {(orientation === 'vertical' ? ['n', 's'] as const : ['w', 'e'] as const).map(edge => <button key={edge} type="button"
                className={`grid-panel-resize grid-panel-resize-${edge}`} aria-label={`Resize separator ${EDGE_LABELS[edge]}`}
                {...grid.resizeHandleProps(panel.id, edge)} />)}
              <MoreActionsButton label="Separator options" expanded={active} onClick={event => {
                setSeparatorMenu(active ? undefined : { id: panel.id, anchor: event.currentTarget });
              }} />
            </article>;
          }
          const app = byKind.get(panel.kind);
          const name = app?.name ?? panel.kind;
          const title = name;
          const content = app ? `${title} under construction` : `App "${panel.kind}" unavailable`;
          const size = panel.size ?? (panel.large ? 'large' : 'normal');
          const watchlist = panel.kind === 'watchlist';
          const linkable = watchlist || panel.kind === 'chart' || panel.kind === 'fundamentals' || panel.kind === 'notes';
          const linkColor = panel.color ?? DEFAULT_LINK_COLOR;
          const panelSymbol = symbolFor(linkColor);
          const panelSelectSymbol = linkColor === DEFAULT_LINK_COLOR ? selectSymbol : selectSymbolFor(linkColor);
          const setPanelColor = (color: WatchFlag) => void apply({
            type: 'set-panel-color', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, color,
          });
          const extremes = panel.kind === 'new-highs-lows' ? panel.newHighsLows ?? defaultNewHighsLows : undefined;
          const setExtremes = (newHighsLows: NewHighsLowsSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, newHighsLows } : item));
          const marketStage = panel.kind === 'stage-analysis' ? panel.stageAnalysis ?? defaultStageAnalysis : undefined;
          const setMarketStage = (stageAnalysis: StageAnalysisSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, stageAnalysis } : item));
          const themeTracker = panel.kind === 'theme-tracker' ? panel.themeTracker ?? defaultThemeTracker : undefined;
          const setThemeTracker = (themeTracker: ThemeTrackerSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, themeTracker } : item));
          const economic = panel.kind === 'economic-calendar' ? panel.economicCalendar ?? defaultEconomicSettings : undefined;
          const setEconomic = (economicCalendar: EconomicSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, economicCalendar } : item));
          const positionSize = panel.kind === 'position-size-calculator' ? panel.positionSize ?? defaultPositionSize : undefined;
          const setPositionSize = (positionSize: PositionSizeSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, positionSize } : item));
          const setHeatMap = (heatMap: HeatMapSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, heatMap } : item));
          const setPerformanceChart = (performanceChart: PerformanceSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, performanceChart } : item));
          const seasonality = panel.kind === 'seasonality' ? panel.seasonality ?? defaultSeasonality : undefined;
          const setGrotection = (grotection: GrotectionSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, grotection } : item));
          const setNews = (news: NewsSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, news } : item));
          const setDexFlow = (dexFlow: DexFlowSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, dexFlow } : item));
          const setCvd = (cvd: DexFlowSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, cvd } : item));
          const setRvol = (rvol: DexFlowSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, rvol } : item));
          const setWhale = (whale: WhaleSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, whale } : item));
          const setDepth = (depth: DepthSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, depth } : item));
          const setTransfers = (transfers: TransferSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, transfers } : item));
          const setMarketStatus = (marketStatus: MarketStatusChoice) =>
            save(panels.map(item => item.id === panel.id ? { ...item, marketStatus } : item));
          const setWorldMap = (worldMap: WorldMapSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, worldMap } : item));
          const setCustomIndexId = (customIndexId: string) =>
            save(panels.map(item => item.id === panel.id ? { ...item, customIndexId } : item));
          const setCustomIndexes = (customIndexes: CustomIndex[]) =>
            void updateMarket(current => ({ ...current, customIndexes }));
          const setSeasonality = (seasonality: SeasonalitySettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, seasonality } : item));
          const industryRanks = panel.kind === 'industry-ranks' ? panel.industryRanks ?? defaultIndustryRanks : undefined;
          const setIndustryRanks = (industryRanks: IndustryRanksSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, industryRanks } : item));
          const positionList = panel.kind === 'open-positions' ? panel.openPositions ?? defaultOpenPositions : undefined;
          const setPositionList = (openPositions: OpenPositionsSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, openPositions } : item));
          const cotMarket = panel.kind === 'cot-positioning'
            ? cotMarkets.find(item => item.id === panel.cotMarketId) ?? cotMarkets[0] : undefined;
          const analystRatings = panel.kind === 'upgrades-downgrades' ? panel.analystRatings ?? defaultAnalystRatings : undefined;
          const setAnalystRatings = (analystRatings: AnalystRatingsSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, analystRatings } : item));
          const topMovers = panel.kind === 'top-movers' ? panel.topMovers ?? defaultTopMovers : undefined;
          const setTopMovers = (topMovers: TopMoversSettings) =>
            save(panels.map(item => item.id === panel.id ? { ...item, topMovers } : item));
          const reports = panel.kind === 'reports';
          const reportSourceKeys = panel.reportSources && new Set(panel.reportSources.map(watchSourceKey));
          const selectedReports = reportSourceKeys ? reportOptions.filter(source => reportSourceKeys.has(watchSourceKey(source))) : [];
          const activeReportPicker = reportPicker?.id === panel.id ? reportPicker : undefined;
          const setReportSources = (reportSources: WatchSource[]) =>
            save(panels.map(item => item.id === panel.id ? { ...item, reportSources } : item));
          const openReportPicker = (anchor: HTMLButtonElement, fromBody = false) => {
            if (activeReportPicker) { setReportPicker(undefined); return; }
            const rect = fromBody ? anchor.getBoundingClientRect() : undefined;
            setReportPicker({ id: panel.id, anchor, point: rect && { x: rect.left, y: rect.bottom } });
          };
          const sidebarSize = panel.watchlistSidebarSize ?? size;
          const setWatchlistSize = (part: 'table' | 'sidebar', size: PanelSize) => void apply({
            type: 'set-watchlist-size', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, part, size,
          });
          const popup = panelPopups.popups.get(panel.id);
          const floating = popup?.mode === 'floating' ? panelPopups.floatingHandlers(panel.id, popup) : undefined;
          const scale = dashboardScale(document);
          const style = popup?.mode === 'window' ? undefined : popup?.mode === 'floating'
            ? { left: popup.left / scale, top: popup.top / scale, width: popup.width / scale, height: popup.height / scale,
                zIndex: 10 + [...panelPopups.popups.keys()].indexOf(panel.id) }
            : grid.position(rect);
          const canCapture = panel.kind !== 'notes' && panel.kind !== 'journal-notebook' && panel.kind !== 'team';
          const header = (controls?: ChartHeaderControls, actions?: ReactNode) => <PanelHeader title={title} chartTools={controls}
              noteCapture={canCapture ? {
                arm: panel.kind === 'x-feed' ? undefined : anchor => noteCapture.arm(anchor, title),
                paste: anchor => noteCapture.paste(anchor, title),
              } : undefined}
              color={linkable ? linkColor : undefined} onColor={linkable ? setPanelColor : undefined}
              onPopup={(mode, anchor) => panelPopups.open(panel.id, title, mode, anchor)}
              onDock={popup ? () => panelPopups.dock(panel.id) : undefined}
              move={floating?.move ?? (joined || popup ? undefined : grid.moveHandleProps(panel.id))} size={size}
              onSize={watchlist ? size => setWatchlistSize('table', size) : joined ? undefined :
                size => save(panels.map(item => item.id === panel.id ? { ...item, size, large: undefined } : item))}
              sidebarSize={watchlist ? { size: sidebarSize, setSize: size => setWatchlistSize('sidebar', size) } : undefined}
              headerActions={actions ?? (panel.kind === 'ai-terminal' ? <AiTerminalNewChat apply={apply} />
                : extremes ? <NewHighsLowsFilter settings={extremes} onSettings={setExtremes} />
                : marketStage ? <StageClassification settings={marketStage} onSettings={setMarketStage} />
                : themeTracker ? <ThemeTrackerPeriods period={themeTracker.period} onPeriod={period => {
                  if (period !== themeTracker.period) setThemeTracker({ ...themeTracker, period });
                }} /> : economic ? <EconomicCalendarControls events={economicEvents} today={calendarToday}
                  settings={economic} onSettings={setEconomic} /> : positionSize ? <PositionSizeLink data={market}
                  selected={symbol} settings={positionSize} onSettings={setPositionSize} />
                : cotMarket ? <CotMarketPicker market={cotMarket} markets={cotMarkets}
                  onSelect={cotMarketId => save(panels.map(item => item.id === panel.id ? { ...item, cotMarketId } : item))} />
                : analystRatings ? <AnalystRatingsToolbar data={market} settings={analystRatings} onSettings={setAnalystRatings} />
                : topMovers ? <TopMoversToolbar data={market} settings={topMovers} onSettings={setTopMovers} />
                : primaryJournalPanel?.id === panel.id && journalActions ? <>
                  {panel.kind === 'journal-trades' && !journalDemo && <AddJournalTrade apply={apply} />}
                  <JournalControls range={journalRange} demo={!!journalDemo} {...journalActions}
                    showFilters={panel.kind === 'journal-trades' || isJournalOverview(panel.kind)} />
                </> : panel.kind === 'journal-trades' && !journalDemo ? <AddJournalTrade apply={apply} />
                : positionList ? <AddOpenPosition initialTicker={symbol ?? undefined} apply={apply} />
                : industryRanks ? <IndustryRanksToolbar data={market} settings={industryRanks} onSettings={setIndustryRanks} />
                : seasonality ? <SeasonalityControls settings={seasonality} onSettings={setSeasonality} preview />
                : panel.kind === 'grotection'
                  ? <GrotectionMarker settings={panel.grotection} lists={grotectionLists} />
                : panel.kind === 'news'
                  ? <NewsControls settings={panel.news} onSettings={setNews} lists={grotectionLists} />
                : panel.kind === 'dex-volume'
                  ? <DexFlowControls settings={panel.dexFlow} onSettings={setDexFlow} />
                : panel.kind === 'on-chain-cvd'
                  ? <DexFlowControls settings={panel.cvd} onSettings={setCvd} />
                : panel.kind === 'dex-rvol'
                  ? <DexFlowControls settings={panel.rvol} onSettings={setRvol} />
                : panel.kind === 'whale-volume'
                  ? <WhaleFlowControls settings={panel.whale} onSettings={setWhale} />
                : panel.kind === 'dex-depth'
                  ? <LiquidityDepthControls settings={panel.depth} onSettings={setDepth} />
                : panel.kind === 'large-transfers'
                  ? <LargeTransferControls settings={panel.transfers} onSettings={setTransfers} />
                : panel.kind === 'market-status'
                  ? <MarketStatusMarker settings={panel.marketStatus} />
                : panel.kind === 'world-map'
                  ? <WorldMapControls settings={panel.worldMap} onSettings={setWorldMap} />
                : panel.kind === 'custom-index'
                  ? <CustomIndexMarker indexes={market.customIndexes} selected={panel.customIndexId} />
                : panel.kind === 'investment-clock' || panel.kind === 'credit-cycle'
                  || panel.kind === 'fear-greed' || panel.kind === 'aaii-sentiment'
                  ? <small className="seasonality-source">Simulated data</small>
                : panel.kind === 'performance-chart' ? <PerformanceChartToolbar data={market}
                  settings={panel.performanceChart} onSettings={setPerformanceChart} />
                : panel.kind === 'heat-map' ? <HeatMapToolbar data={market} settings={panel.heatMap} onSettings={setHeatMap} />
                : reports && (selectedReports.length > 0 || activeReportPicker && !activeReportPicker.point) ? <button type="button" className="market-compact-button reports-select reports-count"
                  aria-haspopup="dialog" aria-expanded={!!activeReportPicker} onClick={event => openReportPicker(event.currentTarget)}>
                  {selectedReports.length} Selected
                  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
                </button> : undefined)}
              settingsAction={panel.kind === 'market-status'
                ? <MarketStatusSettings settings={panel.marketStatus} onSettings={setMarketStatus} />
                : panel.kind === 'grotection'
                ? <GrotectionSettingsPanel settings={panel.grotection} onSettings={setGrotection} lists={grotectionLists} />
                : panel.kind === 'custom-index'
                  ? <CustomIndexSettings indexes={market.customIndexes} selected={panel.customIndexId}
                    onSelect={setCustomIndexId} onIndexes={setCustomIndexes} lists={grotectionLists} />
                : seasonality ? <SeasonalityStyleSetting settings={seasonality} onSettings={setSeasonality} />
                : extremes ? <label className="market-extremes-view-setting">View
                <select aria-label="View" value={extremes.view} onChange={event => {
                  setExtremes({ ...extremes, view: event.currentTarget.value === 'chart' ? 'chart' : 'list' });
                }}>
                  <option value="list">List</option><option value="chart">Chart</option>
                </select>
              </label> : marketStage ? <StageDisplaySettings settings={marketStage} onSettings={setMarketStage} />
                : positionList ? <OpenPositionColumns settings={positionList} onSettings={setPositionList} />
                : themeTracker ? <ThemeTrackerSettingsPanel data={market} settings={themeTracker} onSettings={setThemeTracker} update={updateMarket} />
                : watchlist ? <><button type="button" role="menuitem" tabIndex={-1} onClick={() => {
                void updateMarket(current => ({ ...current, treeOnRight: !current.treeOnRight }));
              }}>Move sidebar to the {market.treeOnRight ? 'left' : 'right'}</button>
              <button type="button" role="menuitemcheckbox" aria-checked={Boolean(market.treeResizable)} tabIndex={-1}
                onClick={() => void updateMarket(current => ({ ...current, treeResizable: !current.treeResizable }))}>Resize sidebar by dragging</button></> : undefined}
              onDelete={joined ? undefined : () => { panelPopups.dock(panel.id); save(panels.filter(item => item.id !== panel.id)); }} />;
          const article = <article key={panel.id} className="grid-panel" data-kind={panel.kind} data-size={size}
            data-panel-id={panel.id} data-note-capture={noteCapture.isArmed(panel.id) || undefined}
            onKeyDown={event => {
              if (event.key === 'Escape') noteCapture.disarm();
              if (popup?.mode === 'window' && undo) handleUndoShortcut(event.nativeEvent, undo);
            }}
            aria-label={title} data-state={state} data-popup={popup?.mode} style={style}
            onPointerDownCapture={event => { floating?.raise(); if (canCapture) noteCapture.start(event, title); }}
            onPointerMoveCapture={canCapture ? noteCapture.drag : undefined}
            onPointerUpCapture={canCapture ? noteCapture.finish : undefined}
            onClickCapture={canCapture ? noteCapture.stopSelectionClick : undefined}
            onDragStartCapture={canCapture ? event => {
              if ((event.target as Element).closest('.grid-panel-content img')) event.preventDefault();
            } : undefined}
            onPointerMove={floating?.onPointerMove} onPointerUp={floating?.finish}
            onLostPointerCapture={floating?.finish} onPointerCancel={event => { noteCapture.cancel(); floating?.finish(event); }}>
            {panel.kind === 'chart' ? <Suspense fallback={<>{header()}<p className="grid-panel-placeholder" role="status">Loading chart…</p></>}>
              <ChartPanel symbol={panelSymbol} header={header} settings={panel.chartSettings ?? DEFAULT_CHART} library={withDefaultActions(chartLibrary)}
                panelId={panel.id} size={size} selectSymbol={panelSelectSymbol} searchSymbols={chartSymbols} syncGroup={chartSync} syncSettings={dashboard.chartSync}
                company={chartCompany(market, panelSymbol)} dashboardId={dashboard.id} drawingSources={drawingSources}
                openDrawingSource={async (source, key) => {
                  if (key.startsWith('symbol:')) await apply({ type: 'update-chart-settings', folderId: source.folderId,
                    id: source.dashboardId, panelId: source.chartId, update: current => current, symbol: key.slice(7) });
                  if (source.dashboardId !== dashboard.id) await apply({ type: 'select-dashboard', id: source.dashboardId });
                }}
                setSync={chartCount > 1 ? (key, enabled) => void apply({ type: 'set-chart-sync', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, key, enabled }) : undefined}
                applyToDashboard={chartCount > 1 ? section => void apply({ type: 'apply-chart-appearance', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, section }) : undefined}
                update={(update, symbol) => apply({ type: 'update-chart-settings', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, update, symbol })}
                updateLibrary={update => void apply({ type: 'update-chart-library', update })} />
            </Suspense> : panel.kind === 'x-feed' ? <XFeed header={actions => header(undefined, actions)} /> : <>
            {header()}
            <div className="grid-panel-content">
              {panel.kind === 'fundamentals' ? <MetricsPanel symbol={panelSymbol} data={market} update={updateMarket} />
                : panel.kind === 'notes' ? <NotesPanel symbol={panelSymbol} data={market} selectSymbol={panelSelectSymbol} update={updateMarket} apply={apply} />
                : panel.kind === 'watchlist' ? <WatchlistPanel apply={apply} tableSize={size} sidebarSize={sidebarSize} floating={popup?.mode === 'floating'} data={market} symbol={panelSymbol} selectSymbol={panelSelectSymbol} update={updateMarket} />
                : panel.kind === 'bubble-chart' ? <BubbleChart data={market} symbol={symbol} selectSymbol={selectSymbol} settings={panel.bubbleChart}
                  onSettings={bubbleChart => save(panels.map(item => item.id === panel.id ? { ...item, bubbleChart } : item))} />
                : panel.kind === 'team' ? <TeamPanel state={teams} profile={teamProfile} account={teamAccount} onOpenProfile={onOpenTeamProfile} notebook={journalNotebook}
                  dashboards={teamDashboards ?? [dashboard]} market={market} apply={apply} />
                : panel.kind === 'ai-terminal' ? <AiTerminal data={market} state={aiTerminal} selected={symbol}
                  selectSymbol={selectSymbol} apply={apply} update={updateMarket} />
                : panel.kind === 'naaim-exposure' ? <Suspense fallback={null}><NaaimExposure reports={market.naaimReports ?? PREVIEW_NAAIM_REPORTS}
                  prices={market.naaimReports === undefined ? PREVIEW_NAAIM_PRICES : market.priceHistory}
                  preview={market.naaimReports === undefined} /></Suspense>
                : panel.kind === 'investment-clock' ? <EconomicQuadrants />
                : panel.kind === 'credit-cycle' ? <CreditQuadrants />
                : panel.kind === 'fear-greed' ? <FearGreed />
                : panel.kind === 'aaii-sentiment' ? <AaiiSentiment />
                : panel.kind === 'grotection' ? <Grotection settings={panel.grotection}
                  lists={grotectionLists} prices={market.priceHistory} />
                : panel.kind === 'custom-index' ? <CustomIndexPanel indexes={market.customIndexes}
                  selected={panel.customIndexId} prices={market.priceHistory} />
                : panel.kind === 'news' ? <News settings={panel.news} lists={grotectionLists}
                  items={market.news} onSymbol={selectSymbol} />
                : panel.kind === 'dex-volume' ? <DexFlow settings={panel.dexFlow} flow={market.dexFlow?.[panel.dexFlow?.token ?? 'WETH']} />
                : panel.kind === 'on-chain-cvd' ? <OnChainCvd settings={panel.cvd} flow={market.dexFlow?.[panel.cvd?.token ?? 'WETH']} />
                : panel.kind === 'dex-rvol' ? <DexRelativeVolume settings={panel.rvol} flow={market.dexFlow?.[panel.rvol?.token ?? 'WETH']} />
                : panel.kind === 'market-status' ? <MarketStatusBoard settings={panel.marketStatus} />
                : panel.kind === 'world-map' ? <WorldMapBoard settings={panel.worldMap} onSettings={setWorldMap} />
                : panel.kind === 'large-transfers' ? <LargeTransfers settings={panel.transfers}
                  transfers={market.largeTransfers?.[panel.transfers?.token ?? 'WETH']?.[panel.transfers?.tier ?? '100K']} />
                : panel.kind === 'dex-depth' ? <LiquidityDepth settings={panel.depth}
                  book={market.depthBooks?.[panel.depth?.token ?? 'WETH']} />
                : panel.kind === 'whale-volume' ? <WhaleFlow settings={panel.whale}
                  flow={market.whaleFlow?.[panel.whale?.token ?? 'WETH']?.[panel.whale?.tier ?? '100K']} />
                : seasonality ? <Seasonality settings={seasonality} />
                : panel.kind === 'cot-positioning' ? <CotPositioning market={cotMarket} preview={market.cotMarkets === undefined} />
                : panel.kind === 'market-brief' ? <MarketBrief snapshot={market.marketBrief} />
                : analystRatings ? <AnalystRatings data={market} settings={analystRatings} onSettings={setAnalystRatings}
                  selected={symbol} selectSymbol={selectSymbol} update={updateMarket} apply={apply} />
                : topMovers ? <TopMovers data={market} settings={topMovers} onSettings={setTopMovers}
                  selected={symbol} selectSymbol={selectSymbol} update={updateMarket} apply={apply} />
                : panel.kind === 'journal-trades' ? <JournalTrades trades={journalRows} apply={apply} history={journalHistory} demo={journalDemo || !journalMarket} readOnly={journalDemo} />
                : panel.kind === 'journal-notebook' ? <JournalNotebookPanel notebook={journalNotebook}
                  apply={apply} history={journalHistory} symbol={journalSymbol} demo={journalDemo || !journalMarket} />
                : panel.kind === 'journal-model-books' ? <ModelBooksPanel key={journalDemo ? 'demo' : 'saved'} books={demoJournal?.books ?? journalModelBooks}
                  apply={apply} history={journalHistory} symbol={journalSymbol} demo={journalDemo || !journalMarket} readOnly={journalDemo} />
                : isJournalOverview(panel.kind) ? <JournalOverview kind={panel.kind} summary={journalStats} endDate={journalRange.to}
                  history={demoJournal?.history ?? journalMarket} />
                : positionList ? <OpenPositions positions={openPositions} selected={symbol} selectSymbol={selectSymbol}
                  apply={apply} settings={positionList} onSettings={setPositionList} />
                : industryRanks ? <IndustryRanks key={industryRanks.level} data={market} settings={industryRanks}
                  onSettings={setIndustryRanks} selected={symbol} selectSymbol={selectSymbol} update={updateMarket} />
                : panel.kind === 'performance-chart' ? <PerformanceChart data={market}
                  settings={panel.performanceChart} selected={symbol} selectSymbol={selectSymbol} />
                : panel.kind === 'heat-map' ? <HeatMap data={market} selected={symbol} selectSymbol={selectSymbol}
                  settings={panel.heatMap} />
                : extremes ? <NewHighsLows bars={PREVIEW_DAILY_BARS} companies={{ ...PREVIEW_EXTREME_COMPANIES, ...market.companies }}
                  data={market} selected={symbol} selectSymbol={selectSymbol} update={updateMarket} settings={extremes} onSettings={setExtremes} />
                : marketStage ? <StageAnalysis key={marketStage.level} bars={PREVIEW_STAGE_BARS}
                  companies={{ ...PREVIEW_STAGE_COMPANIES, ...market.companies }} selected={symbol} selectSymbol={selectSymbol}
                  settings={marketStage} onSettings={setMarketStage} />
                : themeTracker ? <ThemeTracker builtIn={PREVIEW_THEME_BASKETS} quotes={PREVIEW_THEME_QUOTES}
                  data={market} settings={themeTracker} selected={symbol} selectSymbol={selectSymbol} />
                : economic ? <EconomicCalendar events={economicEvents} today={calendarToday} settings={economic} />
                : panel.kind === 'earnings-calendar' ? <EarningsCalendar events={earningsEvents} today={calendarToday}
                  settings={panel.earningsCalendar ?? defaultEarningsSettings}
                  onSettings={earningsCalendar => save(panels.map(item => item.id === panel.id ? { ...item, earningsCalendar } : item))}
                  selected={symbol} selectSymbol={selectSymbol} update={updateMarket} />
                : panel.kind === 'market-breadth' ? <MarketBreadth bars={PREVIEW_BREADTH_BARS} stageBars={previewBreadthStageBars()} />
                : positionSize ? <PositionSizeCalculator data={market} selected={symbol}
                  settings={positionSize} onSettings={setPositionSize} />
                : reports ? <ReportsPanel data={market} selected={selectedReports} expanded={!!activeReportPicker}
                  onChoose={anchor => openReportPicker(anchor, true)} />
                : panel.kind === 'alerts' ? <AlertsPanel alerts={alerts} history={alertHistory} data={market}
                  selected={symbol} selectSymbol={selectSymbol} apply={apply} />
                : <p className="grid-panel-placeholder">{content}</p>}
            </div>
            </>}
            {panel.kind === 'chart' && panelSymbol && market.comparisonSymbols?.some(ticker => ticker !== panelSymbol) &&
              <div className="market-chart-content"><ChartComparison data={market} primary={panelSymbol} /></div>}
            {activeReportPicker && <ReportsPicker anchor={activeReportPicker.anchor} point={activeReportPicker.point}
              screens={reportOptions} selected={selectedReports} onChange={setReportSources} onClose={() => setReportPicker(undefined)} />}
            {!joined && !popup && RESIZE_EDGES.map(edge => <button key={edge} type="button" className={`grid-panel-resize grid-panel-resize-${edge}`}
              aria-label={`Resize ${title} ${EDGE_LABELS[edge]}`} {...grid.resizeHandleProps(panel.id, edge)} />)}
          </article>;
          return popup?.mode === 'window' ? createPortal(article, popup.host, panel.id) : article;
        })}
        {joinedResize.dividers.map(divider => {
          if (panelPopups.popups.has(divider.before) || panelPopups.popups.has(divider.after)) return null;
          const { id, axis, position, start, end } = divider;
          const vertical = axis === 'x';
          const rect = vertical ? { id, x: position, y: start, w: 0, h: end - start }
            : { id, x: start, y: position, w: end - start, h: 0 };
          const before = panels.find(panel => panel.id === divider.before)!;
          const after = panels.find(panel => panel.id === divider.after)!;
          return <button key={id} type="button" className="joined-panel-divider" data-axis={axis}
            data-highlighted={joinedHighlights.has(id) || undefined}
            aria-label={`Resize divider between ${appName(before.kind)} and ${appName(after.kind)}`}
            style={{ ...grid.position(rect), ...(vertical ? { width: 10 } : { height: 10 }) }} {...joinedResize.handleProps(divider, grid.rowHeight)} />;
        })}
        {grid.preview?.rect.kind === 'separator' && !joined && (() => {
          const candidate = grid.preview.rect;
          const gap = closestGap(candidate, separatorAxis(candidate), gaps);
          return gap && <div className="dashboard-grid-separator" data-orientation={candidate.separatorOrientation ?? 'horizontal'}
            style={linePosition(candidate, gap)} aria-hidden="true"><hr /></div>;
        })()}
        {grid.preview && grid.preview.rect.kind !== 'separator' && <div className="grid-preview" data-invalid={grid.preview.invalid || undefined} style={grid.position(grid.preview.rect)}
          aria-hidden="true">{appName(grid.preview.rect.kind)}</div>}
      </section>
    </div>
    {separatorMenu && selectedSeparator && <SeparatorActions anchor={separatorMenu.anchor} label="Separator actions"
      orientation={selectedSeparator.separatorOrientation ?? 'horizontal'} canRotate={direction => gaps.some(gap => gap.axis === (direction === 'vertical' ? 'x' : 'y'))}
      onRotate={direction => rotateSeparator(selectedSeparator, direction)}
      onDelete={() => save(panels.filter(panel => panel.id !== selectedSeparator.id))} onClose={() => setSeparatorMenu(undefined)} />}
    {catalogOpen && <AppsCatalog onAddSeparator={selectableGaps.length ? () => add(byKind.get('separator')!) : undefined} themeSettings={themeSettings} soundsEnabled={appSounds} onOpenAppPage={onOpenAppPage} apps={apps} preferences={catalogPreferences} layout={layout} onPreference={onPreference} onAdd={add}
      onDelete={kind => apply({ type: 'delete-catalog-app', kind })} onClose={closeCatalog}
      onMove={(kind, from, to, insertion) => apply({ type: 'move-catalog-app', kind, from, to, insertion })}
      onSetExpanded={(section, expanded) => apply({ type: 'set-catalog-section', section, expanded })}
      onDragStart={startCatalogDrag} onDragEnd={() => setInsertion(undefined)} />}
    {noteCapture.overlay}
  </SharedNotes>;
}
