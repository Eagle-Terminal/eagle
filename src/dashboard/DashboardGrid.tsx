import { delivered, feedState } from '../monitor/delivery.ts';
import { dashboardScale } from '../appearance.ts';
const ProgramFrame = lazy(() => import('../builder/ProgramFrame.tsx'));
import { Fragment, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, startTransition, useMemo, useOptimistic, useRef, useState, type ComponentProps, type DragEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { MoreActionsButton, pointOf } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { AppsSettingsMenu } from './AppsSettingsMenu.tsx';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, withDefaultActions } from '../chart/chartSettings.ts';
import { ChartSyncGroup } from '../chart/chartSync.ts';
import { historyIntervalOf, historySearch, historySymbolFor, isHistorySeries, preloadHistory } from '../chart/historyPilot.ts';
import type { HistoryTimeframe } from '../chart/historyPilot.ts';
import { initialHeadBars } from '../chart/initialHead.ts';
import type { ChartLibrary } from '../chart/chartSettings.ts';
import type { ChartHeaderControls } from '../chart/ChartPanel.tsx';
import type { DrawingSource } from '../chart/DrawingTree.tsx';
import type { ChartCompany } from '../chart/chartInfo.ts';

import { AddAppsButton } from '../AddAppsButton.tsx';
import { controlOpening } from '../access/startup.ts';
import { lazyPart, preloadParts } from '../lazyPart.tsx';
import { useAssetNames } from '../useAssetNames.ts';
import { handleUndoShortcut } from '../useWorkspace.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { DashboardPanel, LocatedDashboard, PanelOptions, PanelSize, PanelWing, WingSide } from '../workspace.ts';
import { readStrategyColumns } from './strategies.ts';
import type { Strategy, StrategyFolder } from './strategies.ts';
import { AppsCatalog } from './AppsCatalog.tsx';
import { dailyMarketBars } from './marketHistory.ts';
import { DEFAULT_LINK_COLOR, DEFAULT_MARKET, marketCompanies, recordWatchlistHistory, UNIVERSE_WATCHLIST_ID, watchLocalDate, watchlistState, watchSourceKey } from './marketData.ts';
import type { MarketData, UpdateMarket, WatchFlag, WatchSource } from './marketData.ts';
import { MetricsPanel } from './MetricsPanel.tsx';
import { ChartComparison } from './MarketChart.tsx';
import { usePanelMarketData } from './usePanelMarketData.ts';
import { priceBarDate } from './marketHistory.ts';
import type { AiTerminalState } from './aiTerminal.ts';
import { CotMarketPicker, CotPositioning } from './CotPositioning.tsx';
import { useCotMarkets } from './useCotMarkets.ts';
import { MarketBrief } from './MarketBrief.tsx';
import { AnalystRatings, AnalystRatingsToolbar } from './AnalystRatings.tsx';
import { defaultAnalystRatings } from './analystRatings.ts';
import type { AnalystRatingsSettings } from './analystRatings.ts';
import { TopMovers, TopMoversToolbar } from './TopMovers.tsx';
import { defaultTopMovers } from './topMovers.ts';
import { marketCloseBrief, marketCloseMovers, validMarketClose } from './marketClose.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { useFmpResearch } from './useFmpResearch.ts';
import type { TopMoversSettings } from './topMovers.ts';
import { AddOpenPosition, OpenPositionColumns, OpenPositions } from './OpenPositions.tsx';
import './journal.css';
import './panelFeeds.css';
import '../chart/chart.css';
import { JournalControls } from './JournalControls.tsx';
import { allJournalDates, isJournalOverview, journalTradesInRange } from './journalView.ts';
import type { JournalRange } from './journalView.ts';
import { journalSummary } from './journalAnalytics.ts';
import type { JournalNotebook, ModelBook } from './journalLibrary.ts';
import type { Thesis } from './theses.ts';
import type { JournalTrade } from './journalTrades.ts';
import { journalShareApps, type JournalShareData } from './journalShare.ts';
import type { Theme } from '../appearance.ts';
import { defaultOpenPositions } from './openPositions.ts';
import type { OpenPosition, OpenPositionsSettings } from './openPositions.ts';
import { IndustryRanks, IndustryRanksToolbar } from './IndustryRanks.tsx';
import { defaultIndustryRanks } from './industryRanks.ts';
import type { IndustryRanksSettings } from './industryRanks.ts';
import { Seasonality, SeasonalityControls, SeasonalityStyleSetting } from './Seasonality.tsx';
import { AaiiSentiment } from './AaiiSentiment.tsx';
import { Grotection, GrotectionMarker, GrotectionSettingsPanel } from './Grotection.tsx';
import { News, NewsControls } from './News.tsx';
import { XFeed } from './XFeed.tsx';
import { MarketStatusBoard, MarketStatusMarker, MarketStatusSettings } from './MarketStatus.tsx';
import { CustomIndexMarker, CustomIndexPanel, CustomIndexSettings } from './CustomIndexPanel.tsx';
import type { CustomIndex } from './customIndex.ts';
import type { GrotectionSettings } from './grotection.ts';
import { defaultDexFlow, dexToken, dexTokenTicker } from './dexFlow.ts';
import type { DexFlowSettings } from './dexFlow.ts';
import { defaultTransfers } from './largeTransfers.ts';
import type { TransferSettings } from './largeTransfers.ts';
import type { MarketStatusSettings as MarketStatusChoice } from './marketHours.ts';
import type { WorldMapSettings } from './worldMarkets.ts';
import { defaultDepth } from './liquidityDepth.ts';
import type { DepthSettings } from './liquidityDepth.ts';
import { defaultWhale } from './whaleFlow.ts';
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
import { defaultEarningsSettings } from './earningsCalendar.ts';
import { ThemeTracker, ThemeTrackerPeriods, ThemeTrackerSettingsPanel } from './ThemeTracker.tsx';
import { defaultThemeTracker } from './themeTracker.ts';
import type { ThemeTrackerSettings } from './themeTracker.ts';
import { NewHighsLows, NewHighsLowsFilter } from './NewHighsLows.tsx';
import { defaultNewHighsLows } from './newHighsLows.ts';
import type { NewHighsLowsSettings } from './newHighsLows.ts';
import { StageAnalysis, StageClassification, StageDisplaySettings } from './StageAnalysis.tsx';
import { defaultStageAnalysis } from './stageAnalysis.ts';
import type { StageAnalysisSettings } from './stageAnalysis.ts';
import { NotesPanel } from './NotesPanel.tsx';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import { useNewestChoice } from './useNewestChoice.ts';
import { useUniverseClassification } from './useUniverseClassification.ts';
import { useWatchlistMarket } from './useWatchlistMarket.ts';
import { usePanelPopups } from './usePanelPopups.ts';
import { useCloseWingsOnEscape, WingTab } from './Wing.tsx';
import { readResultColumns } from './strategyResults.ts';
import { WingSettings } from './WingSettings.tsx';
import { closestGap, joinedDividers, panelGaps } from './engine/joinedDividers.ts';
import type { JoinedDivider } from './engine/joinedDividers.ts';
import { useJoinedResize } from './useJoinedResize.ts';
import { SeparatorActions } from './SeparatorActions.tsx';
import type { SeparatorOrientation } from './SeparatorActions.tsx';
import { PanelHeader } from './PanelHeader.tsx';
import { PanelEventContext } from './PanelEvents.ts';
import { PanelConnectionContext, useDashboardConnections } from './panelConnections.ts';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';
import { appsWithCustomEntries } from './catalog.ts';
import type { CatalogApp, CatalogEntry, CatalogPreferences } from './catalog.ts';
import type { TeamProfile } from './teams.ts';
import { DEFAULT_GRID, GRID_PANEL_DRAG, RESIZE_EDGES, useGridGestures, type GridGestures, type ResizeEdge } from './engine/index.ts';

type ChartPanelType = typeof import('../chart/ChartPanel.tsx').default;
let loadedChart: ChartPanelType | undefined;
let chartImport: Promise<ChartPanelType> | undefined;
const importChart = () => chartImport ??= import('../chart/ChartPanel.tsx').then(module => loadedChart = module.default, error => {
  chartImport = undefined;
  throw error;
});
// A tab can remember that it needed chart code, never the ticker or account.
// Downloading a module does not mount a panel or request market data.
const chartHint = 'eagle.startup.chart';
if (!controlOpening && typeof window !== 'undefined') {
  try {
    if (window.sessionStorage.getItem(chartHint) === '1') void importChart().catch(() => {});
  } catch { /* Storage is optional. */ }
}
/** The chart, loaded on demand. Not with `lazy`: React holds what replaces a Suspense fallback for up to 300 ms. */
function ChartPanel({ loading, ...props }: ComponentProps<ChartPanelType> & { loading: ReactNode }) {
  const [Panel, show] = useState<ChartPanelType | undefined>(() => loadedChart);
  const { symbol, settings: { timeframe } } = props;
  useEffect(() => {
    if (Panel) return;
    let active = true;
    // The bars and the code of the chart load together; the chart joins this request.
    const ticker = historySymbolFor(symbol), interval = historyIntervalOf(timeframe as HistoryTimeframe);
    if (ticker && isHistorySeries(ticker, interval)) void preloadHistory(ticker, interval, 1, () => active, initialHeadBars(ticker, props.settings, props.views)).catch(() => {});
    importChart().then(panel => { if (active) show(() => panel); }, error => { if (active) show(() => { throw error; }); });
    return () => { active = false; };
  }, [Panel, symbol, timeframe]);
  return Panel ? <Panel {...props} /> : loading;
}
const loadJournal = () => import('./journalPanels.ts');
const AddJournalTrade = lazyPart(loadJournal, 'AddJournalTrade');
const JournalTrades = lazyPart(loadJournal, 'JournalTrades');
const JournalGuestLibrary = lazyPart(loadJournal, 'JournalGuestLibrary');
const JournalNotebookPanel = lazyPart(loadJournal, 'JournalNotebookPanel');
const JournalOverview = lazyPart(loadJournal, 'JournalOverview');
const ModelBooksPanel = lazyPart(loadJournal, 'ModelBooksPanel');
const loadOnChain = () => import('./onChainPanels.ts');
const DexFlow = lazyPart(loadOnChain, 'DexFlow');
const DexFlowControls = lazyPart(loadOnChain, 'DexFlowControls');
const DexRelativeVolume = lazyPart(loadOnChain, 'DexRelativeVolume');
const DexTradeFeed = lazyPart(loadOnChain, 'DexTradeFeed');
const LargeTransferControls = lazyPart(loadOnChain, 'LargeTransferControls');
const LargeTransfers = lazyPart(loadOnChain, 'LargeTransfers');
const LiquidityDepth = lazyPart(loadOnChain, 'LiquidityDepth');
const LiquidityDepthControls = lazyPart(loadOnChain, 'LiquidityDepthControls');
const OnChainCvd = lazyPart(loadOnChain, 'OnChainCvd');
const WhaleFlow = lazyPart(loadOnChain, 'WhaleFlow');
const WhaleFlowControls = lazyPart(loadOnChain, 'WhaleFlowControls');
const loadStrategies = () => import('./strategyPanels.ts');
const StrategiesPanel = lazyPart(loadStrategies, 'StrategiesPanel');
const StrategyResultsPanel = lazyPart(loadStrategies, 'StrategyResultsPanel');
const loadAiTerminal = () => import('./AiTerminal.tsx');
const AiTerminal = lazyPart(loadAiTerminal, 'AiTerminal');
const AiTerminalNewChat = lazyPart(loadAiTerminal, 'AiTerminalNewChat');
const TeamPanel = lazy(async () => ({ default: (await import('./TeamPanel.tsx')).TeamPanel }));

function IndependentWatchlist({ panel, market, today, ...props }: Omit<ComponentProps<typeof WatchlistPanel>, 'data'> & {
  panel: DashboardPanel; market: MarketData; today: string;
}) {
  const saved = useMemo(() => ({ ...market, ...watchlistState(panel.watchlist!) }), [market, panel.watchlist]);
  const panels = useMemo(() => [panel], [panel]);
  const { watchMarket } = usePanelMarketData(saved, panels, today);
  const data = useWatchlistMarket(watchMarket, 'dashboard');
  return <WatchlistPanel {...props} data={data} />;
}

function PanelPriceStatus({ symbols, prices }: {
  symbols: readonly string[] | undefined;
  prices: ReturnType<typeof usePanelMarketData>['history'];
}) {
  if (!symbols?.length) return null;
  const known = symbols.flatMap(symbol => {
    const ticker = historySymbolFor(symbol);
    return ticker ? [ticker] : [];
  });
  if (!known.length) return null;
  const unavailable = new Set(prices.failedSymbols);
  const loaded = known.flatMap(symbol => {
    if (unavailable.has(symbol)) return [];
    if (prices.quoteDates[symbol]) return [prices.quoteDates[symbol]];
    const bar = prices.bars[symbol]?.at(-1);
    return bar ? [priceBarDate(bar)] : [];
  });
  const failed = known.some(symbol => unavailable.has(symbol));
  const date = loaded.length === 1 && symbols.length === 1 ? loaded[0] : '';
  return <span className="panel-price-source" title="Alpaca · Completed daily bars">
    {loaded.length ? `Daily close · ${date || `${loaded.length}/${symbols.length}`}`
      : failed ? 'Prices unavailable' : 'Loading prices…'}
    {failed && <button type="button" onClick={prices.retry}>Retry prices</button>}
  </span>;
}
function FmpStatus({ feed }: { feed: ReturnType<typeof useFmpResearch>[keyof ReturnType<typeof useFmpResearch>] }) {
  if (feed.status === 'idle') return null;
  const window = feed.data?.from && feed.data.to ? ` · ${feed.data.from}–${feed.data.to}` : '';
  return <span className="panel-price-source" role="status">
    {feed.status === 'loading' ? 'Loading feed…' : feed.data ? `${feed.data.source}${window}` : 'Research feed unavailable'}
    {feed.data && (feed.status === 'stale' || feed.status === 'failed') && ' · Last received'}
    {feed.status === 'failed' && <button type="button" onClick={feed.retry}>Retry</button>}
  </span>;
}
const NaaimExposure = lazy(() => import('./NaaimExposure.tsx'));
const WorldMapBoard = lazy(() => import('./WorldMap.tsx').then(module => ({ default: module.WorldMapBoard })));
const WorldMapControls = lazy(() => import('./WorldMap.tsx').then(module => ({ default: module.WorldMapControls })));

/** Tira uma asa da lista das abertas, sem trocar o objeto quando ela já estava fechada. */
function closed(open: Record<string, string>, slot: string) {
  if (open[slot] === undefined) return open;
  const next = { ...open };
  delete next[slot];
  return next;
}

const separatorAxis = (panel: DashboardPanel) => panel.separatorOrientation === 'vertical' ? 'x' : 'y';

function separatorGap(panel: DashboardPanel, gaps: readonly JoinedDivider[]) {
  const axis = separatorAxis(panel);
  return gaps.find(gap => gap.axis === axis && gap.id === panel.separatorBetween) ?? closestGap(panel, axis, gaps);
}

/* Os apps que têm bandeira no cabeçalho. A cor liga o painel a um grupo, e o grupo
   diz qual ativo ele mostra: é o mesmo caminho do chart, da watchlist, do Notes e do
   Metrics. A lista é escrita aqui e não tirada da seção do catálogo porque a pessoa
   pode mover um app de seção, e mudar de seção não pode tirar a bandeira dele. */
const LINKED_KINDS = new Set([
  'chart', 'watchlist', 'fundamentals', 'notes',
  'bubble-chart', 'heat-map', 'performance-chart', 'news', 'seasonality',
  'dex-volume', 'on-chain-cvd', 'dex-rvol', 'whale-volume', 'dex-depth', 'large-transfers',
  'open-positions', 'journal-trades', 'strategies', 'strategy-results', 'journal-notebook',
  'journal-model-books', 'journal-exposure', 'journal-open-risk', 'journal-recent-trades',
  'journal-performance', 'journal-pnl-curve', 'journal-calendar',
]);

const NO_PANELS: DashboardPanel[] = [];
/** Apps que mostram setor, grupo, indústria ou subindústria. */
const CLASSIFIED_PANELS = new Set(['watchlist', 'heat-map', 'industry-ranks', 'stage-analysis', 'new-highs-lows']);
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'from the top edge', s: 'from the bottom edge', e: 'from the right edge', w: 'from the left edge',
  ne: 'from the top-right corner', nw: 'from the top-left corner', se: 'from the bottom-right corner', sw: 'from the bottom-left corner',
};

type Grid = GridGestures<DashboardPanel>;

/** Owns the drag and resize state, so a gesture step redraws the frames without rendering what is inside each panel. */
function PanelGrid({ panels, joined, verticalScroll, insertion, onChange, onJoined, gestures, children }: {
  panels: DashboardPanel[];
  joined: boolean;
  verticalScroll: boolean;
  insertion?: DashboardPanel;
  onChange: (panels: DashboardPanel[]) => void;
  onJoined: Parameters<typeof useJoinedResize>[1];
  gestures: RefObject<Grid | null>;
  children: (grid: Grid, joinedResize: ReturnType<typeof useJoinedResize>) => ReactNode;
}) {
  const joinedResize = useJoinedResize(joined ? panels : NO_PANELS, onJoined);
  const grid = useGridGestures({
    panels: joined ? joinedResize.panels : panels, onChange, insertion, gap: joined ? 0 : 6, disabled: joined,
    viewportMode: verticalScroll ? 'scroll' : 'fit',
  });
  useLayoutEffect(() => { gestures.current = grid; });
  return children(grid, joinedResize);
}

/** Grade de painéis e catálogo de Add Apps. */
export const DashboardGrid = memo(function DashboardGrid({ dashboard, apply, undo, alerts, alertHistory, openPositions, journalTrades, journalRange = allJournalDates, onJournalRange, journalNotebook, journalModelBooks, journalTheses, journalAuthor = 'Notebook owner', journalMarket, aiTerminal, team, strategies = [], strategyFolders = [], catalogAnchor, onCatalog, onToggleCatalog, customApps, catalogPreferences, chartLibrary = DEFAULT_CHART_LIBRARY, drawingSources = [], layout = DEFAULT_PREFERENCES, onPreference, onOpenAppPage, themeSettings, appSounds, appsMenu, onAppsMenu, guestJournal }: {
  dashboard: LocatedDashboard;
  alerts?: AssetAlert[];
  alertHistory?: AssetAlertTrigger[];
  openPositions?: OpenPosition[];
  journalTrades?: JournalTrade[];
  journalRange?: JournalRange;
  onJournalRange?: (range: JournalRange) => void;
  journalNotebook?: JournalNotebook;
  journalTheses?: Thesis[];
  strategies?: readonly Strategy[];
  strategyFolders?: readonly StrategyFolder[];
  journalAuthor?: string;
  journalModelBooks?: ModelBook[];
  journalMarket?: MarketData;
  guestJournal?: JournalShareData;
  aiTerminal?: AiTerminalState;
  team?: { profile: TeamProfile; dashboards: readonly LocatedDashboard[]; theme: Theme };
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
  /* O menu da engrenagem do Add Apps mora na App porque o vazio da barra de cima também
     o abre; quem o desenha é esta caixa, que é de onde sai o Separator. */
  appsMenu?: MenuAnchor<HTMLElement>;
  onAppsMenu?: (request?: MenuAnchor<HTMLElement>) => void;
  appSounds?: boolean;
  onOpenAppPage: (page: 'builder' | 'public-library') => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const journalRows = useMemo(() => journalTradesInRange(journalTrades ?? [], journalRange),
    [journalTrades, journalRange]);
  const journalStats = useMemo(() => journalSummary(journalRows), [journalRows]);
  const journalHistory = journalMarket ?? DEFAULT_MARKET;
  const journalSymbol = journalMarket?.symbol ?? Object.keys(journalHistory.priceHistory ?? journalHistory.priceBars ?? {})[0];
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [savedPanels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  /* As asas ficam na mesma lista dos painéis para herdarem todo o encanamento de dados
     (mercado, link por cor, watchlist própria), mas vivem presas à borda do gráfico dono,
     fora da grade. Por isso layout, gestos e salvamento usam `panels`, só a grade, e tudo
     que é dado usa `savedPanels`, a página inteira: uma asa de fora dessa conta acabaria
     escrevendo no painel da grade, que é o que `updateMarket` faz quando o id não está
     no mapa das watchlists. */
  const wings = useMemo(() => savedPanels.filter(panel => panel.wing !== undefined), [savedPanels]);
  const panels = useMemo(() => savedPanels.filter(panel => panel.wing === undefined), [savedPanels]);
  /* Cada gráfico abre uma asa por lado; a chave junta o gráfico e o lado. */
  const wingSlot = (wing: PanelWing) => wing.of + '|' + wing.side;
  const [openWings, setOpenWings] = useState<Record<string, string>>({});
  const closeWing = useCallback((slot: string) => setOpenWings(current => closed(current, slot)), []);
  // Uma asa apagada, ou cujo gráfico saiu, não pode continuar aberta.
  useEffect(() => setOpenWings(current => {
    const next = Object.fromEntries(Object.entries(current)
      .filter(([slot, id]) => wings.some(panel => panel.id === id && panel.wing && wingSlot(panel.wing) === slot)));
    return Object.keys(next).length === Object.keys(current).length ? current : next;
  }), [wings]);
  const primaryJournalPanel = onJournalRange && (
    panels.find(panel => panel.kind === 'journal-performance' || panel.kind === 'journal-trades')
    ?? panels.find(panel => isJournalOverview(panel.kind))
  );
  const wantsChart = panels.some(panel => panel.kind === 'chart');
  useEffect(() => {
    try {
      if (wantsChart) window.sessionStorage.setItem(chartHint, '1');
      else window.sessionStorage.removeItem(chartHint);
    } catch { /* Storage is optional. */ }
  }, [wantsChart]);
  useEffect(() => {
    if (controlOpening || !wantsChart) return preloadParts();
    // An idle CPU while waiting for candles does not mean the network is idle.
    // On-demand lazy imports remain available immediately.
    let stop: ReturnType<typeof preloadParts>;
    const timer = window.setTimeout(() => { stop = preloadParts(); }, 1600);
    return () => { window.clearTimeout(timer); stop?.(); };
  }, [wantsChart]);
  const calendarToday = watchLocalDate();
  /* A classificação do universo só é buscada por quem a mostra. */
  const wantsClassification = savedPanels.some(panel =>
    CLASSIFIED_PANELS.has(panel.kind));
  const market = useUniverseClassification(dashboard.marketData ?? DEFAULT_MARKET, wantsClassification);
  // A collapsed wing can preload data without delivering it to a visible panel.
  const visiblePanels = useMemo(() => savedPanels.filter(p => !p.wing ||
    openWings[wingSlot(p.wing)] === p.id), [savedPanels, openWings]);
  const wantsMarketClose = savedPanels.some(panel =>
    panel.kind === 'market-breadth' || panel.kind === 'top-movers' || panel.kind === 'market-brief');
  const marketClose = usePanelFeed(wantsMarketClose ? '/api/market-close' : undefined, validMarketClose);
  const closeData = marketClose.data;
  useEffect(() => {
    if (marketClose.denied) return;
    const state = feedState(marketClose.status, !!closeData && Object.keys(closeData.bars).length > 0);
    for (const {kind} of visiblePanels) {
      if (['market-breadth','top-movers','market-brief'].includes(kind)) delivered('close', kind, state);
    }
  }, [visiblePanels, closeData, marketClose.status, marketClose.denied]);
  const closingBrief = useMemo(() => closeData ? marketCloseBrief(closeData) : undefined, [closeData]);
  const moversMarket = useMemo(() => {
    if (!closeData) return market;
    const day = marketCloseMovers(closeData);
    const saved = market.topMoverDays ?? [];
    return { ...market, topMoverDays: [...saved.filter(item => item.date !== day.date), {
      ...day, sessions: { ...day.sessions, ...saved.find(item => item.date === day.date)?.sessions },
    }] };
  }, [market, closeData]);
  const { market: priceMarket, watchMarket, scopes: priceScopes, history: panelPrices } =
    usePanelMarketData(market, savedPanels, calendarToday, visiblePanels);
  const symbol = market.symbol ?? null;
  const cotPanels = savedPanels.filter(panel => panel.kind === 'cot-positioning');
  const cotFeed = useCotMarkets(cotPanels.length > 0, cotPanels.map(panel => panel.cotMarketId ?? ''), market.cotMarkets,
    visiblePanels.filter(p => p.kind === 'cot-positioning').map(p => p.cotMarketId ?? ''));
  const cotMarkets = cotFeed.markets;
  const updateMarket: UpdateMarket = useCallback((update, options) => apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id, ...options,
    update: current => recordWatchlistHistory(update(current), watchLocalDate()),
  }), [apply, dashboard.folderId, dashboard.id]);
  const watchlistUpdates = useMemo(() => new Map(savedPanels.filter(panel => panel.kind === 'watchlist').map(panel => {
    const update: UpdateMarket = (change, options) => apply({
      type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id, watchlistPanelId: panel.id, ...options,
      update: current => recordWatchlistHistory(change(current), watchLocalDate()),
    });
    return [panel.id, update] as const;
  })), [apply, dashboard.folderId, dashboard.id, savedPanels]);
  const research = useFmpResearch({
    earnings: savedPanels.some(panel => panel.kind === 'earnings-calendar'),
    economic: savedPanels.some(panel => panel.kind === 'economic-calendar'),
    ratings: savedPanels.some(panel => panel.kind === 'upgrades-downgrades'),
  }, {
    earnings: visiblePanels.some(p => p.kind === 'earnings-calendar'),
    economic: visiblePanels.some(p => p.kind === 'economic-calendar'),
    ratings: visiblePanels.some(p => p.kind === 'upgrades-downgrades'),
  });
  const choose = useNewestChoice();
  const selectSymbol = (symbol: string) => selectSymbolFor(DEFAULT_LINK_COLOR)(symbol);
  const chartSync = useMemo(() => new ChartSyncGroup(), [dashboard.id]);
  const chartCount = savedPanels.filter(panel => panel.kind === 'chart').length;
  const assetNames = useAssetNames(chartCount > 0 || savedPanels.some(panel =>
    panel.kind === 'watchlist' || panel.kind === 'earnings-calendar' || panel.kind === 'upgrades-downgrades'));
  const earningsEvents = useMemo(() => [...new Map([
    ...(research.earnings.data?.data ?? []).map(event => ({ ...event, company: assetNames[event.symbol] ?? event.company })),
    ...market.earningsEvents ?? [],
  ].map(event => [event.date + '|' + event.symbol, event])).values()], [market.earningsEvents, research.earnings.data, assetNames]);
  const economicEvents = useMemo(() => [...new Map([
    ...research.economic.data?.data ?? [],
    ...market.economicEvents ?? [],
  ].map(event => [event.time + '|' + event.country + '|' + event.name, event])).values()], [market.economicEvents, research.economic.data]);
  const ratingsMarket = useMemo(() => {
    if (!research.ratings.data) return market;
    const saved = new Map((market.analystRatingDays ?? []).map(day => [day.date, day]));
    for (const day of research.ratings.data.data) if (!saved.has(day.date)) saved.set(day.date, { ...day,
      rows: day.rows.map(row => ({ ...row, company: assetNames[row.symbol] ?? row.company })) });
    return { ...market, analystRatingDays: [...saved.values()] };
  }, [market, research.ratings.data, assetNames]);
  const chartSymbols = useMemo(() => {
    const companies = marketCompanies(market);
    return historySearch.map(item => ({ ...item, name: assetNames[item.ticker], theme: companies[item.ticker]?.theme }));
  }, [assetNames, market]);
  // Empresa do ativo para a marca d'água do gráfico. O Eagle não guarda nome de empresa;
  // Industry vem do tema e Type da classe do ativo, que são os campos equivalentes aqui.
  const chartCompany = (data: MarketData, ticker: string | null): ChartCompany | undefined => {
    const info = ticker ? marketCompanies(data)[ticker] : undefined;
    return info && { description: info.history, sector: info.sector, industry: info.industry ?? info.theme, type: info.assetClass };
  };
  // Grupos de link por cor: o grupo amarelo (padrão) usa `symbol`; as demais cores usam `linkSymbols`.
  const symbolFor = (color: WatchFlag): string | null =>
    (color === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[color]) ?? null;
  const selectSymbolFor = (color: WatchFlag) => (symbol: string) => choose(color, () => updateMarket(current => {
    if (color === DEFAULT_LINK_COLOR) return current.symbol === symbol ? current : { ...current, symbol };
    return current.linkSymbols?.[color] === symbol ? current
      : { ...current, linkSymbols: { ...current.linkSymbols, [color]: symbol } };
  }, { undoable: false }));
  /* A estratégia escolhida segue a mesma bandeira de cor que o ticker, e por isso mora
     no mesmo lugar: quem aperta numa estratégia muda só o grupo daquela cor. */
  const strategyFor = (color: WatchFlag): string | null => market.linkStrategies?.[color] ?? null;
  const selectStrategyFor = (color: WatchFlag) => (id: string) => void updateMarket(current =>
    current.linkStrategies?.[color] === id ? current
      : { ...current, linkStrategies: { ...current.linkStrategies, [color]: id } }, { undoable: false });
  const dailyBars = useMemo(() => dailyMarketBars(market.priceBars), [market.priceBars]);
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const reportOptions = useMemo(() => reportScreens(market), [market]);
  /* Só as watchlists com papéis servem de universo para o Grotection, My Indexes e News. */
  const grotectionLists = useMemo(() =>
    market.lists.filter(list => list.symbols.length)
      .map(list => ({ id: list.id, name: list.name, symbols: list.symbols })), [market.lists]);
  const [reportPicker, setReportPicker] = useState<{ id: string; anchor: HTMLButtonElement; point?: { x: number; y: number } }>();
  const [separatorMenu, setSeparatorMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const apps = useMemo(() => guestJournal ? journalShareApps : appsWithCustomEntries(customApps), [customApps, guestJournal]);
  const byKind = useMemo(() => new Map(apps.map(app => [app.kind, app])), [apps]);
  const watchlistMarket = useWatchlistMarket(watchMarket, savedPanels.some(panel => panel.kind === 'watchlist') ? 'dashboard' : undefined,
    visiblePanels.some(p => p.kind === 'watchlist' && !p.watchlist));
  const connections = useDashboardConnections(dashboard.id, dashboard.panels ?? NO_PANELS, byKind, watchlistMarket);
  const appName = (kind: string) => byKind.get(kind)?.name ?? kind;
  const catalogOpen = catalogAnchor !== null;
  const { joined, verticalScroll } = layout;
  const panelPopups = usePanelPopups(panels.map(panel => panel.id));
  const closeAllWings = useCallback(() => setOpenWings(current => Object.keys(current).length ? {} : current), []);
  useCloseWingsOnEscape(Object.keys(openWings).length > 0, closeAllWings);
  /* O lugar novo entra na lista na hora, como nos outros movimentos da página: esperar
     a gravação voltar deixaria a asa um quadro no lugar antigo. */
  function moveWing(id: string, side: WingSide, at: number) {
    const wing = wings.find(panel => panel.id === id)?.wing;
    if (!wing) return;
    startTransition(async () => {
      showPanels(savedPanels.map(panel => panel.id === id ? { ...panel, wing: { ...wing, side, at } } : panel));
      await apply({ type: 'move-wing', folderId: dashboard.folderId, id: dashboard.id, panelId: id, side, at });
    });
  }

  function grabWing(id: string) {
    const wing = wings.find(panel => panel.id === id)?.wing;
    if (wing) closeWing(wingSlot(wing));
  }

  function toggleWing(id: string) {
    const wing = wings.find(panel => panel.id === id)?.wing;
    if (!wing) return;
    // Um lado do gráfico mostra uma asa de cada vez: apertar a outra troca, apertar a mesma fecha.
    const slot = wingSlot(wing);
    setOpenWings(current => {
      if (current[slot] === id) return closed(current, slot);
      return { ...current, [slot]: id };
    });
  }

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
    const kept = wings.filter(wing => next.some(panel => panel.id === wing.wing?.of));
    const full = kept.length ? [...next, ...kept] : next;
    showPanels(full);
    await apply({ type: 'set-dashboard-panels', folderId: dashboard.folderId, id: dashboard.id, panels: full });
  });
  /* Quem precisa saber quando a gravação chegou usa esta; o resto do dash não espera
     por ela. Sem a promessa, a caixa que mostra o arrasto antes de salvar não teria como
     saber a hora de parar de mostrar, e voltava à ordem velha por um quadro. */
  const applyOptions = (panelId: string, options: PanelOptions) => apply({
    type: 'update-panel-options', folderId: dashboard.folderId, id: dashboard.id, panelId, options,
  });
  const updateOptions = (panelId: string, options: PanelOptions) => void applyOptions(panelId, options);
  const saveJoined: Parameters<typeof useJoinedResize>[1] = (divider, delta, next) => startTransition(async () => {
    showPanels(next);
    await apply({ type: 'resize-joined-divider', folderId: dashboard.folderId, id: dashboard.id,
      dividerId: divider.id, position: divider.position, delta });
  });
  // Filled by PanelGrid. Headers and menus only read it from their events, never while rendering.
  const gestures = useRef<Grid>(null);

  function closeCatalog() {
    const opener = catalogAnchor?.isConnected ? catalogAnchor : document.querySelector<HTMLElement>('.topbar-add-apps');
    opener?.focus();
    onCatalog(null);
  }

  const selectableGaps = useMemo(() => joined ? joinedDividers(panels) : gaps, [joined, panels, gaps]);
  const selectedSeparator = separatorMenu && panels.find(panel => panel.id === separatorMenu.id);

  function rotateSeparator(panel: DashboardPanel, orientation: SeparatorOrientation) {
    const { rows } = gestures.current!;
    const w = Math.min(DEFAULT_GRID.columns, panel.h);
    const h = Math.min(rows, panel.w);
    if (!gaps.some(gap => gap.axis === (orientation === 'vertical' ? 'x' : 'y'))) return;
    save(panels.map(item => item.id === panel.id ? { ...item, separatorOrientation: orientation, w, h,
      x: Math.min(item.x, DEFAULT_GRID.columns - w), y: Math.min(item.y, rows - h) } : item));
  }

  function newAppPanel(app: CatalogApp, rect: Pick<DashboardPanel, 'x' | 'y' | 'w' | 'h'>): DashboardPanel {
    const panel = { id: crypto.randomUUID(), kind: app.kind, ...rect };
    if (app.kind !== 'seasonality') return panel;
    const ticker = symbol ?? market.lists.find(list => list.id === UNIVERSE_WATCHLIST_ID)?.symbols[0];
    return { ...panel, seasonality: { ...defaultSeasonality, ticker } };
  }

  function addSeparator() {
    const gap = selectableGaps.find(candidate => !panels.some(panel => panel.kind === 'separator' && separatorGap(panel, selectableGaps)?.id === candidate.id))
      ?? selectableGaps[0];
    if (!gap) return;
    const vertical = gap.axis === 'x';
    const w = vertical ? 1 : Math.max(1, gap.end - gap.start);
    const h = vertical ? Math.max(1, gap.end - gap.start) : 1;
    const x = vertical ? Math.min(DEFAULT_GRID.columns - 1, Math.floor(gap.position)) : gap.start;
    const y = vertical ? gap.start : Math.min(gestures.current!.rows - 1, Math.floor(gap.position));
    save([...panels, { id: crypto.randomUUID(), kind: 'separator', overlay: true, separatorBetween: gap.id,
      separatorOrientation: vertical ? 'vertical' : 'horizontal', x, y, w, h }]);
  }

  function add(app: CatalogApp) {
    const size = app.kind === 'chart' ? { w: 20, h: 16 } : { w: app.w, h: app.h };
    const panel = newAppPanel(app, { x: 0, y: 0, ...size });
    return apply({ type: 'add-dashboard-panel', folderId: dashboard.folderId, id: dashboard.id, panel });
  }

  function startCatalogDrag(event: DragEvent<HTMLButtonElement>, app: CatalogApp) {
    if (joined) return;
    const panel = newAppPanel(app, { x: 0, y: 0, w: app.w, h: app.h });
    event.dataTransfer.setData(GRID_PANEL_DRAG, panel.id);
    event.dataTransfer.effectAllowed = 'copyMove';
    setInsertion(panel);
  }

  function linePosition(panel: DashboardPanel, gap: JoinedDivider, rowHeight: number) {
    const vertical = gap.axis === 'x';
    const length = Math.min(vertical ? panel.h : panel.w, gap.end - gap.start);
    const start = Math.max(gap.start, Math.min(gap.end - length, vertical ? panel.y : panel.x));
    const percent = (columns: number) => columns / DEFAULT_GRID.columns * 100 + '%';
    return vertical ? {
      left: percent(gap.position), top: start * rowHeight, width: 6, height: length * rowHeight,
    } : {
      left: percent(start), top: gap.position * rowHeight, width: percent(length), height: 6,
    };
  }

  /* Um painel por vez, da grade ou de uma asa. Fica em função para o gráfico poder
     desenhar aqui dentro as asas dele, com o mesmo cabeçalho e o mesmo conteúdo. */
  function renderPanel({ panel, rect, state }: Grid['items'][number], grid: Grid) {
    if (panel.kind === 'separator') {
      if (joined) return null;
      const current = state === 'resize' ? { ...panel, separatorBetween: undefined } : { ...panel, ...rect };
      const gap = separatorGap(current, gaps);
      if (!gap) return null;
      const active = separatorMenu?.id === panel.id;
      const orientation = panel.separatorOrientation ?? 'horizontal';
      return <article key={panel.id} className="dashboard-grid-separator" style={linePosition(current, gap, grid.rowHeight)} data-state={state} data-orientation={orientation}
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
    /* Uma asa só existe na tela enquanto está aberta; fechada, nem monta. */
    const wing = panel.wing;
    const wingSide = wing?.side;
    const title = byKind.get(panel.kind)?.name ?? panel.kind;
    const popup = panelPopups.popups.get(panel.id);
    const floating = popup?.mode === 'floating' ? panelPopups.floatingHandlers(panel.id, popup) : undefined;
    const scale = dashboardScale(document);
    const style = wingSide !== undefined ? undefined : popup?.mode === 'window' ? undefined : popup?.mode === 'floating'
      ? { left: popup.left / scale, top: popup.top / scale, width: popup.width / scale, height: popup.height / scale,
          zIndex: 10 + [...panelPopups.popups.keys()].indexOf(panel.id) }
      : grid.position(rect);
    let body = bodies.get(panel.id);
    if (!body) bodies.set(panel.id, body = renderBody(panel, grid));
    const article = <article key={panel.id} className="grid-panel" data-kind={panel.kind} data-size={panel.size ?? (panel.large ? 'large' : 'normal')}
      onKeyDown={popup?.mode === 'window' && undo ? event => handleUndoShortcut(event.nativeEvent, undo) : undefined}
      aria-label={title} data-state={state} data-popup={popup?.mode} data-wing={wingSide}
      style={wing ? { ...style, ['--wing-at' as string]: wing.at } : style}
      onPointerDownCapture={floating?.raise} onPointerMove={floating?.onPointerMove} onPointerUp={floating?.finish}
      onLostPointerCapture={floating?.finish} onPointerCancel={floating?.finish}>
      {body}
      {!joined && !popup && wingSide === undefined && RESIZE_EDGES.map(edge => <button key={edge} type="button" className={`grid-panel-resize grid-panel-resize-${edge}`}
        aria-label={`Resize ${title} ${EDGE_LABELS[edge]}`} {...grid.resizeHandleProps(panel.id, edge)} />)}
    </article>;
    return popup?.mode === 'window' ? createPortal(article, popup.host, panel.id) : article;
  }

  /* One element per panel for each render of the dashboard. PanelGrid renders again at every step of
     a gesture and reuses them, and React skips an element it has already rendered. */
  const bodies = new Map<string, ReactNode>();
  function renderBody(panel: DashboardPanel, grid: Grid) {
    const wing = panel.wing;
    const wingSide = wing?.side;
    // As asas deste gráfico: a barra fica na borda dele e o painel abre por cima.
    const chartWings = panel.kind === 'chart' ? wings.filter(item => item.wing?.of === panel.id) : [];
    const app = byKind.get(panel.kind);
    const program = panel.kind.startsWith('custom:') && app?.engine === 'jsx' && app.source;
    const name = app?.name ?? panel.kind;
    const title = name;
    const content = app ? `${title} under construction` : `App "${panel.kind}" unavailable`;
    const size = panel.size ?? (panel.large ? 'large' : 'normal');
    const watchlist = panel.kind === 'watchlist';
    const linkable = !guestJournal && (!!program || LINKED_KINDS.has(panel.kind));
    const linkColor = panel.color ?? DEFAULT_LINK_COLOR;
    const panelSymbol = symbolFor(linkColor);
    const panelSelectSymbol = linkColor === DEFAULT_LINK_COLOR ? selectSymbol : selectSymbolFor(linkColor);
    const watchPreferences = panel.watchlist ?? market;
    const updateWatchlist = watchlistUpdates.get(panel.id) ?? updateMarket;
    const setPanelColor = (color: WatchFlag) => void apply({
      type: 'set-panel-color', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, color,
    });
    const extremes = panel.kind === 'new-highs-lows' ? panel.newHighsLows ?? defaultNewHighsLows : undefined;
    const setExtremes = (newHighsLows: NewHighsLowsSettings) =>
      updateOptions(panel.id, { newHighsLows });
    const marketStage = panel.kind === 'stage-analysis' ? panel.stageAnalysis ?? defaultStageAnalysis : undefined;
    const setMarketStage = (stageAnalysis: StageAnalysisSettings) =>
      updateOptions(panel.id, { stageAnalysis });
    const themeTracker = panel.kind === 'theme-tracker' ? panel.themeTracker ?? defaultThemeTracker : undefined;
    const setThemeTracker = (themeTracker: ThemeTrackerSettings) =>
      updateOptions(panel.id, { themeTracker });
    const economic = panel.kind === 'economic-calendar' ? panel.economicCalendar ?? defaultEconomicSettings : undefined;
    const setEconomic = (economicCalendar: EconomicSettings) =>
      updateOptions(panel.id, { economicCalendar });
    const positionSize = panel.kind === 'position-size-calculator' ? panel.positionSize ?? defaultPositionSize : undefined;
    const setPositionSize = (positionSize: PositionSizeSettings) =>
      updateOptions(panel.id, { positionSize });
    const setHeatMap = (heatMap: HeatMapSettings) =>
      updateOptions(panel.id, { heatMap });
    const setPerformanceChart = (performanceChart: PerformanceSettings) =>
      updateOptions(panel.id, { performanceChart });
    const seasonality = panel.kind === 'seasonality' ? panel.seasonality ?? defaultSeasonality : undefined;
    /* O ativo da sazonalidade é o da bandeira: apertar num ticker da watchlist daquela
       cor entra nele. O salvo no painel só vale enquanto a cor não tem ativo nenhum. */
    const seasonalityTicker = (panelSymbol ?? seasonality?.ticker ?? '').trim().toUpperCase();
    const setGrotection = (grotection: GrotectionSettings) =>
      updateOptions(panel.id, { grotection });
    const setNews = (news: NewsSettings) =>
      updateOptions(panel.id, { news });
    /* Os seis de on-chain rodam em bitcoin e ethereum: quando o ativo da cor é um dos
       dois, é ele que a caixa mostra; fora disso vale o token que ela guardou. */
    const onChain = <T extends { token: string }>(saved: T | undefined, padrao: T): T =>
      ({ ...padrao, ...saved, token: dexToken(panelSymbol, saved?.token) });
    const dexFlow = onChain(panel.dexFlow, defaultDexFlow);
    const cvd = onChain(panel.cvd, defaultDexFlow);
    const rvol = onChain(panel.rvol, defaultDexFlow);
    const whale = onChain(panel.whale, defaultWhale);
    const depth = onChain(panel.depth, defaultDepth);
    const transfers = onChain(panel.transfers, defaultTransfers);
    /* Trocar o token no seletor move a cor inteira, como a lupa do gráfico move: o token
       vira o ticker da bandeira. O escolhido fica guardado no painel para valer de novo
       quando a cor sair do bitcoin e do ethereum. */
    const onChainSetter = <T extends { token: string }>(atual: T, write: (settings: T) => void) =>
      (settings: T) => {
        if (settings.token !== atual.token) panelSelectSymbol(dexTokenTicker(settings.token));
        write(settings);
      };
    const setDexFlow = onChainSetter<DexFlowSettings>(dexFlow, dexFlow => updateOptions(panel.id, { dexFlow }));
    const setCvd = onChainSetter<DexFlowSettings>(cvd, cvd => updateOptions(panel.id, { cvd }));
    const setRvol = onChainSetter<DexFlowSettings>(rvol, rvol => updateOptions(panel.id, { rvol }));
    const setWhale = onChainSetter<WhaleSettings>(whale, whale => updateOptions(panel.id, { whale }));
    const setDepth = onChainSetter<DepthSettings>(depth, depth => updateOptions(panel.id, { depth }));
    const setTransfers = onChainSetter<TransferSettings>(transfers, transfers => updateOptions(panel.id, { transfers }));
    const setMarketStatus = (marketStatus: MarketStatusChoice) =>
      updateOptions(panel.id, { marketStatus });
    const setWorldMap = (worldMap: WorldMapSettings) =>
      updateOptions(panel.id, { worldMap });
    const setCustomIndexId = (customIndexId: string) =>
      updateOptions(panel.id, { customIndexId });
    const setCustomIndexes = (customIndexes: CustomIndex[]) =>
      void updateMarket(current => ({ ...current, customIndexes }));
    const setSeasonality = (seasonality: SeasonalitySettings) =>
      updateOptions(panel.id, { seasonality });
    const industryRanks = panel.kind === 'industry-ranks' ? panel.industryRanks ?? defaultIndustryRanks : undefined;
    const setIndustryRanks = (industryRanks: IndustryRanksSettings) =>
      updateOptions(panel.id, { industryRanks });
    const positionList = panel.kind === 'open-positions' ? panel.openPositions ?? defaultOpenPositions : undefined;
    const setPositionList = (openPositions: OpenPositionsSettings) =>
      updateOptions(panel.id, { openPositions });
    const cotMarket = panel.kind === 'cot-positioning'
      ? cotMarkets.find(item => item.id === panel.cotMarketId) ?? cotMarkets[0] : undefined;
    const analystRatings = panel.kind === 'upgrades-downgrades' ? panel.analystRatings ?? defaultAnalystRatings : undefined;
    const setAnalystRatings = (analystRatings: AnalystRatingsSettings) =>
      updateOptions(panel.id, { analystRatings });
    const topMovers = panel.kind === 'top-movers' ? panel.topMovers ?? defaultTopMovers : undefined;
    const setTopMovers = (topMovers: TopMoversSettings) =>
      updateOptions(panel.id, { topMovers });
    const reports = panel.kind === 'reports';
    const reportSourceKeys = panel.reportSources && new Set(panel.reportSources.map(watchSourceKey));
    const selectedReports = reportSourceKeys ? reportOptions.filter(source => reportSourceKeys.has(watchSourceKey(source))) : [];
    const activeReportPicker = reportPicker?.id === panel.id ? reportPicker : undefined;
    const setReportSources = (reportSources: WatchSource[]) =>
      updateOptions(panel.id, { reportSources });
    const openReportPicker = (anchor: HTMLButtonElement, fromBody = false) => {
      if (activeReportPicker) { setReportPicker(undefined); return; }
      const rect = fromBody ? anchor.getBoundingClientRect() : undefined;
      setReportPicker({ id: panel.id, anchor, point: rect && { x: rect.left, y: rect.bottom } });
    };
    const sidebarSize = panel.watchlistSidebarSize ?? size;
    const watchlistProps = {
      apply, tableSize: size, sidebarSize, assetCatalog: chartSymbols, linkColor, update: updateWatchlist,
      symbol: panel.watchlistSelection === undefined ? panelSymbol : panel.watchlistSelection,
      selectSymbol: (symbol: string) => choose(panel.id, () => apply({
        type: 'select-watchlist-symbol', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, symbol,
      })),
    };
    const setWatchlistSize = (part: 'table' | 'sidebar', size: PanelSize) => void apply({
      type: 'set-watchlist-size', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, part, size,
    });
    const popup = panelPopups.popups.get(panel.id);
    const floating = popup?.mode === 'floating' ? panelPopups.floatingHandlers(panel.id, popup) : undefined;
    const move = {
      onPointerDown: (event: Parameters<ReturnType<Grid['moveHandleProps']>['onPointerDown']>[0]) => gestures.current?.moveHandleProps(panel.id).onPointerDown(event),
      onKeyDown: (event: Parameters<ReturnType<Grid['moveHandleProps']>['onKeyDown']>[0]) => gestures.current?.moveHandleProps(panel.id).onKeyDown(event),
      'aria-disabled': false,
    };
    const header = (controls?: ChartHeaderControls, actions?: ReactNode) => <PanelHeader title={title} chartTools={controls}
        dataSource={panel.kind === 'earnings-calendar' ? <FmpStatus feed={research.earnings} />
          : economic ? <FmpStatus feed={research.economic} />
          : analystRatings ? <FmpStatus feed={research.ratings} />
          : watchlist ? undefined : <PanelPriceStatus symbols={priceScopes.get(panel.id)} prices={panelPrices} />}
        color={linkable ? linkColor : undefined} onColor={linkable ? setPanelColor : undefined}
        onPopup={wingSide !== undefined ? undefined : (mode, anchor) => panelPopups.open(panel.id, title, mode, anchor)}
        onDock={wing ? () => closeWing(wingSlot(wing)) : popup ? () => panelPopups.dock(panel.id) : undefined}
        move={wingSide !== undefined ? undefined : floating?.move ?? (joined || popup ? undefined : move)} size={size}
        onSize={watchlist ? size => setWatchlistSize('table', size) : joined ? undefined :
          size => updateOptions(panel.id, { size, large: undefined })}
        sidebarSize={watchlist ? { size: sidebarSize, setSize: size => setWatchlistSize('sidebar', size) } : undefined}
        headerActions={actions ?? (panel.kind === 'ai-terminal' ? <AiTerminalNewChat apply={apply} />
          : extremes ? <NewHighsLowsFilter settings={extremes} onSettings={setExtremes} />
          : marketStage ? <StageClassification settings={marketStage} onSettings={setMarketStage} />
          : themeTracker ? <ThemeTrackerPeriods period={themeTracker.period} onPeriod={period => {
            if (period !== themeTracker.period) setThemeTracker({ ...themeTracker, period });
          }} /> : economic ? <EconomicCalendarControls events={economicEvents} today={calendarToday}
            settings={economic} onSettings={setEconomic} /> : positionSize ? <PositionSizeLink data={priceMarket}
            selected={symbol} settings={positionSize} onSettings={setPositionSize} />
          : cotMarket ? <CotMarketPicker market={cotMarket} markets={cotMarkets}
            onSelect={cotMarketId => updateOptions(panel.id, { cotMarketId })} />
          : analystRatings ? <AnalystRatingsToolbar data={ratingsMarket} settings={analystRatings} onSettings={setAnalystRatings} />
          : topMovers ? <TopMoversToolbar data={moversMarket} settings={topMovers} onSettings={setTopMovers} />
          : primaryJournalPanel?.id === panel.id && onJournalRange ? <>
            {!guestJournal && panel.kind === 'journal-trades' && <AddJournalTrade apply={apply} />}
            <JournalControls range={journalRange} onRange={onJournalRange} />
          </> : panel.kind === 'journal-trades' ? !guestJournal && <AddJournalTrade apply={apply} />
          : positionList ? !guestJournal && <AddOpenPosition initialTicker={symbol ?? undefined} apply={apply} />
          : industryRanks ? <IndustryRanksToolbar data={market} settings={industryRanks} onSettings={setIndustryRanks} />
          : seasonality ? <SeasonalityControls settings={seasonality} onSettings={setSeasonality}
            ticker={seasonalityTicker} symbols={chartSymbols} onTicker={panelSelectSymbol} />
          : panel.kind === 'grotection'
            ? <GrotectionMarker settings={panel.grotection} lists={grotectionLists} />
          : panel.kind === 'news'
            ? <NewsControls settings={panel.news} onSettings={setNews} lists={grotectionLists} />
          : panel.kind === 'dex-volume'
            ? <DexFlowControls settings={dexFlow} onSettings={setDexFlow} />
          : panel.kind === 'on-chain-cvd'
            ? <DexFlowControls settings={cvd} onSettings={setCvd} />
          : panel.kind === 'dex-rvol'
            ? <DexFlowControls settings={rvol} onSettings={setRvol} />
          : panel.kind === 'whale-volume'
            ? <WhaleFlowControls settings={whale} onSettings={setWhale} />
          : panel.kind === 'dex-depth'
            ? <LiquidityDepthControls settings={depth} onSettings={setDepth} />
          : panel.kind === 'large-transfers'
            ? <LargeTransferControls settings={transfers} onSettings={setTransfers} />
          : panel.kind === 'market-status'
            ? <MarketStatusMarker settings={panel.marketStatus} />
          : panel.kind === 'world-map'
            ? <Suspense fallback={null}><WorldMapControls settings={panel.worldMap} onSettings={setWorldMap} /></Suspense>
          : panel.kind === 'custom-index'
            ? <CustomIndexMarker indexes={market.customIndexes} selected={panel.customIndexId} />
          : panel.kind === 'performance-chart' ? <PerformanceChartToolbar data={priceMarket}
            settings={panel.performanceChart} onSettings={setPerformanceChart} />
          : panel.kind === 'heat-map' ? <HeatMapToolbar data={priceMarket} settings={panel.heatMap} onSettings={setHeatMap} />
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
          : themeTracker ? <ThemeTrackerSettingsPanel data={market} update={updateMarket} />
          : watchlist ? <><button type="button" role="menuitem" tabIndex={-1} onClick={() => {
          void updateWatchlist(current => ({ ...current, treeOnRight: !current.treeOnRight }));
        }}>Move sidebar to the {watchPreferences.treeOnRight ? 'left' : 'right'}</button>
        <button type="button" role="menuitemcheckbox" aria-checked={Boolean(watchPreferences.treeResizable)} tabIndex={-1}
          onClick={() => void updateWatchlist(current => ({ ...current, treeResizable: !current.treeResizable }))}>Resize sidebar by dragging</button></> : undefined}
        onDelete={wingSide !== undefined
          ? () => void apply({ type: 'remove-wing', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id })
          : joined ? undefined : () => { panelPopups.dock(panel.id); save(panels.filter(item => item.id !== panel.id)); }} />;
    return <>
      {panel.kind === 'chart' ? <Suspense fallback={header()}>
        <ChartPanel loading={<>{header()}<p className="grid-panel-placeholder" role="status">Loading chart…</p></>} symbol={panelSymbol} header={header} settings={panel.chartSettings ?? DEFAULT_CHART} library={withDefaultActions(chartLibrary)}
          openPublicLibrary={() => onOpenAppPage('public-library')}
          panelId={panel.id} size={size} selectSymbol={panelSelectSymbol} searchSymbols={chartSymbols} syncGroup={chartSync} syncSettings={dashboard.chartSync}
          company={chartCompany(market, panelSymbol)} dashboardId={dashboard.id} drawingSources={drawingSources}
          openDrawingSource={async (source, key) => {
            if (key.startsWith('symbol:')) await apply({ type: 'update-chart-settings', folderId: source.folderId,
              id: source.dashboardId, panelId: source.chartId, update: current => current, symbol: key.slice(7) });
            if (source.dashboardId !== dashboard.id) await apply({ type: 'select-dashboard', id: source.dashboardId });
          }}
          fundamentals={panelSymbol ? market.fundamentals?.[panelSymbol] : undefined}
          setSync={chartCount > 1 ? (key, enabled) => void apply({ type: 'set-chart-sync', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, key, enabled }) : undefined}
          applyToDashboard={chartCount > 1 ? section => void apply({ type: 'apply-chart-appearance', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, section }) : undefined}
          update={(update, symbol) => apply({ type: 'update-chart-settings', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, update, symbol })}
          views={panel.chartView}
          saveView={view => void apply({ type: 'set-chart-view', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, view })}
          updateLibrary={update => void apply({ type: 'update-chart-library', update })}
          wingSettings={<WingSettings wings={chartWings} apps={apps}
            onAdd={kind => void apply({ type: 'add-wing', folderId: dashboard.folderId, id: dashboard.id,
              panelId: crypto.randomUUID(), chartId: panel.id, kind })}
            onRemove={panelId => void apply({ type: 'remove-wing', folderId: dashboard.folderId, id: dashboard.id, panelId })} />} />
      </Suspense> : program ? <Suspense fallback={header()}>
        <PanelEventContext.Provider value={{ hub: connections.hub, id: panel.id, color: linkColor }}>
          <PanelConnectionContext.Provider value={connections.connect(panel.id, linkColor, panelSymbol, panelSelectSymbol)}>
            <ProgramFrame key={program} header={header()} code={program} dashboard={dashboard.id + '.' + panel.id}
              legacyPanelId={panel.id} />
          </PanelConnectionContext.Provider>
        </PanelEventContext.Provider>
      </Suspense> : panel.kind === 'x-feed' ? <XFeed header={actions => header(undefined, actions)} />
        : <Suspense fallback={<p className="grid-panel-placeholder" role="status">Loading…</p>}>
      {header()}
      <div className="grid-panel-content">
        {panel.kind === 'fundamentals' ? <MetricsPanel symbol={panelSymbol} data={market} update={updateMarket} />
          : guestJournal && (panel.kind === 'notes' || panel.kind === 'journal-notebook' || panel.kind === 'journal-model-books')
            ? <JournalGuestLibrary data={guestJournal} kind={panel.kind} />
          : panel.kind === 'notes' ? <NotesPanel symbol={panelSymbol} data={market} selectSymbol={panelSelectSymbol} update={updateMarket} />
          : watchlist ? panel.watchlist
            ? <IndependentWatchlist {...watchlistProps} floating={popup?.mode === 'floating'} panel={panel} market={market} today={calendarToday} />
            : <WatchlistPanel {...watchlistProps} floating={popup?.mode === 'floating'} data={watchlistMarket} />
          : panel.kind === 'bubble-chart' ? <BubbleChart data={priceMarket} symbol={panelSymbol} selectSymbol={panelSelectSymbol} settings={panel.bubbleChart}
            onSettings={bubbleChart => updateOptions(panel.id, { bubbleChart })} />
          : panel.kind === 'team' ? team
            ? <Suspense fallback={<p className="grid-panel-placeholder" role="status">Loading Team…</p>}>
              <TeamPanel account={team.profile} dashboards={team.dashboards} notebook={journalNotebook} market={market}
                journal={{ trades: journalTrades, positions: openPositions, notebook: journalNotebook, books: journalModelBooks, theme: team.theme }} />
            </Suspense>
            : <p className="grid-panel-placeholder" role="status">Team collaboration is unavailable on this deployment.</p>
          : panel.kind === 'strategies' ? <StrategiesPanel strategies={strategies} folders={strategyFolders}
            lists={market.lists} selected={strategyFor(linkColor)} onSelect={selectStrategyFor(linkColor)}
            apply={apply} symbol={panelSymbol}
            columns={readStrategyColumns(panel.strategyColumns)}
            onColumns={strategyColumns => applyOptions(panel.id, { strategyColumns })}
            folderId={panel.strategyFolderId ?? null}
            onFolder={strategyFolderId => updateOptions(panel.id, { strategyFolderId })}
            treeCollapsed={panel.strategyTreeCollapsed === true}
            onTreeCollapsed={collapsed => updateOptions(panel.id, { strategyTreeCollapsed: collapsed || undefined })} />
          : panel.kind === 'strategy-results' ? <StrategyResultsPanel lists={market.lists}
            strategy={strategies.find(item => item.id === strategyFor(linkColor))}
            columns={readResultColumns(panel.resultColumns)}
            onColumns={resultColumns => applyOptions(panel.id, { resultColumns })}
            period={panel.resultPeriod ?? 'months'}
            onPeriod={resultPeriod => updateOptions(panel.id, { resultPeriod })} />
          : panel.kind === 'ai-terminal' ? <AiTerminal data={market} state={aiTerminal} selected={symbol}
            selectSymbol={selectSymbol} apply={apply} update={updateMarket} />
          : panel.kind === 'naaim-exposure' ? <Suspense fallback={null}><NaaimExposure reports={market.naaimReports ?? []}
            prices={market.priceHistory} /></Suspense>
          : panel.kind === 'investment-clock' ? <EconomicQuadrants />
          : panel.kind === 'credit-cycle' ? <CreditQuadrants />
          : panel.kind === 'fear-greed' ? <FearGreed />
          : panel.kind === 'aaii-sentiment' ? <AaiiSentiment />
          : panel.kind === 'grotection' ? <Grotection settings={panel.grotection}
            lists={grotectionLists} prices={priceMarket.priceHistory} />
          : panel.kind === 'custom-index' ? <CustomIndexPanel indexes={market.customIndexes}
            selected={panel.customIndexId} prices={priceMarket.priceHistory} />
          : panel.kind === 'news' ? <News settings={panel.news} lists={grotectionLists}
            items={market.news} onSymbol={panelSelectSymbol} />
          : panel.kind === 'dex-volume' ? <DexTradeFeed monitorPanel="dex-volume" token={dexFlow.token}
            saved={!!market.dexFlow?.[dexFlow.token]?.length}>
            {feed => <DexFlow settings={dexFlow} flow={feed?.flow ?? market.dexFlow?.[dexFlow.token]} />}
          </DexTradeFeed>
          : panel.kind === 'on-chain-cvd' ? <DexTradeFeed monitorPanel="on-chain-cvd" token={cvd.token}
            saved={!!market.dexFlow?.[cvd.token]?.length}>
            {feed => <OnChainCvd settings={cvd} flow={feed?.flow ?? market.dexFlow?.[cvd.token]} />}
          </DexTradeFeed>
          : panel.kind === 'dex-rvol' ? <DexRelativeVolume settings={rvol} flow={market.dexFlow?.[rvol.token]} />
          : panel.kind === 'market-status' ? <MarketStatusBoard settings={panel.marketStatus} />
          : panel.kind === 'world-map' ? <Suspense fallback={null}><WorldMapBoard settings={panel.worldMap} onSettings={setWorldMap} /></Suspense>
          : panel.kind === 'large-transfers' ? <LargeTransfers settings={panel.transfers}
            transfers={market.largeTransfers?.[transfers.token]?.[transfers.tier]} />
          : panel.kind === 'dex-depth' ? <LiquidityDepth settings={panel.depth}
            book={market.depthBooks?.[depth.token]} />
          : panel.kind === 'whale-volume' ? <DexTradeFeed monitorPanel="whale-volume" token={whale.token}
            saved={!!market.whaleFlow?.[whale.token]?.[whale.tier]?.length}>
            {feed => <WhaleFlow settings={whale} allFlow={feed?.flow ?? market.dexFlow?.[whale.token]}
              flow={feed?.large[whale.tier] ?? market.whaleFlow?.[whale.token]?.[whale.tier]} />}
          </DexTradeFeed>
          : seasonality ? <Seasonality settings={seasonality} ticker={seasonalityTicker}
            closes={seasonalityTicker ? market.priceHistory?.[seasonalityTicker] : undefined} />
          : panel.kind === 'cot-positioning' ? <CotPositioning market={cotMarket} loading={cotFeed.loading} retry={cotFeed.retry} />
          : panel.kind === 'market-brief' ? <MarketBrief snapshot={market.marketBrief ?? closingBrief} />
          : analystRatings ? <AnalystRatings data={ratingsMarket} settings={analystRatings} onSettings={setAnalystRatings}
            selected={symbol} selectSymbol={selectSymbol} update={updateMarket} apply={apply} />
          : topMovers ? <TopMovers data={moversMarket} settings={topMovers} onSettings={setTopMovers}
            selected={symbol} selectSymbol={selectSymbol} update={updateMarket} apply={apply} />
          : panel.kind === 'journal-trades' ? <JournalTrades trades={journalRows} apply={guestJournal ? undefined : apply} history={journalHistory} />
          : panel.kind === 'journal-notebook' ? <JournalNotebookPanel notebook={journalNotebook} theses={journalTheses} author={journalAuthor} account={team?.profile}
            apply={apply} history={journalHistory} symbol={panelSymbol ?? journalSymbol} />
          : panel.kind === 'journal-model-books' ? <ModelBooksPanel books={journalModelBooks}
            apply={apply} history={journalHistory} symbol={panelSymbol ?? journalSymbol} />
          : isJournalOverview(panel.kind) ? <JournalOverview kind={panel.kind} summary={journalStats} endDate={journalRange.to}
            history={journalMarket} />
          : positionList ? <OpenPositions positions={openPositions} selected={panelSymbol} selectSymbol={panelSelectSymbol}
            apply={guestJournal ? undefined : apply} settings={positionList} onSettings={setPositionList} />
          : industryRanks ? <IndustryRanks key={industryRanks.level} data={market} settings={industryRanks}
            onSettings={setIndustryRanks} selected={symbol} selectSymbol={selectSymbol} update={updateMarket} />
          : panel.kind === 'performance-chart' ? <PerformanceChart data={priceMarket}
            settings={panel.performanceChart} selected={panelSymbol} selectSymbol={panelSelectSymbol} />
          : panel.kind === 'heat-map' ? <HeatMap data={priceMarket} selected={panelSymbol} selectSymbol={panelSelectSymbol}
            settings={panel.heatMap} failed={panelPrices.failedSymbols.length > 0 &&
              (priceScopes.get(panel.id) ?? []).some(ticker => panelPrices.failedSymbols.includes(historySymbolFor(ticker) ?? ticker))} />
          : extremes ? <NewHighsLows bars={dailyBars} companies={marketCompanies(market)}
            data={market} selected={symbol} selectSymbol={selectSymbol} update={updateMarket} settings={extremes} onSettings={setExtremes} />
          : marketStage ? <StageAnalysis key={marketStage.level} bars={dailyBars}
            companies={marketCompanies(market)} selected={symbol} selectSymbol={selectSymbol}
            settings={marketStage} onSettings={setMarketStage} />
          : themeTracker ? <ThemeTracker quotes={dailyBars}
            data={market} settings={themeTracker} selected={symbol} selectSymbol={selectSymbol} />
          : economic ? <EconomicCalendar events={economicEvents} today={calendarToday} settings={economic} />
          : panel.kind === 'earnings-calendar' ? <EarningsCalendar events={earningsEvents} today={calendarToday}
            settings={panel.earningsCalendar ?? defaultEarningsSettings}
            onSettings={earningsCalendar => updateOptions(panel.id, { earningsCalendar })}
            selected={symbol} selectSymbol={selectSymbol} update={updateMarket} />
          : panel.kind === 'market-breadth' ? <MarketBreadth bars={dailyBars} close={closeData} />
          : positionSize ? <PositionSizeCalculator data={priceMarket} selected={symbol}
            settings={positionSize} onSettings={setPositionSize} />
          : reports ? <ReportsPanel data={market} selected={selectedReports} expanded={!!activeReportPicker}
            onChoose={anchor => openReportPicker(anchor, true)} />
          : panel.kind === 'alerts' ? <AlertsPanel alerts={alerts} history={alertHistory} data={market}
            selected={symbol} selectSymbol={selectSymbol} apply={apply} />
          : <p className="grid-panel-placeholder">{content}</p>}
      </div>
      </Suspense>}
      {panel.kind === 'chart' && panelSymbol && market.comparisonSymbols?.some(ticker => ticker !== panelSymbol) &&
        <div className="market-chart-content"><ChartComparison data={market} primary={panelSymbol} /></div>}
      {activeReportPicker && <ReportsPicker anchor={activeReportPicker.anchor} point={activeReportPicker.point}
        screens={reportOptions} selected={selectedReports} onChange={setReportSources} onClose={() => setReportPicker(undefined)} />}
{/* A asa anda sozinha pela borda, então cada uma se desenha no lugar dela; a gaveta
          sai logo depois para abrir por cima do gráfico, uma por borda. */}
      {chartWings.map(item => <Fragment key={item.id}>
        <WingTab panel={item} open={openWings[wingSlot(item.wing!)] === item.id} appName={appName}
          onToggle={toggleWing} onGrab={grabWing} onMove={moveWing} />
        {openWings[wingSlot(item.wing!)] === item.id && renderPanel({ panel: item, rect: item }, grid)}
      </Fragment>)}
    </>;
  }

  /* O botão direito no fundo do dashboard abre o menu da engrenagem do Add Apps, que é
     o menu da página. Dentro de uma caixa não: ali o botão direito é do app que mora
     nela, e quem já tratou o clique o marca como tratado. */
  function backgroundMenu(event: MouseEvent<HTMLDivElement>) {
    if (!onAppsMenu || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest('.grid-panel, .dashboard-grid-separator')) return;
    event.preventDefault();
    onAppsMenu({ anchor: event.currentTarget, point: pointOf(event) });
  }

  return <>
    {/* The scrollable viewport sets the row height; the grid container must be its direct child. */}
    <div className="dashboard-grid-viewport" data-catalog-open={catalogOpen || undefined} data-scroll={verticalScroll || undefined}
      onContextMenu={backgroundMenu}>
      <PanelGrid panels={panels} joined={joined} verticalScroll={verticalScroll} insertion={insertion}
        onChange={save} onJoined={saveJoined} gestures={gestures}>{(grid, joinedResize) => {
        const joinedHighlights = new Set(joined ? panels.filter(panel => panel.kind === 'separator')
          .map(panel => separatorGap(panel, joinedResize.dividers)?.id) : []);
        return <section ref={grid.containerRef} className="dashboard-grid" aria-label={`Panels for ${dashboard.name}`}
        data-gesture={grid.gesture} data-joined={joined || undefined} style={grid.containerStyle} {...grid.containerProps}>
        {!panels.length && !grid.adding && <div className="dashboard-grid-empty">
          <AddAppsButton placement="empty-dashboard" expanded={catalogOpen} onOpen={onToggleCatalog} />
        </div>}
        {grid.items.map(item => renderPanel(item, grid))}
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
            style={linePosition(candidate, gap, grid.rowHeight)} aria-hidden="true"><hr /></div>;
        })()}
        {grid.preview && grid.preview.rect.kind !== 'separator' && <div className="grid-preview" data-invalid={grid.preview.invalid || undefined} style={grid.position(grid.preview.rect)}
          aria-hidden="true">{appName(grid.preview.rect.kind)}</div>}
      </section>;
      }}</PanelGrid>
    </div>
    {separatorMenu && selectedSeparator && <SeparatorActions anchor={separatorMenu.anchor} label="Separator actions"
      orientation={selectedSeparator.separatorOrientation ?? 'horizontal'} canRotate={direction => gaps.some(gap => gap.axis === (direction === 'vertical' ? 'x' : 'y'))}
      onRotate={direction => rotateSeparator(selectedSeparator, direction)}
      onDelete={() => save(panels.filter(panel => panel.id !== selectedSeparator.id))} onClose={() => setSeparatorMenu(undefined)} />}
    {catalogOpen && <AppsCatalog journalOnly={!!guestJournal} onAddSeparator={selectableGaps.length ? addSeparator : undefined} themeSettings={themeSettings}
 soundsEnabled={appSounds} onOpenAppPage={onOpenAppPage} apps={apps} preferences={catalogPreferences} layout={layout} onPreference={onPreference} onAdd={add}
      onDelete={kind => apply({ type: 'delete-catalog-app', kind })} onClose={closeCatalog}
      onMove={(kind, from, to, insertion) => apply({ type: 'move-catalog-app', kind, from, to, insertion })}
      onSetExpanded={(section, expanded) => apply({ type: 'set-catalog-section', section, expanded })}
      onDragStart={startCatalogDrag} onDragEnd={() => setInsertion(undefined)} />}
    {appsMenu && <AppsSettingsMenu {...appsMenu} themeSettings={themeSettings} layout={layout} onPreference={onPreference}
      onAddSeparator={selectableGaps.length ? addSeparator : undefined} onOpenAppPage={onOpenAppPage}
      onClose={() => onAppsMenu?.()} />}
  </>;
});
