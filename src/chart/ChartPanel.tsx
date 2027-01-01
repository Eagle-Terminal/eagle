import { useDelivery } from '../monitor/delivery.ts';
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { DrawingDialog } from './DrawingDialog.tsx';
import { DrawingList } from './DrawingList.tsx';
import { ChartContextMenu } from './ChartContextMenu.tsx';
import type { ChartContext } from './ChartContextMenu.tsx';
import type { DrawingSource } from './DrawingTree.tsx';
import { StaticChartControls } from './StaticChartControls.tsx';
import { staticViewport } from './staticChart.ts';
import { DrawingToolbar } from './DrawingToolbar.tsx';
import { useChartDrawings } from './useChartDrawings.ts';
import { CHART_NAVIGATION_VISIBILITY, chartClock24, chartTimezone, DEFAULT_CHART_TIMEZONE, DEFAULT_RIGHT_MARGIN, resolveDataBox } from './chartAppearance.ts';
import { formatCrosshairTime } from './engine/core/timeTicks.ts';
import type { ManualPriceView } from './engine/core/priceScale.ts';
import { calculateDataBarATR, dataPointLabel, dataBarValues, isDailyPoint, matchingRule } from './chartDataBar.ts';
import { formatPanelValue, panelFieldValue } from '../metrics/metricSections.ts';
import type { Fundamentals } from '../metrics/metricSections.ts';
import { useMetricSnapshots } from '../metrics/useMetrics.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';
import type { ChartSyncGroup, ChartSyncKey, ChartSyncSettings } from './chartSync.ts';
import { sourcePrice } from './calc/indicators.ts';
import { ema, sma } from './calc/ma.ts';
import { removeCustomTimeframe, CHART_TYPES, INDICATORS, TIMEFRAMES, availableIndicator, favoritePositions, indicatorLabel, indicatorShowsLegendValues, indicatorVisible, moveChartFavorite, restoreChartFavorite, saveFavoriteGroup, newBuilderIndicator, newIndicator, toggleChartFavorite, toggleDrawingFavorite, toggleFavoriteSeparator } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, ChartTemplate, ChartTemplateOptions, IndicatorKind, TemplateSettings, Timeframe } from './chartSettings.ts';
import { WatchArrow } from '../dashboard/WatchArrow.tsx';
import { ChartShortcuts, useShortcutCapacity } from './ChartShortcuts.tsx';
import { ChartPicker, ChartSettingsMenu, drawingShortcuts } from './ChartMenus.tsx';
import { CHART_TYPE_ICONS, DRAWING_ICONS } from './chartIcons.tsx';
import type { DrawingTemplate } from './drawingStorage.ts';
import { IndicatorMenu } from './IndicatorMenu.tsx';
import { useBuilderIndicators, type SavedIndicator } from '../builder/savedIndicators.ts';
import { useBuilderPine, type BuilderPineStudy } from './builderPine.ts';
import { PineOverlay } from '../builder/PineOverlay.tsx';
import type { PickerSection, Shortcut } from './ChartMenus.tsx';
import type { PanelSize } from '../workspace.ts';
import { ChartSymbolSearch } from './ChartSymbolSearch.tsx';
import type { ChartSearchSymbol } from './ChartSymbolSearch.tsx';
import { LIGHT_THEME_COLORS, toolDefaults, type Chart, type Badge, type ChartColors, type CrosshairStyle, type Drawing, type DrawingStyle, type GridMode, type IndicatorLabelMode, type LineStyle, type Pane, type PriceLine, type Series, type ToolId } from './engine/index.ts';
import { ChartView } from './engine/react/ChartView.tsx';
import type { LayoutEvent } from './engine/types.ts';
import { navigateTime } from './engine/interaction.ts';
import { displayChartTime, extendedSessionBands } from './barAggregation.ts';
import type { Bar } from './barAggregation.ts';
import { HISTORY_RECENT_BARS, benchmarkNeed, coversStudyWindow, coversUtcWindow, emptyBars, historyIntervalOf, historySymbolFor, historyTimeframesFor,
  isHistorySeries, isHistorySymbol, pineLiveDaily, preloadHistory, sourceNeed, useBenchmarkRanges, useChartHistory, useTimeframeRange, utcBenchmarkNeed, weekdaysPerBar } from './historyPilot.ts';
import { meter } from '../eagleTimings.ts';
import { useChartWants } from './symbolPrefetch.ts';
import { retryLiveSession } from './liveSession.ts';
import { useOpeningDeadline } from './openingSession.ts';
import { intradayBase, intradayMinutes, sameBar, STATIC_INTRADAY_TIMEFRAMES } from './intraday.ts';
import type { IntradayTimeframe, SessionMode } from './intraday.ts';
import { HISTORY_SWITCH_BARS, anchorView, barsAfter, captureView, carryView, followingNow, indicatorWarmup, keepAnchor, leaveFraming, openingView, placeFraming,
  placeView, restoreView, switchPlacement, switchRequest, untouchedFraming, viewNeed } from './chartView.ts';
import type { ChartViews, HistoryNeed, PlacedView, PriceFraming, SavedChartView, SwitchRequest } from './chartView.ts';
import type { HistoryInterval, HistorySymbol, HistoryTimeframe } from './historyPilot.ts';
import { HistoryTravel } from './historyTravel.ts';
import { isCryptoSymbol } from './historyUniverse.ts';
import { isIntraday, timeframeCount, timeframeInfo } from './timeframes.ts';
import { engineSeriesType, isBarChart, isCandleChart, paintPriceBars, priceData, type PriceColorLayer } from './priceSeries.ts';
import { chartCountdown } from './chartCountdown.ts';
import { eventMarkers, shownEventKinds, watermarkLines } from './chartInfo.ts';
import type { ChartCompany, ChartEvent } from './chartInfo.ts';
import type { ApplySection } from './chartAppearance.ts';
import { kmaSeries, updateRsSeries } from './studies.ts';
import type { RsSeries } from './studies.ts';
import { DEFAULT_RS_OFFSET } from './studySettings.ts';
import { dailyInput, sameBars, StudyResults } from './studyResults.ts';
import { DEFAULT_OPENING_RANGE_SESSIONS, seriesOverlayHasLayer, technicalDefinition } from './technicalCatalog.ts';
import { calculateTechnical, resolveStudyFills, updateStudyLines } from './technicalStudies.ts';
import type { StudyOutput, StudyReadout } from './technicalStudies.ts';
import { historyNotice, reportChartNotice, type ChartNotice } from './historyNotices.ts';

const THEME: ChartColors = {
  background: '#080808', grid: '#222222', separator: '#202020', separatorAxis: '#202020',
  priceAxisText: '#a2a2a2', sessionBreak: '#303030', timeAxisBackground: '#0b0b0b',
  timeAxisBorder: '#202020', timeAxisText: '#a2a2a2', crosshairLabelBackground: '#303030',
  crosshairTimeText: '#eaeaea',
};
const translucency = (color: string, percent: number) => color + Math.round(255 * percent / 100).toString(16).padStart(2, '0');
const travelPlace = ({ timeScale: ts }: Chart) => ({ left: ts.xToIndex(0) + 0.5, visible: ts.width / ts.spacing, count: ts.count });
const CHART_OPTIONS = { fontFamily: 'Arial, sans-serif' };
const volumeFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const TIME_NAVIGATION_BUTTONS = [
  ['left', <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 5-7 7 7 7M4 12h16" /></svg>, 'Scroll left'],
  ['right', <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 5 7 7-7 7M20 12H4" /></svg>, 'Scroll right'],
  ['zoomIn', '+', 'Zoom in'],
  ['zoomOut', '−', 'Zoom out'],
] as const;

function resetDrawing(drawing: Drawing) {
  const { style, options } = toolDefaults(drawing.type);
  drawing.style = style;
  drawing.options = { ...options, visibleOn: drawing.options.visibleOn };
}

export type ChartHeaderAction = {
  key: string; label: string; icon: ReactNode; pinned: boolean;
  open: (anchor: HTMLButtonElement) => void; togglePin: () => void;
};
export type ChartHeaderControls = {
  shortcuts: ReactNode;
  timeControls?: ReactNode;
  open: (menu: 'picker' | 'settings', anchor: HTMLButtonElement) => void;
  actions: ChartHeaderAction[];
};
type Update<T> = (update: (current: T) => T) => void;
type OpenMenu = { kind: 'picker' | 'settings' | 'indicator' | 'drawingList' | 'search'; anchor: HTMLElement; point?: { x: number; y: number }; id?: string; section?: PickerSection };

type StudySeries = { series: Series[]; readout?: StudyReadout; pane?: Pane; inputs?: string[] };
type BuilderResults = ReturnType<typeof useBuilderPine>;

/**
 * The view to place while bars arrive (saved, or from a template), until the user moves the chart; null: the default.
 * `scale`: the manual price range saved with the view the panel opened with, placed once the bars arrive; `exact`: the
 * range on screen carried to another timeframe of the same symbol.
 * `switchTo`: a switch out of an older stretch, placed once the destination's newest bars are in (switchPlacement).
 */
type Placement = { series: string; target: PlacedView | null; scale?: { series: string; low: number; high: number; exact?: true };
  switchTo?: SwitchRequest; zoomedWhileLoading?: true;
  /** The panel opened with a view it had saved: its size is known before there are bars. */
  saved?: true };

const PRICE_PANE_RATIO = 4;
const defaultPaneRatio = (kind: IndicatorKind) => kind === 'rsline' ? 1.25 : kind === 'volume' ? 1 : 1.15;

type ChartSeries = {
  pane: Pane;
  volumePane?: Pane;
  price?: Series;
  /** The badges of the price axis other than the countdown, which changes on its own every second. */
  priceBadges: Badge[];
  countdown: string | null;
  hasStudyBarColors?: boolean;
  results: StudyResults;
  averages: Map<string, Series>;
  relativeStrength: Map<string, RsSeries>;
  technical: Map<string, { pane: Pane; lines: Map<string, Series>; readout?: StudyReadout }>;
};

/**
 * Ordem dos painéis a partir do `abovePrice` de cada indicador. Tem que ser chamada por todo
 * efeito que cria ou remove painel: `addPane` põe no fim da pilha, então um painel refeito desce
 * para baixo do preço até alguém reordenar. Quando a ordem já está certa, `orderPanes` não faz nada.
 */
function orderStudyPanes(chart: Chart, current: ChartSeries, indicators: ChartSettings['indicators']) {
  const above: Pane[] = [], below: Pane[] = [];
  for (const indicator of indicators) {
    const pane = current.relativeStrength.get(indicator.id)?.pane ?? current.technical.get(indicator.id)?.pane ??
      (indicator.kind === 'volume' ? current.volumePane : undefined);
    if (pane && pane !== current.pane) (indicator.abovePrice ? above : below).push(pane);
  }
  chart.orderPanes([...above, current.pane, ...below]);
}

function showPriceBadges({ pane, priceBadges, countdown }: ChartSeries, bar?: Bar) {
  pane.setBadges(bar && countdown ? [...priceBadges, { price: bar.close, color: '#1e1f23', textColor: '#d1d2d6', text: countdown, attachBelow: true }] : priceBadges);
}

function priceWindow(bars: Bar[], chart: Chart) {
  const { from, to } = chart.timeScale.visibleDataRange();
  if (!bars[from] || !bars[to]) return;
  let low = Infinity;
  let high = -Infinity;
  for (let index = from; index <= to; index++) {
    low = Math.min(low, bars[index].low);
    high = Math.max(high, bars[index].high);
  }
  return { low, high, base: bars[from].close };
}

/** The rightmost visible bar when no visible bar reaches the prices `low` to `high`; undefined when one does. */
function barOutside(bars: Bar[], chart: Chart, low: number, high: number) {
  const { from, to } = chart.timeScale.visibleDataRange();
  if (!bars[from] || !bars[to]) return;
  for (let index = from; index <= to; index++) if (bars[index].high >= low && bars[index].low <= high) return;
  return bars[to];
}

function useChartSeries(chart: Chart | null, settings: ChartSettings, bars: Bar[], daily: Bar[], symbol: string, builderResults: BuilderResults,
  benchmarks: Partial<Record<HistorySymbol, Bar[]>> | undefined, placement: { current: Placement }, scaleZoom = 1,
  liveSession?: string, company?: ChartCompany, events?: ChartEvent[], liveThrough?: number, openingMinutes = emptyBars) {
  const view = useRef<ChartSeries | null>(null);
  const { appearance, type, indicators, timeframe } = settings;
  const advanced = appearance.advanced;
  // A crypto pair trades around the clock on the UTC day: no Regular or Extended session.
  const cryptoPair = isCryptoSymbol(historySymbolFor(symbol));
  const extended = !cryptoPair && advanced?.session === 'Extended';
  const barType = isBarChart(type);
  const usesBarColors = barType || type === 'columns';
  const upColor = String((usesBarColors ? advanced?.barUp : undefined) ?? appearance.up);
  const downColor = String((usesBarColors ? advanced?.barDown : undefined) ?? appearance.down);
  const priceSource = String((type === 'columns' ? advanced?.columnSource : advanced?.priceSource) ?? 'Close');
  // As colunas pintam cada barra no dado, então a cor do estilo de Columns entra aqui também.
  const columnUp = type === 'columns' ? String(advanced?.columnUp ?? upColor) : upColor;
  const columnDown = type === 'columns' ? String(advanced?.columnDown ?? downColor) : downColor;
  const prices = useMemo(() => priceData(type, bars, columnUp, columnDown, advanced?.previousClose !== false, priceSource),
    [type, bars, columnUp, columnDown, advanced?.previousClose, priceSource]);
  const countdownOn = advanced?.countdown === true;
  const [studySeries, setStudySeries] = useState(new Map<string, StudySeries>());
  const lastData = useRef<{ bars: typeof bars; daily: typeof daily; series: string; timeframe: Timeframe; liveSession?: string } | null>(null);
  const pendingPriceView = useRef<ManualPriceView | undefined>(undefined);
  const framed = useRef<PriceFraming & { series: string }>(undefined);
  useEffect(() => chart?.on('view', () => { framed.current = undefined; }), [chart]);
  const targetView = placement.current.target;

  // The price pane exists before the bars are placed, so a saved price scale applies to bars already in the cache.
  useLayoutEffect(() => {
    if (!chart) return;
    const pane = chart.addPane({ ratio: PRICE_PANE_RATIO, minHeight: 0.3, marginTop: 0.14 });
    view.current = { pane, priceBadges: [], countdown: null, results: new StudyResults(), averages: new Map(), relativeStrength: new Map(), technical: new Map() };
    return () => {
      if (view.current?.volumePane) chart.removePane(view.current.volumePane);
      for (const study of view.current?.relativeStrength.values() ?? []) chart.removePane(study.pane);
      for (const study of view.current?.technical.values() ?? []) {
        if (study.pane !== pane) chart.removePane(study.pane);
      }
      chart.removePane(pane);
      view.current = null;
      lastData.current = null;
      pendingPriceView.current = undefined;
    };
  }, [chart]);

  // The right margin applies before the bars are placed; with the newest bar on screen the space becomes exactly the new
  // margin, also for a view still being placed.
  const rightMargin = Number(advanced?.rightMargin ?? DEFAULT_RIGHT_MARGIN);
  useLayoutEffect(() => {
    if (!chart) return;
    chart.setRightMargin(rightMargin);
    const target = placement.current.target;
    const ts = chart.timeScale;
    if (target?.follow && ts.count && ts.width && ts.lastCenterVisible()) placement.current.target = followingNow(chart, target);
  }, [chart, rightMargin, placement]);

  useLayoutEffect(() => {
    if (!chart) return;
    if (lastData.current?.bars === bars) {
      lastData.current.liveSession = liveSession;
      if (targetView) placeView(chart, targetView, 0);
      return;
    }
    const previous = lastData.current;
    const series = placement.current.series;
    const scale = view.current?.pane.scale;
    // More bars of the same series: older pages and the bar in progress move nothing; new bars at the right follow the
    // rules of keepAnchor (chartView.ts).
    const anchor = previous?.series === series && previous.bars.length ? anchorView(chart) : null;
    // The first answer of the session in progress completes the series being opened: its bars are not new ones. A new
    // session replacing the last one, on a chart left open, brings new bars.
    const joining = !!anchor && !!liveSession && previous?.liveSession === undefined;
    // The opening ends with the first arrival that changes the newest bar or adds bars after it, other than that first
    // answer: from then on a manual price range stays where it is, also when new bars leave it.
    const before = anchor ? previous!.bars.at(-1)! : undefined;
    const newest = bars.at(-1);
    if (before && !joining && (!newest || !sameBar(before, newest))) {
      placement.current.scale = undefined;
      framed.current = undefined;
    }
    // A manual price scale stays manual on another symbol or timeframe, framed relative to the visible prices. A
    // series with no bars keeps the framing pending for the next one that has bars.
    if (previous && previous.series !== series) {
      framed.current = undefined;
      if (previous.bars.length && scale) {
        pendingPriceView.current = leaveFraming(scale, priceWindow(previous.bars, chart));
      }
    }
    // The framing carried to a series is placed again as its first bars arrive (a head, then the older days a grouped
    // timeframe needs), so it does not stay fitted to the first page; a gesture, a change of the scale or the end of the
    // opening ends it.
    else if (framed.current?.series === series && scale) {
      pendingPriceView.current = untouchedFraming(scale, framed.current);
      if (!pendingPriceView.current) framed.current = undefined;
    }
    const keep = !anchor && advanced?.keepOffset && previous && previous.daily !== daily;
    const viewport = keep ? chart.viewport() : null;
    lastData.current = { bars, daily, series, timeframe, liveSession };
    // New bars leave the price scales waiting for their next fit to the prices (PriceScale.ready). More bars of the
    // same series leave a manual range as it was, so it stays ready: for gestures, and for a view saved before the
    // next frame, which would otherwise lose the manual scale.
    const ready = !!anchor && !!scale && !scale.autoScale && scale.ready;
    // An update of the bar in progress keeps the timeline: no scale waits for a new fit and only that bar is redrawn.
    if (anchor && previous!.bars.length === bars.length && bars.every((bar, index) => bar.time === previous!.bars[index].time)) chart.invalidate('top');
    else chart.setTimes(bars.map(bar => bar.time));
    if (ready) scale!.ready = true;
    chart.setBarSource(index => bars[index] ?? null);
    // A saved view is placed again on every arrival, so partial pages keep its zoom and position. New bars at the right
    // move a following one like any view, and it goes on from there.
    if (anchor && !joining && targetView?.follow && barsAfter(chart, anchor) > 0) {
      keepAnchor(chart, anchor);
      placement.current.target = followingNow(chart, targetView);
    } else if (!targetView || !placeView(chart, targetView, bars.length)) {
      if (anchor) keepAnchor(chart, anchor, joining);
      else if (viewport) chart.setViewport(viewport);
      else if (pendingPriceView.current) chart.resetTimeView();
      else chart.resetView();
    }
    if (!bars.length && targetView?.follow && chart.timeScale.width) {
      chart.setSpacing(chart.timeScale.width / (targetView.bars + targetView.offset));
    }
    if (bars.length && targetView && placement.current.zoomedWhileLoading) {
      placement.current.zoomedWhileLoading = undefined;
      queueMicrotask(() => {
        if (placement.current.series === series && placement.current.target === targetView) chart.emitView();
      });
    }
    // The manual price range of the view the panel opened with comes back once there are bars, moved or widened as
    // little as needed for the newest bar to fit; placed again on the arrivals of the opening, until the user moves the
    // chart or the scale.
    const saved = placement.current.scale;
    if (scale && saved?.series === series && bars.length) {
      view.current?.pane.setMode(appearance.scale);
      if (scale.mode === 'percent') {
        const range = priceWindow(bars, chart);
        if (range) scale.setBase(range.base);
      }
      // A switch of timeframe keeps the exact range, moved with the same amplitude only when no visible bar reaches it,
      // to bring back the one at the right.
      const last = bars.at(-1)!;
      if (saved.exact) scale.restorePriceRange(saved.low, saved.high, barOutside(bars, chart, saved.low, saved.high), false);
      else scale.restorePriceRange(saved.low, saved.high, { low: last.low, high: last.high });
      pendingPriceView.current = undefined;
      framed.current = undefined;
    }
    if (scale && pendingPriceView.current && bars.length) {
      if (scale.autoScale) {
        pendingPriceView.current = undefined;
        return;
      }
      const range = priceWindow(bars, chart);
      if (range) {
        const placed = placeFraming(scale, pendingPriceView.current, range);
        framed.current = placed && { ...placed, series };
        pendingPriceView.current = undefined;
      }
    }
  }, [chart, bars, daily, timeframe, advanced?.keepOffset, placement, targetView, liveSession]);

  useEffect(() => {
    if (!chart) return;
    const light = advanced?.theme === 'Light';
    const colors = light ? LIGHT_THEME_COLORS : THEME;
    chart.setTheme({ ...colors, background: light ? colors.background : appearance.background });
    chart.setGrid((advanced?.gridMode ?? (appearance.grid ? 'grid' : 'none')) as GridMode, {
      color: typeof advanced?.gridColor === 'string' ? advanced.gridColor : colors.grid,
      horizontalStyle: advanced?.horizontalStyle as LineStyle | undefined,
      verticalStyle: advanced?.verticalStyle as LineStyle | undefined,
      calendar: advanced?.gridMode === 'calendar' || advanced?.gridMode === 'periods' ? {
        verticalColor: translucency(String(advanced.calendarVerticalColor ?? '#676767'), Number(advanced.calendarVerticalOpacity ?? 50)),
        horizontalColor: translucency(String(advanced.calendarHorizontalColor ?? '#676767'), Number(advanced.calendarHorizontalOpacity ?? 40)),
        quarterColor: translucency(String(advanced.calendarQuarterColor ?? '#676767'), Number(advanced.calendarQuarterOpacity ?? 65)),
        style: (advanced.calendarStyle ?? 'default') as LineStyle | 'default',
      } : undefined,
    });
    chart.setCrosshairStyle({
      mode: (advanced?.crosshairMode ?? (appearance.crosshair ? 'normal' : 'hidden')) as CrosshairStyle['mode'],
      color: advanced?.crosshairColor as string | undefined, style: advanced?.crosshairStyle as LineStyle | undefined,
    });
    chart.setMeasurementStyle({
      background: String(advanced?.measurementBackground ?? '#333333'), text: String(advanced?.measurementText ?? '#eaeaea'),
    });
    chart.setScaleStyle({
      fontSize: Number(advanced?.scaleFont ?? 11) * scaleZoom, textColor: advanced?.scaleColor as string | undefined,
      indicatorLabels: advanced?.indicatorLabels as IndicatorLabelMode | undefined, allowOverlap: advanced?.allowOverlap === true,
    });
    chart.setWatermark(advanced?.watermark ? {
      lines: watermarkLines(advanced, symbol ?? '', timeframe, company),
      color: String(advanced.watermarkColor ?? '#858585'), alignment: (advanced.watermarkAlign ?? 'center') as 'left' | 'center' | 'right',
      x: Number(advanced.watermarkX ?? 50), y: Number(advanced.watermarkY ?? 38),
    } : null);
    const pane = view.current?.pane;
    pane?.setMode(appearance.scale);
    pane?.setMargins(Number(advanced?.topMargin ?? 14) / 100, Number(advanced?.bottomMargin ?? 10) / 100);
  }, [chart, appearance.background, appearance.crosshair, appearance.grid, appearance.scale, advanced, symbol, timeframe, scaleZoom, company]);

  useEffect(() => {
    if (!chart) return;
    chart.setSessionBreaks(isIntraday(timeframe) && advanced?.sessionBreaks === true);
    chart.setBands(isIntraday(timeframe) && extended && advanced?.shadeExtended !== false ? extendedSessionBands(
      bars, String(advanced?.preMarket ?? '#495e85') + '45', String(advanced?.postMarket ?? '#896144') + '45',
    ) : []);
  }, [chart, bars, timeframe, extended, advanced?.sessionBreaks, advanced?.shadeExtended, advanced?.preMarket, advanced?.postMarket]);

  useEffect(() => {
    if (!chart) return;
    const zone = chartTimezone(advanced?.timezone);
    const cache = new Map<number, number>();
    // A crypto chart's times are UTC wall times, shown in the chart's zone like the others.
    const displayTime = zone === DEFAULT_CHART_TIMEZONE && !cryptoPair ? undefined : (time: number) => {
      const known = cache.get(time);
      if (known !== undefined) return known;
      const translated = displayChartTime(time, zone, cryptoPair);
      if (cache.size >= 4096) cache.clear();
      cache.set(time, translated);
      return translated;
    };
    chart.setTimeLanguage({ displayTime, clock24: chartClock24(advanced?.hourFormat) });
  }, [chart, advanced?.timezone, advanced?.hourFormat, cryptoPair]);

  // The timeline and its series need to reach the canvas together on a history update.
  useLayoutEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const priceOptions = { upColor, downColor, color: String(advanced?.priceStrokeColor ?? appearance.up),
      ...(!barType && !isCandleChart(type) && type !== 'columns' ? { lineWidth: Number(advanced?.priceStrokeWidth ?? 2),
        lineStyle: (advanced?.priceStrokeStyle ?? 'solid') as LineStyle } : {}),
      ...(type === 'line' || type === 'area' ? { smoothing: advanced?.priceSmoothing === true,
        glowOpacity: advanced?.priceGlow === true ? Number(advanced?.priceGlowOpacity ?? 25) / 100 : 0 } : {}),
      ...(type === 'lineMarkers' || type === 'step' ? { gradientColor: advanced?.priceColorType === 'Gradient'
        ? String(advanced?.priceGradientColor ?? '#00bce5') : null } : {}),
      ...(type === 'area' ? { topColor: translucency(String(advanced?.areaFillTop ?? upColor), Number(advanced?.areaOpacity ?? 28)),
        bottomColor: translucency(String(advanced?.areaFillBottom ?? upColor), 2) } : {}),
      ...(type === 'baseline' ? { baseValue: 'firstVisible' as const,
        upColor: String(advanced?.baselineTopLine ?? upColor), downColor: String(advanced?.baselineBottomLine ?? downColor),
        topColor: translucency(String(advanced?.baselineTopFill ?? upColor), 15),
        topFillEndColor: translucency(String(advanced?.baselineTopFillEnd ?? upColor), 2),
        bottomFillStartColor: translucency(String(advanced?.baselineBottomFillStart ?? downColor), 2),
        bottomColor: translucency(String(advanced?.baselineBottomFill ?? downColor), 15) } : {}),
      ...(type === 'columns' ? { includeZero: false, opacity: 0.6,
        upColor: String(advanced?.columnUp ?? upColor), downColor: String(advanced?.columnDown ?? downColor) } : {}),
      ...(barType ? { barThickness: advanced?.barThickness === 'Thin' ? 'thin' as const
        : advanced?.barThickness === 'Ultra thin' ? 'ultraThin' as const : 'regular' as const } : {}),
      previousClose: advanced?.previousClose === true, bodyVisible: advanced?.body !== false,
      borderVisible: advanced?.border !== false, wickVisible: advanced?.wick !== false,
      borderUpColor: (advanced?.borderUp as string | undefined) ?? null,
      borderDownColor: (advanced?.borderDown as string | undefined) ?? null,
      wickUpColor: (advanced?.wickUp as string | undefined) ?? null,
      wickDownColor: (advanced?.wickDown as string | undefined) ?? null };
    const seriesType = engineSeriesType(type);
    if (current.price?.type !== seriesType) {
      if (current.price) current.pane.removeSeries(current.price);
      current.price = current.pane.addSeries(seriesType, priceOptions, 0);
    } else current.price.applyOptions(priceOptions);
    if (!current.hasStudyBarColors || current.price.data.length !== bars.length) current.price.setData(prices);
    chart.drawings.hlcMagnet = type === 'classicHlc' || type === 'hlc';
    const bar = bars.at(-1), previous = bars.at(-2);
    const direction = bar && bar.close >= (advanced?.previousClose ? previous?.close ?? bar.open : bar.open) ? upColor : downColor;
    const color = advanced?.customSymbolColor ? String(advanced.symbolColor ?? '#858585') : direction;
    const badges: Badge[] = [];
    const lines: PriceLine[] = [];
    if (bar && (advanced?.symbolValue || advanced?.symbolName)) badges.push({ price: bar.close, color,
      prefix: advanced.symbolName ? symbol : undefined, prefixOnly: !advanced.symbolValue });
    if (bar && advanced?.symbolLine) lines.push({ price: bar.close, color,
      style: (advanced.symbolStyle ?? 'dotted') as LineStyle, width: Number(advanced.symbolWidth ?? 1) });
    current.priceBadges = badges;
    showPriceBadges(current, bar);
    current.pane.setPriceLines(lines);
  }, [chart, bars, type, timeframe, symbol, extended, appearance.up, advanced, prices, barType, upColor, downColor]);
  // Contagem regressiva do fechamento da barra: a cada segundo muda só o próprio selo, sem renderizar o painel.
  useEffect(() => {
    if (!chart || !countdownOn) return;
    const stockSession = extended ? 'extended' : 'regular';
    const session = cryptoPair ? 'continuous' : stockSession;
    const show = (text: string | null) => {
      const current = view.current;
      if (!current || current.countdown === text) return;
      current.countdown = text;
      showPriceBadges(current, bars.at(-1));
    };
    const tick = () => show(chartCountdown(timeframe, bars, Date.now() / 1000, session));
    tick();
    const timer = setInterval(tick, 1000);
    return () => { clearInterval(timer); show(null); };
  }, [chart, countdownOn, timeframe, bars, extended, cryptoPair]);

  const rsMinutes = cryptoPair && isIntraday(timeframe) ? intradayMinutes(timeframe as IntradayTimeframe) : 0;
  const rsThrough = rsMinutes ? liveThrough : undefined;
  useLayoutEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    current.results.keepOnly(new Set(indicators.map(indicator => indicator.id)));
    const averages = indicators.flatMap(indicator => {
      const styling = studyLineOptions(indicator);
      const { kma } = indicator;
      if (kma) return current.results.get(indicator.id, [indicator, bars, dailyInput(indicator, daily), timeframe], () => kmaSeries(kma, bars, daily, timeframe)).map(({ key, line, data }) => ({
        id: `${indicator.id}:${key}`, data,
        options: { color: line.color, lineWidth: indicator.width, ...styling,
          lastValueBadge: kma.axisBadges ? 'hover' as const : false,
          hoverHighlight: line.type !== 'WMA', behindPrice: line.type !== 'WMA' && line.behindPrice },
      }));
      if (indicator.kind !== 'sma' && indicator.kind !== 'ema') return [];
      const source = String(indicator.study?.source ?? 'Close').toLowerCase();
      const data = current.results.get(indicator.id, [indicator, bars], () =>
        (indicator.kind === 'sma' ? sma : ema)(bars.map(bar => sourcePrice(bar, source)), indicator.period).map(value => ({ value })));
      return [{ id: indicator.id, data, options: { color: indicator.color, lineWidth: indicator.width,
        lastValueBadge: false, hoverHighlight: true, behindPrice: indicator.behindPrice, ...styling } }];
    });
    const active = new Set(averages.map(indicator => indicator.id));
    for (const [id, series] of current.averages) {
      if (active.has(id)) continue;
      current.pane.removeSeries(series);
      current.averages.delete(id);
    }
    for (const { id, data, options } of averages) {
      let series = current.averages.get(id);
      if (!series) {
        series = current.pane.addSeries('line', options);
        current.averages.set(id, series);
      } else series.applyOptions(options);
      series.setData(data);
    }
    // O painel do RS acompanha o indicador, não a cobertura do benchmark. A série do benchmark
    // deixa de cobrir a janela em coisas rotineiras — rolar para trás, a vela viva dele atrasada
    // em relação à do ativo — e destruir o painel nessas horas o fazia piscar e voltar no fim da
    // pilha, abaixo do preço. Sem cobertura a linha fica vazia e a nota "RS Line unavailable for
    // this range" avisa.
    const activeRs = new Set(indicators.filter(item => item.rs && isHistorySymbol(item.rs.benchmark)).map(item => item.id));
    for (const [id, existing] of current.relativeStrength) {
      if (activeRs.has(id)) continue;
      chart.removePane(existing.pane);
      current.relativeStrength.delete(id);
    }
    for (const indicator of indicators) {
      const { id, rs, color, width } = indicator;
      if (!rs || !activeRs.has(id)) continue;
      let study = current.relativeStrength.get(id);
      if (!study) {
        const pane = chart.addPane({ ratio: indicator.paneRatio ?? defaultPaneRatio(indicator.kind), minHeight: 0.1 });
        study = { pane, line: pane.addSeries('line', { hoverHighlight: true, lastValueBadge: true }),
          first: pane.addSeries('line', { lastValueBadge: true }), second: pane.addSeries('line', { lastValueBadge: true }) };
        current.relativeStrength.set(id, study);
      }
      const benchmark = isHistorySymbol(rs.benchmark) ? benchmarks?.[rs.benchmark] ?? emptyBars : emptyBars;
      // A crypto pair on an intraday timeframe is compared by instant with the benchmark's Regular base bars.
      const drawn = study;
      current.results.get(id, [indicator, bars, benchmark, drawn, timeframe, rsMinutes, rsThrough], () => updateRsSeries(drawn, rs, bars, benchmark, color, width,
        rsMinutes ? { step: rsMinutes * 60, benchStep: intradayMinutes(intradayBase(timeframe as IntradayTimeframe)) * 60, through: rsThrough } : undefined));
      // The RS panel can be much shorter than the chart, especially with other studies open.
      study.pane.setMargins(0.12, 0.12, rs.offset ?? DEFAULT_RS_OFFSET);
      for (const series of [study.line, study.first, study.second]) series.applyOptions(studyLineOptions(indicator));
    }
    const volume = indicators.find(indicator => indicator.kind === 'volume');
    if (!volume && current.volumePane) {
      chart.removePane(current.volumePane);
      current.volumePane = undefined;
    }
    if (volume) {
      current.volumePane ??= chart.addPane({ ratio: volume.paneRatio ?? defaultPaneRatio(volume.kind), minHeight: 0.1, format: 'volume' });
      const columns = current.volumePane.series[0] ?? current.volumePane.addSeries('columns', { maxColumnWidth: 5 });
      const inputs = volume.study;
      const up = inputs?.customColors ? String(inputs.up ?? '#22c55e') : appearance.up;
      const down = inputs?.customColors ? String(inputs.down ?? '#ef4444') : appearance.down;
      columns.applyOptions({ color: volume.color, ...studyLineOptions(volume) });
      const data = current.results.get(volume.id, [volume, bars, up, down], () => ({
        columns: bars.map((bar, i) => ({
          value: bar.volume,
          color: volume.colorByBar ? (bar.close >= (inputs?.previousClose !== false ? bars[i - 1]?.close ?? bar.open : bar.open) ? up : down) : volume.color,
        })),
        average: inputs?.averageOn === false ? [] : sma(bars.map(bar => bar.volume), Number(inputs?.average ?? 20)).map(value => ({ value })),
      }));
      columns.setData(data.columns);
      const existing = current.volumePane.series[1];
      if (inputs?.averageOn !== false) {
        const color = String(inputs?.averageColor ?? '#2563eb');
        const average = existing ?? current.volumePane.addSeries('line', { color });
        average.applyOptions({ color, lineWidth: volume.width, ...studyLineOptions(volume) });
        average.setData(data.average);
      } else if (existing) current.volumePane.removeSeries(existing);
    }
    // a ordem vem junto do ciclo de vida: painel criado ou removido aqui já entra no lugar certo
    orderStudyPanes(chart, current, indicators);
  }, [chart, bars, daily, timeframe, extended, indicators, appearance.up, appearance.down, benchmarks, rsMinutes, rsThrough]);
  useLayoutEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const active = new Map<string, boolean>();
    for (const item of indicators) {
      const def = technicalDefinition(item.kind);
      if (def) active.set(item.id, def.placement === 'price');
      const pine = item.builder && builderResults.get(item.id);
      if (pine?.output) active.set(item.id, !!pine.overlay);
    }
    for (const [id, study] of current.technical) {
      // Reusing a chart template or editing overlay= can change the target pane.
      if (active.get(id) === (study.pane === current.pane)) continue;
      if (study.pane === current.pane) {
        for (const series of study.lines.values()) current.pane.removeSeries(series);
      } else chart.removePane(study.pane);
      current.technical.delete(id);
    }
    const overlays: StudyOutput[] = [];
    const coloring: PriceColorLayer[] = [];
    const visibleProfiles: typeof indicators = [];
    const profileReadouts = new Map<string, StudyReadout | undefined>();
    const priceFills: ReturnType<typeof resolveStudyFills> = [];
    for (const indicator of indicators) {
      const overlay = active.get(indicator.id);
      if (overlay === undefined) continue;
      let study = current.technical.get(indicator.id);
      if (!study) {
        const pane = overlay ? current.pane : chart.addPane({
          ratio: indicator.paneRatio ?? defaultPaneRatio(indicator.kind), minHeight: 0.1, format: ['evol', 'obv', 'chaikin'].includes(indicator.kind) ? 'volume' : 'price',
        });
        study = { pane, lines: new Map() };
        current.technical.set(indicator.id, study);
      }
      if (indicator.kind === 'visibleProfile') {
        visibleProfiles.push(indicator);
        study.readout = index => profileReadouts.get(indicator.id)?.(index) ?? [];
        continue;
      }
      const benchmark = indicator.study?.benchmark;
      const compared = typeof benchmark === 'string' ? benchmarks?.[benchmark as HistorySymbol] : undefined;
      const output = builderResults.get(indicator.id)?.output ?? current.results.get(indicator.id,
        [indicator, bars, timeframe, dailyInput(indicator, daily), compared, indicator.kind === 'openingRange' && openingMinutes],
        () => calculateTechnical(indicator, bars, timeframe, daily, undefined, compared, openingMinutes));
      study.readout = output.readout;
      if (output.barColors) coloring.push({ colors: output.barColors, previewOriginal: !!indicator.builder });
      updateStudyLines(study.pane, study.lines, output.lines.map(line => ({
        ...line,
        data: indicator.builder?.overrideColor ? line.data.map(({ value }) => ({ value })) : line.data,
        options: { ...line.options, ...studyLineOptions(indicator, line.options.lineStyle),
          ...(indicator.builder?.overrideColor && { color: indicator.color,
            ...(line.type === 'area' && { topColor: indicator.color.slice(0, 7) + '55', bottomColor: indicator.color.slice(0, 7) + '00' }) }),
          ...(indicator.builder?.overrideWidth && { lineWidth: indicator.width }),
          ...(overlay && (indicator.builder || seriesOverlayHasLayer(indicator.kind)) && { behindPrice: indicator.behindPrice }) },
      })));
      const fills = resolveStudyFills(study.lines, output.fills);
      if (study.pane === current.pane) {
        overlays.push(output);
        priceFills.push(...fills);
      } else {
        study.pane.setFills(fills);
        study.pane.setPriceLines(output.references);
        study.pane.setTables(output.tables);
        study.pane.setTexts(output.texts);
        if (indicator.kind === 'evol') study.pane.setMode(indicator.study?.smartLog ? 'log' : 'linear');
        study.pane.setBands(output.bands);
      }
    }
    current.pane.setFills(priceFills);
    current.pane.setBands(overlays.flatMap(output => output.bands));
    current.pane.setTables(overlays.flatMap(output => output.tables));
    current.pane.setTexts(overlays.flatMap(output => output.texts));
    const priceBoxes = overlays.flatMap(output => output.boxes);
    const segments = overlays.flatMap(output => output.segments);
    const refreshProfiles = (range: { from: number; to: number }) => {
      const rendered = visibleProfiles.map(indicator => {
        const output = calculateTechnical(indicator, bars, timeframe, daily, range);
        profileReadouts.set(indicator.id, output.readout);
        return output;
      });
      current.pane.setPriceBoxes([...priceBoxes, ...rendered.flatMap(output => output.boxes)]);
      current.pane.setSegments([...segments, ...rendered.flatMap(output => output.segments)]);
    };
    refreshProfiles(chart.visibleRange());
    current.price?.setMarkers([...eventMarkers(bars, timeframe, events, shownEventKinds(advanced)),
      ...overlays.flatMap(output => output.markers)]);
    // A type switch replaces the price series even when the OHLC array and the study results are unchanged.
    if (current.price && (coloring.length || current.hasStudyBarColors)) {
      current.price.setData(coloring.length ? paintPriceBars(prices, coloring) : prices);
      current.hasStudyBarColors = coloring.length > 0;
    }
    orderStudyPanes(chart, current, indicators);
    if (visibleProfiles.length) return chart.on('range', refreshProfiles);
  }, [chart, type, bars, daily, indicators, timeframe, extended, prices, events, advanced, benchmarks, openingMinutes, builderResults]);

  useLayoutEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const seriesByStudy = new Map<string, StudySeries>();
    for (const indicator of indicators) {
      const { id, kind } = indicator;
      const rs = current.relativeStrength.get(id);
      const technical = current.technical.get(id);
      if (rs) seriesByStudy.set(id, { series: [rs.line, rs.first, rs.second], pane: rs.pane });
      else if (technical) seriesByStudy.set(id, { series: [...technical.lines.values()], readout: technical.readout,
        pane: technical.pane, inputs: builderResults.get(id)?.inputs });
      else if (kind === 'volume' && current.volumePane) seriesByStudy.set(id, { series: [...current.volumePane.series], pane: current.volumePane });
      else if (kind === 'kma') seriesByStudy.set(id, { series: [...current.averages].filter(([key]) => key.startsWith(id + ':')).map(([, series]) => series) });
      else {
        const series = current.averages.get(id);
        if (series) seriesByStudy.set(id, { series: [series] });
      }
    }
    orderStudyPanes(chart, current, indicators);
    setStudySeries(seriesByStudy);
  }, [chart, bars, daily, indicators, timeframe, extended, type, appearance.up, appearance.down, builderResults]);
  return studySeries;
}

const fixedText = new Map<number, (value: number) => string>();
/** One formatter per precision, so unchanged options stay equal between updates. */
function fixedFormat(precision: number) {
  let format = fixedText.get(precision);
  if (!format) fixedText.set(precision, format = value => value.toFixed(precision));
  return format;
}

function studyLineOptions(indicator: ChartSettings['indicators'][number], defaultStyle: LineStyle = 'solid') {
  const { lineStyle, precision } = indicator.outputs ?? {};
  return {
    lineStyle: lineStyle && lineStyle !== 'default' ? lineStyle : defaultStyle,
    ...(indicator.outputs?.axisBadges !== undefined && { lastValueBadge: indicator.outputs.axisBadges }),
    badgeText: precision !== undefined && precision >= 0 ? fixedFormat(precision) : undefined,
  };
}

function ChartDataLine({ chart, bars, staticEnd, symbol, fundamentals, dataValues, timeframe, appearance, indicators, seriesByStudy, selectedId, open, pilotControls, utc = false }: {
  chart: Chart | null; bars: Bar[]; timeframe: Timeframe; appearance: Appearance; utc?: boolean;
  symbol: string | null; fundamentals?: Fundamentals; dataValues?: ReturnType<typeof dataBarValues>;
  indicators: ChartSettings['indicators']; seriesByStudy: Map<string, StudySeries>;
  selectedId?: string; staticEnd?: number; open: (anchor: HTMLButtonElement, id: string) => void;
  pilotControls: ReactNode;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const [, refreshProfiles] = useState(0);
  const hasVisibleProfile = indicators.some(item => item.kind === 'visibleProfile' && indicatorVisible(item, timeframe));
  useEffect(() => {
    if (hasVisibleProfile) return chart?.on('range', () => refreshProfiles(version => version + 1));
  }, [chart, hasVisibleProfile]);
  useEffect(() => {
    setIndex(null);
    return chart?.on('crosshair', event => setIndex(event.index));
  }, [chart, bars]);
  const current = index !== null && bars[index] ? index : staticEnd ?? bars.length - 1;
  const activeBar = bars[current], previous = bars[current - 1];
  const dataBar = appearance.dataBar;
  const needsMetrics = dataBar?.show && dataBar.selected.some(id => id !== 'LAB_0' && metricIdFromFormula(id));
  const snapshot = useMetricSnapshots(symbol && needsMetrics ? [symbol] : [], true, false, 'chart')[symbol ?? ''];
  const options = appearance.advanced;
  const fields = [['open', 'Open'], ['high', 'High'], ['low', 'Low'], ['close', 'Close']] as const;
  const shownTime = activeBar && isIntraday(timeframe) && options?.dataDate
    ? displayChartTime(activeBar.time, chartTimezone(options.timezone), utc) : activeBar?.time;
  const change = activeBar && previous ? activeBar.close - previous.close : undefined;
  const studies = indicators.map(indicator => {
    const { outputs } = indicator;
    const shown = indicatorVisible(indicator, timeframe);
    const label = indicatorLabel(indicator);
    const showValues = indicatorShowsLegendValues(indicator);
    const source = shown && (showValues || outputs?.dataBox) ? seriesByStudy.get(indicator.id) : undefined;
    const format = (value: number) => outputs?.precision !== undefined && outputs.precision >= 0 ? value.toFixed(outputs.precision) :
      ['volume', 'evol', 'obv', 'chaikin'].includes(indicator.kind) ? volumeFormat.format(value) :
        indicator.kind === 'baseCount' ? String(value) : value.toFixed(2);
    const readout = source?.readout ? source.readout(current).filter(({ value }) => Number.isFinite(value))
      .map(({ label, value, suffix }) => `${label ? label + ' ' : ''}${format(value)}${suffix ?? ''}`).join(' / ') :
      source?.series.filter(item => item.options.visible).map(item => item.valueAt(current)).filter(Number.isFinite).map(format).join(' / ');
    const inputs = outputs?.hideInputs !== false ? '' : indicator.builder ? seriesByStudy.get(indicator.id)?.inputs?.join(', ') : Object.entries(indicator.study ?? {})
      .filter(([, value]) => typeof value === 'number' || typeof value === 'string' && !value.startsWith('#'))
      .map(([, value]) => value).join(', ');
    return { indicator, label, readout, inputs, shown, showValues };
  });
  const studyData = studies.filter(item => item.indicator.outputs?.dataBox && item.readout);
  const showDataBox = options?.dataBox === true && index !== null && bars[index];
  const dataBox = showDataBox && resolveDataBox(appearance.dataBox).filter(item => item.show);
  const values = {
    Open: activeBar?.open.toFixed(2), High: activeBar?.high.toFixed(2), Low: activeBar?.low.toFixed(2),
    Close: activeBar?.close.toFixed(2), Volume: activeBar && volumeFormat.format(activeBar.volume),
    Change: change?.toFixed(2), 'Change %': change !== undefined && previous.close !== 0 ? (change / previous.close * 100).toFixed(2) + '%' : undefined,
    'Close Range': activeBar && activeBar.high > activeBar.low ?
      Math.round((activeBar.close - activeBar.low) / (activeBar.high - activeBar.low) * 100) + '%' : undefined,
  };
  const points = dataBar?.show ? dataBar.selected.map(id => ({
    id, value: isDailyPoint(id) ? dataValues?.[id] : panelFieldValue(id, symbol, snapshot?.values, fundamentals),
  })) : [];
  return <>
    {dataBar && points.some(({ value }) => value !== undefined && (typeof value !== 'number' || Number.isFinite(value))) &&
    <div className="chart-data-bar" role="group" aria-label="Chart data bar">
      {points.map(({ id, value }) => {
        const style = dataBar.styles?.[id];
        const rule = typeof value === 'number' ? matchingRule(value, style?.rules) : undefined;
        let text = formatPanelValue(value);
        if (isDailyPoint(id) && typeof value === 'number' && Number.isFinite(value)) {
          text = id === 'volume' || id === 'dollarVolume' ? volumeFormat.format(value) :
            value.toFixed(2) + (id === 'changePct' ? '%' : '');
        }
        return <span key={id} style={{ color: rule?.text ?? style?.text, backgroundColor: rule?.background ?? style?.background }}>
          {style?.label || dataPointLabel(id)} <strong>{text}</strong>
        </span>;
      })}
    </div>}
    <div className="chart-data-line">
      {pilotControls}
      {shownTime !== undefined && options?.dataDate && <span>{formatCrosshairTime(shownTime, isIntraday(timeframe), chartClock24(options.hourFormat))}</span>}
      {activeBar && fields.map(([field, name]) => (options?.['data' + name] ?? appearance.showOhlc) &&
        <span key={field}>{name[0]} {activeBar[field].toFixed(2)}</span>)}
      {activeBar && (options?.dataVolume ?? appearance.showVolume) && <span>Vol {volumeFormat.format(activeBar.volume)}</span>}
      {activeBar && options?.dataDollarVolume && <span>$Vol {volumeFormat.format(activeBar.close * activeBar.volume)}</span>}
      {change !== undefined && options?.dataChange && <span>Chg {change.toFixed(2)}</span>}
      {change !== undefined && previous.close !== 0 && options?.dataChangePct && <span>Chg {(100 * change / previous.close).toFixed(2)}%</span>}
    </div>
    {appearance.showLegend && <div className="chart-panel-legend" aria-label="Indicators"
      data-layout={options?.legendLayout === 'Stacked' ? 'stacked' : undefined}>
      {studies.map(({ indicator, label, readout, inputs, shown, showValues }) =>
        <button key={indicator.id} type="button" style={{ color: indicator.builder
          ? seriesByStudy.get(indicator.id)?.series[0]?.options.color ?? indicator.color : indicator.color }} aria-haspopup="dialog" aria-label={label}
          aria-expanded={selectedId === indicator.id} data-off-timeframe={!shown || undefined}
          title={shown ? `Edit ${label}` : `${label} is hidden on this timeframe`}
          onClick={event => open(event.currentTarget, indicator.id)}
          onContextMenu={event => {
            event.preventDefault();
            event.stopPropagation();
            open(event.currentTarget, indicator.id);
          }}>{label}
          {inputs && <span> ({inputs})</span>}
          {showValues && readout && <span> {readout}</span>}
        </button>)}
    </div>}
    {dataBox && (dataBox.length > 0 || studyData.length > 0) && <dl className="chart-data-box" aria-label="Candle data">
      {dataBox.map(({ field }) => <div key={field}><dt>{field}</dt><dd>{values[field] ?? '-'}</dd></div>)}
      {studyData.map(({ indicator, label, readout }) => <div key={indicator.id}><dt>{label}</dt><dd>{readout}</dd></div>)}
    </dl>}
  </>;
}

/**
 * The plot and the controls placed over it. The layout and the hovered pane live here, so a layout change or a pointer
 * move renders this part alone; `overlays` and `dataLine` keep their identity meanwhile and are not rendered again.
 */
function ChartLayoutView({ chart, onChart, label, navigationVisibility, staticMode, indicators, studySeries, moveStudy, overlays, dataLine }: Readonly<{
  chart: Chart | null; onChart: (chart: Chart | null) => void; label: string;
  navigationVisibility: 'On hover' | 'Always' | 'Never'; staticMode?: boolean;
  indicators: ChartSettings['indicators']; studySeries: Map<string, StudySeries>;
  moveStudy: (id: string, direction: -1 | 1) => void;
  overlays: ReactNode;
  /** Over the price pane; null: no overlay. */
  dataLine: ReactNode;
}>) {
  const [layout, setLayout] = useState<LayoutEvent>();
  // A child's layout effect: it listens in the commit that brings the chart, before the first frame emits the layout.
  useLayoutEffect(() => chart?.on('layout', setLayout), [chart]);
  // A resize only moves the group: the buttons keep their identity and are not rendered again.
  const navigationButtons = useMemo(() => chart && TIME_NAVIGATION_BUTTONS.map(([action, icon, label]) =>
    <button key={action} type="button" aria-label={label} title={label} onClick={() => navigateTime(chart, action)}>
      {icon}
    </button>), [chart]);
  const priceIndex = chart?.panes.findIndex(pane => pane === chart.drawings.pane) ?? -1;
  const pricePane = layout?.panes[priceIndex];
  const priceTop = chart?.height && pricePane ? `${100 * pricePane.top / chart.height}%` : undefined;
  return <>
    <ChartView className="chart-panel-canvas" options={CHART_OPTIONS} onChart={onChart}
      aria-label={label}>
      {chart && layout && chart.width > 0 && chart.height > 0 && pricePane && pricePane.height > 0 &&
        !staticMode && navigationVisibility !== 'Never' &&
        <fieldset className="chart-navigation" aria-label="Chart navigation" data-visibility={navigationVisibility}
          style={{ left: `${100 * (layout.plotLeft + layout.plotWidth / 2) / chart.width}%`,
            top: `${100 * (pricePane.top + pricePane.height) / chart.height}%` }}>
          {navigationButtons}
        </fieldset>}
      {chart && layout && indicators.map(indicator => {
        const pane = studySeries.get(indicator.id)?.pane;
        const index = pane ? chart.panes.indexOf(pane) : -1;
        const bounds = layout.panes[index];
        if (index === priceIndex || !bounds?.height || !layout.plotWidth || !chart.width || !chart.height) return null;
        const label = indicatorLabel(indicator);
        return <fieldset key={indicator.id} className="chart-indicator-move" aria-label={`${label} position`}
          style={{ left: `${100 * (layout.plotLeft + layout.plotWidth) / chart.width}%`, top: `${100 * bounds.top / chart.height}%` }}>
          <button type="button" aria-label={`Move ${label} up`} title="Move up" disabled={index === 0}
            onClick={() => moveStudy(indicator.id, -1)}><WatchArrow direction="up" /></button>
          <button type="button" aria-label={`Move ${label} down`} title="Move down" disabled={index === chart.panes.length - 1}
            onClick={() => moveStudy(indicator.id, 1)}><WatchArrow direction="down" /></button>
        </fieldset>;
      })}
    </ChartView>
    {overlays}
    {dataLine && <div className="chart-price-overlay" style={{ top: priceTop }}>{dataLine}</div>}
  </>;
}

/** Bars the plot holds at its current width and spacing; a followed saved view leaves out the blank slots. */
function plotCapacity(chart: Chart | null, followingSaved: boolean) {
  if (!chart?.timeScale.width) return 0;
  const blankSlots = followingSaved && chart.timeScale.count ? Math.max(0, chart.timeScale.rightOffset) : 0;
  // (There, less a rounding error: a placed view of N bars must not count as N + 1.)
  return Math.ceil(chart.timeScale.width / chart.timeScale.spacing - blankSlots - (followingSaved ? 1e-6 : 0));
}

export default function ChartPanel({ symbol, fundamentals, header, settings, library, update, updateLibrary, openPublicLibrary,
  panelId, syncGroup, syncSettings, setSync, applyToDashboard, views, saveView, size = 'normal', selectSymbol, searchSymbols, company, events, dashboardId, drawingSources = [], openDrawingSource, wingSettings }: {
  symbol: string | null; header: (controls: ChartHeaderControls) => ReactNode;
  /** The panel's saved views by interval, and where a finished zoom or scroll is saved. */
  views?: ChartViews; saveView?: (view: SavedChartView) => void;
  settings: ChartSettings; library: ChartLibrary; update: (patch: (current: ChartSettings) => ChartSettings, symbol?: string) => Promise<boolean>; updateLibrary: Update<ChartLibrary>;
  applyToDashboard?: (section?: ApplySection) => void;
  panelId: string; syncGroup: ChartSyncGroup; syncSettings?: ChartSyncSettings;
  setSync?: (key: ChartSyncKey, enabled: boolean) => void;
  size?: PanelSize;
  selectSymbol?: (symbol: string) => void;
  searchSymbols?: ChartSearchSymbol[];
  company?: ChartCompany;
  fundamentals?: Fundamentals;
  events?: ChartEvent[];
  dashboardId?: string;
  drawingSources?: readonly DrawingSource[];
  openDrawingSource?: (source: DrawingSource, key: string) => void;
  /** A aba Wings das settings: quem monta é a página, que é dona dos painéis. */
  wingSettings?: ReactNode;
  openPublicLibrary?: () => void;
}) {
  const scaleZoom = size === 'small' ? 0.85 : size === 'large' ? 1.15 : 1;
  const [chart, setChart] = useState<Chart | null>(null);
  const [menu, setMenu] = useState<OpenMenu>();
  const shownMenu = useRef(menu);
  shownMenu.current = menu;
  const [context, setContext] = useState<ChartContext>();
  const [rangeSelection, setRangeSelection] = useState<{ id: string; first?: number }>();
  const toolbar = useRef<HTMLDivElement>(null);
  const capacity = useShortcutCapacity(toolbar);
  const [searchQuery, setSearchQuery] = useState('');
  const pilotSymbol = historySymbolFor(symbol);
  // Every symbol has the daily timeframes, grouped from its daily bars, and the intraday ones, grouped by session from
  // its 1m, 5m or 30m bars.
  const range = settings.staticMode ? settings.staticRange : undefined;
  const symbolTimeframes = historyTimeframesFor(pilotSymbol,
    settings.staticMode || STATIC_INTRADAY_TIMEFRAMES.some(id => id === settings.timeframe));
  const pilotTimeframe = symbolTimeframes.find(item => item === settings.timeframe);
  // The stored series the chart reads: 1D for every daily timeframe, an intraday base for the others.
  const pilotInterval = pilotTimeframe && historyIntervalOf(pilotTimeframe);
  const grouped = !!weekdaysPerBar(pilotTimeframe);
  const intradayChart = !!pilotTimeframe && isIntraday(pilotTimeframe);
  // Regular session by default, anchored at 9:30; extended from 4:00, with the pre- and post-market. A crypto pair has
  // one continuous session a day, from midnight UTC, weekends included.
  const cryptoPair = isCryptoSymbol(pilotSymbol);
  const extended = !cryptoPair && settings.appearance.advanced?.session === 'Extended';
  const mode: SessionMode = cryptoPair ? 'continuous' : extended ? 'extended' : 'regular';
  // The view: on a new symbol or interval the panel takes its saved view of that interval (a new symbol on the same
  // interval keeps the view on screen), or a template's, or the default. The user's zoom or scroll then replaces it.
  const seriesId = `${symbol ?? ''}|${settings.timeframe}`;
  const placement = useRef<Placement>({ series: '', target: null });
  const lastView = useRef<SavedChartView | null>(null);
  const templateView = useRef<{ timeframe: Timeframe; view: SavedChartView } | null>(null);
  const viewing = useRef({ symbol: symbol ?? '', timeframe: settings.timeframe, atHead: true, saveView, pending: 0 });
  const pendingViewSave = useRef<() => void>(undefined);
  const [userView, setUserView] = useState<{ series: string; view: SavedChartView }>();
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const stored = views?.[settings.timeframe];
  const storedSignature = stored && JSON.stringify(stored);
  const lastStored = useRef({ timeframe: settings.timeframe, signature: storedSignature });
  const localWrites = useRef<ChartViews>({});
  // The saved view of the timeframe on screen changed elsewhere (another panel, a sync): it replaces the one placed.
  // A switch to another timeframe is not such a change.
  const sharedViewChanged = stored && lastStored.current.timeframe === settings.timeframe && storedSignature !== lastStored.current.signature &&
    !viewing.current.pending && !pendingViewSave.current && storedSignature !== JSON.stringify(localWrites.current[settings.timeframe]);
  lastStored.current = { timeframe: settings.timeframe, signature: storedSignature };
  // A view saved on an earlier page (opening the chart, F5) opens at the present with the configured margin and its zoom;
  // the views written on this page keep the space chosen on it.
  const margin = Number(settings.appearance.advanced?.rightMargin ?? DEFAULT_RIGHT_MARGIN);
  const fromThisPage = !!stored && storedSignature === JSON.stringify(localWrites.current[settings.timeframe]);
  if (placement.current.series !== seriesId) {
    const opening = placement.current.series === '';
    const sameInterval = placement.current.series.split('|')[1] === settings.timeframe;
    // Capture the actual viewport before replacing its data, including any fractional pan still on screen.
    const previousView = chart && captureView(chart, viewing.current.symbol, viewing.current.timeframe, viewing.current.atHead);
    if (viewing.current.pending) {
      clearTimeout(viewing.current.pending);
      viewing.current.pending = 0;
      if (previousView) {
        pendingViewSave.current = undefined;
        localWrites.current[previousView.interval] = previousView;
        const save = viewing.current.saveView;
        queueMicrotask(() => save?.(previousView));
      }
    }
    if (pendingViewSave.current) queueMicrotask(pendingViewSave.current);
    const fromTemplate = templateView.current?.timeframe === settings.timeframe ? templateView.current.view : undefined;
    templateView.current = null;
    const current = placement.current.target;
    const reopened = stored && !fromThisPage ? openingView(stored, margin) : stored;
    let target: PlacedView | null = null;
    let switchTo: SwitchRequest | undefined;
    // An explicit static range owns the destination, even when switching from a historical window.
    if (range) target = null;
    else if (opening || fromTemplate || sharedViewChanged) target = fromTemplate ?? (sharedViewChanged ? stored : null) ?? reopened ?? null;
    else if (pilotTimeframe) {
      // A switch in the same tab (the 300-bar rule): the zoom, where the chart was and the space after the newest bar,
      // all from the screen, also on an interval with a saved view.
      const pending = placement.current.switchTo;
      const ts = chart?.timeScale;
      if (pending) switchTo = pending;
      else if (chart && ts?.width && ts.count) {
        const slots = ts.width / ts.spacing;
        // Out of an older stretch, the date of the rightmost bar on screen; with the newest bar on screen, the space
        // after it, in bars, at the same spacing: a series with fewer bars leaves the rest of the plot empty on the left.
        // The end of that bar on the calendar and the clock of the ticker on screen (a crypto pair: calendar days, UTC).
        switchTo = switchRequest(chart, viewing.current.timeframe, slots, viewing.current.atHead,
          isCryptoSymbol(historySymbolFor(viewing.current.symbol))) ?? undefined;
        const space = Math.max(0, ts.rightOffset);
        if (!switchTo) target = { symbol: symbol ?? '', interval: settings.timeframe, follow: true, bars: Math.max(1, slots - space), offset: space, from: 0, to: 0 };
      }
      // Nothing on screen yet: the view still being placed (one that follows the newest bar carries to another
      // interval), or the saved one at the present.
      else target = sameInterval || current?.follow ? current ?? lastView.current : stored ? openingView(stored, margin) : null;
    } else {
      // Without a history timeframe: the same dates on another ticker, the saved view of another timeframe.
      const kept = sameInterval ? previousView ?? current ?? lastView.current : null;
      const carried = sameInterval || !chart ? null : carryView(chart, symbol ?? '', settings.timeframe, viewing.current.atHead,
        current?.carried ? current as PlacedView & { carried: true } : null);
      target = kept ?? reopened ?? carried;
    }
    // The saved price scale comes back only when the panel opens. On a switch the scale on screen carries over: another
    // timeframe of the same symbol keeps its exact manual range (or the one still being placed); another ticker frames
    // it on the new prices (useChartSeries).
    const onScreen = previousView ? previousView.scale === 'manual' ? { low: previousView.priceLow!, high: previousView.priceHigh! } : undefined :
      placement.current.scale;
    const keepRange = !opening && !sameInterval && viewing.current.symbol === (symbol ?? '') && onScreen;
    const scale = opening && !fromTemplate && stored?.scale === 'manual' ? { series: seriesId, low: stored.priceLow!, high: stored.priceHigh! } :
      keepRange ? { series: seriesId, low: keepRange.low, high: keepRange.high, exact: true as const } : undefined;
    const saved = opening && !fromTemplate && !!reopened && target === reopened;
    placement.current = { series: seriesId, target: target && { ...target, symbol: symbol ?? '' }, scale, switchTo,
      ...(saved && { saved }) };
    if (fromTemplate) {
      const view = { ...fromTemplate, symbol: symbol ?? '' };
      localWrites.current[view.interval] = view;
      queueMicrotask(() => saveView?.(view));
    }
  } else if (sharedViewChanged) {
    placement.current.target = { ...stored, symbol: symbol ?? '' };
    placement.current.switchTo = undefined;
  }
  const activeView = placement.current.target ?? (userView?.series === seriesId ? userView.view : null);
  // Bars for the view: the visible ones and the indicators' warm-up, from the browser cache and then the service.
  const availableIndicators = useMemo(() => settings.indicators.filter(indicator => availableIndicator(indicator.kind)), [settings.indicators]);
  const activeIndicators = useMemo(() => availableIndicators.filter(indicator => indicatorVisible(indicator, settings.timeframe)),
  [availableIndicators, settings.timeframe]);
  // Avoid reading the script catalog on charts that only use native studies.
  const saved = useBuilderIndicators(menu?.kind === 'picker' || availableIndicators.some(item => item.builder) ||
    library.favorites.some(key => key.startsWith('indicator:builder:')));
  const scripts = useMemo(() => new Map(saved.map(item => [item.id, item])), [saved]);
  const studies = useMemo(() => activeIndicators.flatMap<BuilderPineStudy>(item => {
    const project = item.builder && scripts.get(item.builder.id);
    return project ? [{ id: item.id, source: project.source, inputs: item.builder?.inputs }] : [];
  }), [activeIndicators, scripts]);
  // Pine lookbacks can be dynamic. Keep a recent window ahead of the visible
  // range, so common rolling studies also have values at the left edge.
  const warmup = Math.max(indicatorWarmup(activeIndicators, settings.timeframe), studies.length ? HISTORY_RECENT_BARS : 0);
  // A saved view of the newest intraday bars, until a gesture replaces it.
  const followingSaved = intradayChart && !settings.staticMode && !!placement.current.saved && !!placement.current.target?.follow;
  // Bars the plot holds at its current width and spacing: what a new view of the newest bars shows. A saved view leaves
  // out the blank slots after the newest bar, which need no history.
  const plotBars = plotCapacity(chart, followingSaved);
  const switching = !!placement.current.switchTo;
  // Until the first bars place that view, the plot still has its default spacing: only the view says how many bars it
  // will show.
  const placingSaved = followingSaved && !chart?.timeScale.count;
  // The panel reads the plot's size while rendering: a layout renders it again only when what it read has changed.
  // Only intraday and grouped timeframes use that size; the others (1D) do not render again for it.
  const sized = intradayChart || grouped;
  const measured = useRef({ sized, followingSaved, plotBars, placingSaved });
  measured.current = { sized, followingSaved, plotBars, placingSaved };
  useLayoutEffect(() => chart?.on('layout', () => {
    const { sized, followingSaved, plotBars, placingSaved } = measured.current;
    if (!sized) return;
    if (plotCapacity(chart, followingSaved) !== plotBars || (followingSaved && !chart.timeScale.count) !== placingSaved) rerender();
  }), [chart]);
  const need = useMemo(() => {
    // A switch out of an older stretch first asks for the destination's 300 newest bars (the rule counts them), then
    // for the bars of the view it places among them.
    if (switching) return { end: null, bars: HISTORY_SWITCH_BARS };
    if (range && range.kind !== 'fill' && pilotTimeframe) {
      const end = range.kind === 'dates' ? Date.parse(range.end) / 1000 + 86399 : null;
      const days = range.kind === 'dates' ? (end! + 1 - Date.parse(range.start) / 1000) / 86400 :
        range.years * 366 + range.months * 31 + range.days;
      const perDay = intradayChart ? Math.ceil((cryptoPair ? 1440 : extended ? 960 : 390) /
        intradayMinutes(pilotTimeframe as IntradayTimeframe)) : 1 / (weekdaysPerBar(pilotTimeframe, mode) ?? 1);
      const bars = Math.ceil((cryptoPair ? days : Math.ceil(days / 7) * 5 + 2) * perDay) + warmup;
      return { end, bars: Math.max(1, Math.min(bars, 100000)) };
    }
    const view = viewNeed(activeView, warmup);
    if (view.end !== null) return view;
    // A grouped timeframe that follows the newest bar opens with at least the 300 newest bars, like the daily head.
    if (grouped) return { end: null, bars: Math.max(view.bars, HISTORY_RECENT_BARS + warmup) };
    // An intraday one asks only for what fills the plot and warms up the indicators: older bars come from SQLite when it
    // holds them (`recent` below) and otherwise from Alpaca as the user scrolls towards them.
    if (intradayChart) return { end: null, bars: Math.max(view.bars, (placingSaved ? 0 : plotBars) + warmup) };
    return view;
  }, [switching, range, pilotTimeframe, cryptoPair, extended, mode, activeView, warmup, grouped, intradayChart, plotBars, placingSaved]);
  // Validated first on the intraday timeframes: their scroll blocks follow the visible candles (scrollBlock).
  const history = useTimeframeRange(pilotSymbol, pilotTimeframe, need, userView?.series === seriesId && !placement.current.target, mode,
    intradayChart ? HISTORY_RECENT_BARS + warmup : 0, intradayChart ? plotBars : 0, placingSaved);
  // A series opens only once it fills the plot and warms up the indicators (or the history ends there), and at the
  // newest bars once the session in progress is in too: until then the panel keeps the loading notice instead of drawing
  // a partial chart that would change under the user's eyes. A view of a date follows its history alone.
  const switchTo = placement.current.switchTo;
  const atNewest = need.end === null;
  const measuring = !activeView && !plotBars;
  // An opening that ended without bars is over too: the panel then says there are none.
  const historyEmpty = !!pilotTimeframe && history.bars?.length === 0 && !history.loading && !history.error;
  // On a following interval switch the 300-bar reserve can extend off-screen after the first drawing.
  // Only release a complete, fresh viewport. Recursive studies can change when older input arrives.
  const groupedViewportReady = grouped && atNewest && !settings.staticMode && activeView?.follow &&
    history.atHead && !history.incomplete && !history.error && plotBars > 0 && !activeIndicators.length &&
    (history.bars?.length ?? 0) >= Math.max(plotBars, Math.ceil(activeView.bars)) + 1;
  const historyReady = switchTo ? !!history.bars && history.atHead && !history.loading && !history.error :
    groupedViewportReady || !intradayChart && !atNewest ||
    (!intradayChart || !measuring) && !history.loading && (!!history.bars?.length || historyEmpty);
  // The wait for the session is bounded (openingSession.ts); a failed history does not wait for it.
  const sessionPending = atNewest && !history.liveReady && !history.error;
  const sessionLate = useOpeningDeadline(seriesId, historyReady, sessionPending);
  const sessionSettled = !sessionPending || sessionLate;
  // The switch lands once the newest bars are in, the session in progress included (the newest bar is the 1st); the
  // panel then renders again to ask for the bars of the view.
  const switched = !!switchTo && historyReady && sessionSettled;
  if (switched) {
    placement.current.target = switchPlacement(history.bars!.map(bar => bar.time), switchTo, history.limited, margin, symbol ?? '', settings.timeframe, cryptoPair);
    placement.current.switchTo = undefined;
    rerender();
  }
  // Kept for the series on screen only: going back to an earlier one opens it again.
  const filled = useRef({ series: '', done: false });
  if (filled.current.series !== seriesId) filled.current = { series: seriesId, done: false };
  if (!switched && !placement.current.switchTo && historyReady && sessionSettled) filled.current.done = true;
  const opening = !!pilotTimeframe && !filled.current.done || !!placement.current.switchTo;
  // A symbol whose session failed is asked again when a chart opens another series of it.
  useEffect(() => {
    if (pilotSymbol) retryLiveSession(pilotSymbol);
  }, [seriesId, pilotSymbol]);
  // Daily studies on the intraday charts use the same symbol's daily series.
  const studyDaily = useChartHistory(intradayChart ? pilotSymbol : undefined, '1D');
  const activeSettings = { ...settings, indicators: activeIndicators };
  const historyBars = opening ? emptyBars : history.bars ?? emptyBars;
  const openingSessions = intradayChart && !cryptoPair ? activeIndicators.reduce((sessions, indicator) =>
    indicator.kind === 'openingRange' ? Math.max(sessions, Number(indicator.study?.history ?? DEFAULT_OPENING_RANGE_SESSIONS)) : sessions, 0) : 0;
  const openingNeed = useMemo(() => openingSessions ? { end: need.end, bars: openingSessions * 390 } : undefined,
    [openingSessions, need.end]);
  const openingRange = useTimeframeRange(openingNeed ? pilotSymbol : undefined, openingNeed ? '1m' : undefined, openingNeed);
  // What this ticker needs is what the next ticker of the watchlist will: at the newest bars, where a switch starts.
  const latest = (stored: HistoryNeed, timeframe: HistoryTimeframe, session?: SessionMode) =>
    stored.end === null ? sourceNeed(stored, timeframe, session ?? 'regular').need.bars : 1;
  useChartWants(pilotSymbol, !pilotInterval || !pilotTimeframe ? [] : [
    { interval: pilotInterval, bars: latest(need, pilotTimeframe, mode) },
    ...(intradayChart ? [{ interval: '1D' as const, bars: 1 }] : []),
    ...(openingNeed ? [{ interval: '1m' as const, bars: latest(openingNeed, '1m') }] : [])]);
  const dailyCoverage = intradayChart && coversStudyWindow(historyBars, studyDaily.bars, need, true);
  const previousDaily = useRef<Bar[]>(undefined);
  const dailyBars = useMemo(() => {
    // Grouped timeframes: the daily bars they were grouped from.
    if (grouped) return opening ? emptyBars : history.daily ?? emptyBars;
    if (pilotInterval === '1D') return historyBars;
    if (!dailyCoverage || !studyDaily.bars) return emptyBars;
    const end = need.end;
    // Scrolling an intraday chart moves the end all the time, almost always inside the same day.
    return previousDaily.current = end === null ? studyDaily.bars : sameBars(previousDaily.current, studyDaily.bars.filter(bar => bar.time <= end));
  }, [grouped, opening, history.daily, pilotInterval, historyBars, dailyCoverage, studyDaily.bars, need.end]);
  const pineDaily = useMemo(() => studies.length && intradayChart && !dailyCoverage && history.live && studyDaily.bars
    ? pineLiveDaily(historyBars, studyDaily.bars, need, history.live) : dailyBars,
  [studies.length, intradayChart, dailyCoverage, history.live, studyDaily.bars, historyBars, need, dailyBars]);
  const builderResults = useBuilderPine(studies, historyBars, symbol ?? '', settings.timeframe, pineDaily, cryptoPair, extended,
    history.live?.through);
  // A new timeframe has no compatible prior colors. Give the worker its history
  // immediately, but only display the series once its first paint (or error) arrives.
  const waitingForPaint = historyBars.length > 0 && studies.some(study =>
    !builderResults.has(study.id) && /\bbarcolor\s*\(/.test(study.source));
  const bars = waitingForPaint ? emptyBars : historyBars;
  const dataBar = settings.appearance.dataBar;
  const editingSettings = menu?.kind === 'settings';
  const needsDaily = editingSettings || dataBar?.show && dataBar.selected.some(isDailyPoint);
  const needsAtr = editingSettings || dataBar?.selected.includes('atrMultiple');
  const dataValues = useMemo(() => {
    const latest = dailyBars.at(-1);
    if (!needsDaily || !latest) return undefined;
    return dataBarValues(latest, dailyBars.at(-2), needsAtr ? calculateDataBarATR(dailyBars).at(-1) : undefined);
  }, [dailyBars, needsDaily, needsAtr]);
  // Relative-strength benchmarks are series of their own: the dates of the chart's need, from the same stored series,
  // grouped like the chart's and followed by the session in progress. A thinly traded asset spans more dates than
  // the benchmark's bars of the same count, so the benchmark is asked for those dates (benchmarkNeed).
  const benchmarkSymbols = pilotInterval ? activeIndicators.flatMap(indicator => {
    const benchmark = indicator.rs?.benchmark ?? (['marketTrend', 'marketCycle'].includes(indicator.kind) ? indicator.study?.benchmark : undefined);
    return typeof benchmark === 'string' && isHistorySeries(benchmark, pilotInterval) ? [benchmark] : [];
  }) : [];
  // A crypto pair on an intraday timeframe: the benchmark's base bars of the Regular session, over the same instants.
  const utcRs = cryptoPair && intradayChart ? pilotTimeframe as IntradayTimeframe : undefined;
  const rsSource = useMemo(() => !pilotTimeframe || !benchmarkSymbols.length ? { timeframe: pilotTimeframe, need, mode } :
    utcRs ? { ...utcBenchmarkNeed(bars, need, utcRs), mode: 'regular' as const } :
    { timeframe: pilotTimeframe, need: benchmarkNeed(bars, need, pilotTimeframe, mode), mode },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bars, need, pilotTimeframe, mode, utcRs, benchmarkSymbols.join(',')]);
  const benchmarkBars = useBenchmarkRanges(benchmarkSymbols, rsSource.timeframe, rsSource.need, rsSource.mode);
  const previousCoverage = useRef<Partial<Record<HistorySymbol, Bar[]>>>({});
  const coveredBenchmarks = useMemo(() => {
    const previous = previousCoverage.current;
    const covered = Object.entries(benchmarkBars).filter(([ticker, benchmark]) => {
      if (utcRs) return coversUtcWindow(bars, benchmark, need, utcRs);
      if (coversStudyWindow(bars, benchmark, need)) return true;
      // A wider view can need more warm-up bars. Keep the existing RS line while
      // the older page loads, but never extend a stale quote past its last date.
      return previous[ticker] === benchmark && activeIndicators.some(item => item.rs?.benchmark === ticker) &&
        coversStudyWindow(bars, benchmark, { end: need.end, bars: 1 });
    });
    if (covered.length !== Object.keys(previous).length || covered.some(([ticker, series]) => previous[ticker] !== series)) {
      previousCoverage.current = Object.fromEntries(covered);
    }
    return previousCoverage.current;
  }, [benchmarkBars, bars, need, utcRs, activeIndicators]);
  const missingRS = activeIndicators.some(indicator => indicator.rs &&
    !Object.hasOwn(coveredBenchmarks, indicator.rs.benchmark));
  const missingDailyStudies = intradayChart && !dailyCoverage &&
    (settings.appearance.dataBar?.show || activeIndicators.some(indicator => indicator.kind === 'levels' ||
      indicator.kind === 'standardPivots' || (['1D', '1W', '1M'] as const).some(tier =>
        indicator.kma?.lines[tier]?.some(line => line.on && line.lowerTf))));
  // The notice of the panel (historyNotices.ts), and the record of an opening without bars or of a failed query.
  // Without stored bars, a session that failed or has not answered leaves the panel unable to say there are none.
  const missingSession = historyEmpty && !opening && !bars.length &&
    (history.liveStatus === 'failed' || history.liveStatus === 'pending');
  const firstShownBar = () => grouped ? dailyBars[0] ?? bars[0] : bars[0];
  const historyStatus = missingSession ? { text: 'Live session unavailable: the newest bars may be out of date', retry: true } :
    historyNotice({ symbol: pilotSymbol, timeframe: pilotTimeframe, timeframes: symbolTimeframes,
    shown: bars.length, loading: history.loading || !!placement.current.switchTo, error: history.error, empty: historyEmpty && !opening,
    startsOn: history.limited && bars.length ? new Date(firstShownBar().time * 1000).toISOString().slice(0, 10) : undefined });
  const notice: ChartNotice | undefined = !pilotSymbol || !pilotTimeframe || !pilotInterval ? undefined :
    history.failure ? { kind: 'failure', ticker: symbol ?? '', symbol: pilotSymbol, timeframe: pilotTimeframe, session: mode,
      base: pilotInterval, range: history.failure.range, reason: history.failure.reason } :
    historyEmpty && !opening && !bars.length && !missingSession ? { kind: 'empty', ticker: symbol ?? '', symbol: pilotSymbol, timeframe: pilotTimeframe, session: mode,
      base: pilotInterval, range: need.end === null ? 'head' : `before ${new Date((need.end + 1) * 1000).toISOString().slice(0, 10)}`,
      reason: history.baseBars ? 'none-in-session' : 'no-bars' } : undefined;
  // Bars on screen at the head without their session: the request failed, or the opening stopped waiting for it.
  const staleSession = bars.length > 0 &&
    (history.liveStatus === 'failed' || history.liveStatus === 'pending' && sessionLate);
  useDelivery(cryptoPair ? 'crypto' : 'stocks', 'chart',
    !pilotSymbol || !pilotTimeframe || placement.current.switchTo ? undefined :
    history.error ? (bars.length ? 'partial' : 'error') : opening ? undefined :
    bars.length ? (history.incomplete || staleSession ? 'stale' : 'ok') : historyEmpty ? 'partial' : undefined, bars);
  const noticeId = notice && JSON.stringify(notice);
  useEffect(() => {
    if (noticeId) reportChartNotice(JSON.parse(noticeId) as ChartNotice);
  }, [noticeId]);
  const errors = activeIndicators.flatMap(item => {
    if (!item.builder) return [];
    const error = !scripts.has(item.builder.id) ? 'Script unavailable.' : builderResults.get(item.id)?.error;
    return error ? [item.builder.name + ' · ' + error] : [];
  });
  const studySeries = useChartSeries(chart, activeSettings, bars, dailyBars, symbol ?? '', builderResults, coveredBenchmarks, placement, scaleZoom,
    history.liveSession, company, events, history.liveThrough, openingRange.bars);
  // The separator reports pixels. Keep one unit for all panes, including
  // studies that load after the price pane or are reused by another template.
  useLayoutEffect(() => {
    const price = chart?.drawings.pane;
    if (!chart || !price) return;
    if (price.options.ratio !== PRICE_PANE_RATIO) price.setRatio(PRICE_PANE_RATIO);
    for (const indicator of activeIndicators) {
      const pane = studySeries.get(indicator.id)?.pane;
      if (!pane || pane === price) continue;
      const ratio = indicator.paneRatio ?? defaultPaneRatio(indicator.kind);
      if (pane.options.ratio !== ratio) pane.setRatio(ratio);
    }
  }, [chart, activeIndicators, studySeries]);
  useLayoutEffect(() => {
    const price = chart?.drawings.pane;
    if (!chart || !price) return;
    return chart.on('panes', () => {
      const base = price.options.ratio;
      if (base <= 0) return;
      const ratios = new Map<string, number>();
      for (const [id, { pane }] of studySeries) {
        if (pane && pane !== price && pane.options.ratio > 0) ratios.set(id, PRICE_PANE_RATIO * pane.options.ratio / base);
      }
      void update(current => ({ ...current, indicators: current.indicators.map(item =>
        ratios.has(item.id) ? { ...item, paneRatio: ratios.get(item.id) } : item) }));
    });
  }, [chart, studySeries, update]);
  const chartReady = !!chart && !!bars.length && !opening;
  useLayoutEffect(() => {
    if (chartReady && symbol) return meter?.mark('chart', symbol);
  }, [chartReady, symbol, seriesId, dashboardId]);
  // While the user moves through the history, the older bars of the chart and of its benchmarks are asked for ahead,
  // from the gesture itself (historyTravel.ts). A benchmark on another clock waits for the gesture to settle.
  const travel = useRef<HistoryTravel>(undefined);
  travel.current ??= new HistoryTravel();
  travel.current.setTarget(pilotSymbol && pilotTimeframe && pilotInterval && !settings.staticMode && !opening ? {
    series: [pilotSymbol, ...(utcRs ? [] : new Set(benchmarkSymbols))].map(item => ({ symbol: item, interval: pilotInterval,
      scale: sourceNeed({ end: null, bars: 1 }, pilotTimeframe, mode).scale })), warmup, firstTime: bars[0]?.time } : undefined);
  useEffect(() => { if (chart) travel.current?.check(travelPlace(chart)); }, [chart, bars]);
  viewing.current = { ...viewing.current, symbol: symbol ?? '', timeframe: settings.timeframe, atHead: history.atHead, saveView };
  useEffect(() => {
    if (!chart) return;
    const viewWindow = chart.el.ownerDocument.defaultView ?? window;
    const show = () => {
      const current = viewing.current;
      current.pending = 0;
      const view = captureView(chart, current.symbol, current.timeframe, current.atHead);
      if (!view) return;
      lastView.current = view;
      setUserView({ series: `${current.symbol}|${current.timeframe}`, view });
      return view;
    };
    const commit = (deferSave = false) => {
      const current = viewing.current;
      const view = show();
      if (!view) return;
      localWrites.current[view.interval] = view;
      const save = current.saveView;
      if (!save) return;
      if (!deferSave) {
        pendingViewSave.current = undefined;
        save(view);
        return;
      }
      // Fetch any missing bars now; save the workspace when the browser has time after rendering.
      const persist = () => {
        if (pendingViewSave.current !== persist || viewing.current.pending) return;
        pendingViewSave.current = undefined;
        save(view);
      };
      pendingViewSave.current = persist;
      if (viewWindow.requestIdleCallback) viewWindow.requestIdleCallback(persist, { timeout: 350 });
      else viewWindow.setTimeout(persist, 0);
    };
    // Every step of a gesture, the button still down: from the first one on, the chart stands where the user put it, also
    // when bars arrive. Nothing renders until the gesture pauses, and nothing is saved before it ends.
    const offMove = chart.on('move', () => {
      if (!chart.timeScale.count) return;
      if (placement.current.target) {
        placement.current.target = null;
        placement.current.scale = undefined;
        show();
      }
      clearTimeout(viewing.current.pending);
      viewing.current.pending = window.setTimeout(show, 120);
      travel.current?.move(travelPlace(chart));
    });
    const offView = chart.on('view', () => {
      // When a ticker is still loading, keep zooming its pending view instead of discarding it.
      if (!chart.timeScale.count) {
        const target = placement.current.target;
        const { width, spacing } = chart.timeScale;
        if (target?.follow && width) {
          placement.current.zoomedWhileLoading = true;
          placement.current.target = { ...target, bars: Math.max(1, width / spacing - target.offset) };
          rerender();
        }
        return;
      }
      // The user's view replaces the saved one at once; it is saved when the gesture has settled.
      placement.current.target = null;
      placement.current.scale = undefined;
      clearTimeout(viewing.current.pending);
      viewing.current.pending = window.setTimeout(() => commit(true), 120);
      travel.current?.move(travelPlace(chart));
    });
    // A change of the price scale is saved the same way, with the view on screen.
    const offScale = chart.on('scale', () => {
      placement.current.scale = undefined;
      clearTimeout(viewing.current.pending);
      viewing.current.pending = window.setTimeout(commit, 120);
    });
    const flush = () => {
      if (viewing.current.pending) {
        window.clearTimeout(viewing.current.pending);
        commit();
      }
      pendingViewSave.current?.();
    };
    viewWindow.addEventListener('blur', flush);
    viewWindow.addEventListener('pagehide', flush);
    // A saved view not yet moved by the user follows the panel's width (the same extent, or the same dates).
    // Placed before the chart draws at the new width: a frame later, the candles would jump twice at each step of a resize.
    let width = 0;
    const follow = (plotWidth: number) => {
      if (plotWidth === width) return;
      width = plotWidth;
      if (!chart.viewportLocked && placement.current.target) restoreView(chart, placement.current.target);
    };
    const offWidth = chart.on('width', follow);
    // The first layout may come before this listener.
    const offLayout = chart.on('layout', layout => follow(layout.plotWidth));
    return () => {
      offMove();
      offView();
      offScale();
      offWidth();
      offLayout();
      viewWindow.removeEventListener('blur', flush);
      viewWindow.removeEventListener('pagehide', flush);
      clearTimeout(viewing.current.pending);
      viewing.current.pending = 0;
      pendingViewSave.current?.();
    };
  }, [chart]);
  const fixed = useMemo(() => range ? staticViewport(range, bars, grouped ? pilotTimeframe : undefined, cryptoPair) : null,
    [range, bars, grouped, pilotTimeframe, cryptoPair]);
  const historicalStatic = typeof fixed?.to === 'number' && fixed.to < bars.length - 1;
  const metricSymbol = history.atHead && !historicalStatic ? symbol : null;
  const emptyRange = !!range && !history.loading && !history.error && bars.length > 0 && !fixed;
  useLayoutEffect(() => {
    if (!chart) return;
    const leavingStatic = chart.viewportLocked && !settings.staticMode;
    chart.viewportLocked = !!settings.staticMode;
    const margin = settings.staticRightMargin;
    if (fixed) chart.setFixedViewport({ ...fixed, margin });
    else if (settings.staticMode && !range && margin !== undefined && bars.length) {
      const ts = chart.timeScale;
      const visible = ts.viewportRange();
      const from = Math.max(0, visible.from);
      const to = Math.min(ts.count - 1, visible.to);
      chart.setFixedViewport(from <= to ? { from, to, margin } : null);
    } else chart.setFixedViewport(null);
    if (leavingStatic && chart.timeScale.lastCenterVisible()) {
      chart.setRightMargin(chart.timeScale.options.rightOffset);
      const target = placement.current.target;
      if (target?.follow) placement.current.target = followingNow(chart, target);
    }
  }, [chart, fixed, range, bars, settings.staticMode, settings.staticRightMargin]);
  useEffect(() => { setRangeSelection(undefined); }, [bars]);
  useEffect(() => {
    if (!chart || !rangeSelection) return;
    const element = chart.el;
    const choose = (event: PointerEvent) => {
      if (event.button !== 0 || event.target !== element) return;
      const index = chart.barAtClientPoint(event.clientX, event.clientY);
      if (index === null || !bars[index]) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const time = bars[index].time;
      if (rangeSelection.first === undefined) {
        setRangeSelection({ id: rangeSelection.id, first: time });
        return;
      }
      const first = Math.min(rangeSelection.first, time);
      const last = Math.max(rangeSelection.first, time);
      const clock = (value: number) => new Date(value * 1000).toISOString().slice(0, 16);
      void update(current => ({ ...current, indicators: current.indicators.map(indicator => indicator.id === rangeSelection.id ?
        { ...indicator, study: { ...indicator.study, start: clock(first), end: clock(last) } } : indicator) }));
      setRangeSelection(undefined);
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setRangeSelection(undefined);
    };
    element.addEventListener('pointerdown', choose, true);
    element.addEventListener('keydown', cancel, true);
    return () => {
      element.removeEventListener('pointerdown', choose, true);
      element.removeEventListener('keydown', cancel, true);
    };
  }, [chart, bars, rangeSelection, update]);
  useEffect(() => {
    if (chart && (syncSettings?.crosshair || syncSettings?.time || syncSettings?.panZoom || syncSettings?.dateRange)) {
      return syncGroup.add(panelId, chart, syncSettings, () => chart.emitMove());
    }
  }, [chart, panelId, syncGroup, syncSettings]);

  const { tool, drawing, closeEditor, openEditor } = useChartDrawings(chart, symbol, settings, library.drawingDefaults, update);
  const controller = chart?.drawings;
  const drawingView = controller?.pane && chart?.view(controller.pane);
  const savedDrawing = drawing && library.drawingDefaults?.[drawing.type];
  const selectedDrawings = drawing || menu || settings.drawings.hideAll ? [] :
    controller?.selected().filter(item => !item.invisible) ?? [];
  const [selectedDrawing] = selectedDrawings;
  const editableDrawings = settings.drawings.lockAll ? [] : selectedDrawings.filter(item => !item.locked);
  const editableIds = editableDrawings.map(item => item.id);

  function applyDrawingStyle(patch: (item: Drawing) => void, remember?: boolean) {
    const [item] = editableDrawings;
    if (!controller || !item) return;
    const before = { ...item.style };
    controller.update(editableIds, patch);
    if (!remember) return;
    const style = item.toSpec().style;
    const changes = Object.fromEntries((Object.keys(before) as (keyof DrawingStyle)[])
      .filter(field => before[field] !== item.style[field]).map(field => [field, style[field]]));
    if (!Object.keys(changes).length) return;
    updateLibrary(current => {
      const defaults = current.drawingDefaults?.[item.type] ?? toolDefaults(item.type);
      return { ...current, drawingDefaults: { ...current.drawingDefaults,
        [item.type]: { ...defaults, style: { ...defaults.style, ...changes } } } };
    });
  }

  function close(restoreFocus = false) {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }
  function toggle(kind: OpenMenu['kind'], anchor: HTMLButtonElement, id?: string) {
    setMenu(current => current?.anchor === anchor ? undefined : { kind, anchor, id });
  }
  const symbolKey = symbol ?? '';
  const drawingFavoriteList = library.drawingFavorites?.[symbolKey] ?? [];
  const isDrawingTemplate = (key: string) => key.startsWith('drawingTemplate:');
  const isFavorite = (key: string) => isDrawingTemplate(key) ? drawingFavoriteList.includes(key) : library.favorites.includes(key);
  function toggleFavorite(key: string) {
    if (isDrawingTemplate(key)) updateLibrary(current => toggleDrawingFavorite(current, symbolKey, key));
    else updateLibrary(current => toggleChartFavorite(current, key));
  }
  /** Closes the menu a choice came from once it is accepted; a refused or failed save keeps it open. */
  async function choose(action: (current: ChartSettings) => ChartSettings, target?: string) {
    const asked = menu;
    // A choice that changes nothing is not saved, and is not a failure either.
    let unchanged = false;
    try {
      const saved = await update(current => {
        const next = action(current);
        unchanged = next === current;
        return next;
      }, target);
      if (!saved && !unchanged) return;
    } catch (error) {
      console.error('Could not save the chart choice.', error);
      return;
    }
    if (asked && shownMenu.current === asked) close(true);
  }
  function addIndicator(kind: IndicatorKind) {
    const defaults = library.indicatorDefaults?.[kind];
    const indicator = defaults ? { ...structuredClone(defaults), kind, id: crypto.randomUUID() } : newIndicator(kind);
    void choose(current => kind === 'volume' && current.indicators.some(item => item.kind === kind) ? current :
      { ...current, indicators: [...current.indicators, indicator] });
  }
  function addBuilderIndicator(project: SavedIndicator) {
    const defaults = library.builderDefaults?.[project.id];
    const fresh = newBuilderIndicator(project);
    const indicator = defaults?.builder?.id === project.id ? {
      ...structuredClone(defaults), id: fresh.id, kind: fresh.kind, builder: { ...defaults.builder, name: project.name },
    } : fresh;
    void choose(current => ({ ...current, indicators: [...current.indicators, indicator] }));
  }
  function setDrawing(next: ToolId | null) {
    close();
    if (!chart) return;
    chart.drawings.setTool(chart.drawings.tool === next ? null : next);
    chart.el.focus({ preventScroll: true });
  }
  function templateSnapshot(): TemplateSettings {
    const { type, indicators, appearance } = settings;
    return { type, indicators, appearance };
  }
  /** The window extent a template keeps: only a view that follows the newest bar. */
  function templateWindow() {
    const view = chart && captureView(chart, symbol ?? '', settings.timeframe, history.atHead);
    return view?.follow ? { view: { bars: view.bars, offset: view.offset } } : {};
  }
  function saveTemplate(options: ChartTemplateOptions) {
    const template = { ...options, id: crypto.randomUUID(), settings: templateSnapshot(), ...templateWindow() };
    updateLibrary(current => current.templates.some(item => item.name.toLowerCase() === template.name.toLowerCase()) ? current :
      { ...current, templates: [...current.templates, template] });
  }
  function updateTemplate(id: string, patch: (template: ChartTemplate) => ChartTemplate) {
    updateLibrary(current => {
      const item = current.templates.find(template => template.id === id);
      if (!item) return current;
      const next = patch(item);
      if (current.templates.some(template => template.id !== id && template.name.toLowerCase() === next.name.toLowerCase())) return current;
      return { ...current, templates: current.templates.map(template => template.id === id ? next : template) };
    });
  }
  function removeTemplate(id: string) {
    updateLibrary(current => {
      const key = 'template:' + id;
      const remaining = current.favorites.includes(key) ? toggleChartFavorite(current, key) : current;
      return { ...remaining, templates: current.templates.filter(template => template.id !== id) };
    });
  }
  function applyTemplate(template: ChartTemplate) {
    const timeframe = template.timeframe ?? settings.timeframe;
    const view: SavedChartView | undefined = template.view && { symbol: template.symbol ?? symbol ?? '', interval: timeframe, follow: true,
      bars: template.view.bars, offset: template.view.offset, from: 0, to: 0 };
    // A deferred save from a previous gesture must not overwrite this template's window.
    if (view && timeframe === settings.timeframe) {
      clearTimeout(viewing.current.pending);
      viewing.current.pending = 0;
      pendingViewSave.current = undefined;
    }
    if (view && `${template.symbol ?? symbol ?? ''}|${timeframe}` === seriesId) {
      // Same series: the template's window applies now.
      placement.current.target = view;
      placement.current.saved = undefined;
      placement.current.switchTo = undefined;
      setUserView(undefined);
      if (chart && !chart.viewportLocked) restoreView(chart, view);
      localWrites.current[view.interval] = view;
      saveView?.(view);
    } else templateView.current = view ? { timeframe, view } : null;
    void choose(current => ({ ...current, ...template.settings, timeframe }), template.symbol);
  }
  function removeIndicator(id: string) {
    void update(current => ({ ...current, indicators: current.indicators.filter(item => item.id !== id) }));
  }
  function changeDrawingTemplate(tool: ToolId, previous: string | undefined, next: DrawingTemplate | undefined) {
    updateLibrary(current => {
      const templates = current.drawingTemplates?.[tool] ?? [];
      if (next && templates.some(item => item.name !== previous && item.name.toLowerCase() === next.name.toLowerCase())) return current;
      const updated = templates.flatMap(item => item.name !== previous ? [item] : next ? [next] : []);
      if (next && !templates.some(item => item.name === previous)) updated.push(next);
      const oldKey = previous === undefined ? undefined : 'drawingTemplate:' + tool + ':' + previous;
      const nextKey = next ? 'drawingTemplate:' + tool + ':' + next.name : undefined;
      const drawingFavorites = oldKey && oldKey !== nextKey ? Object.fromEntries(
        Object.entries(current.drawingFavorites ?? {}).map(([symbol, favorites]) => [symbol,
          favorites.flatMap(key => key !== oldKey ? [key] : nextKey ? [nextKey] : [])]),
      ) : current.drawingFavorites;
      return { ...current, drawingFavorites, drawingTemplates: { ...current.drawingTemplates, [tool]: updated } };
    });
  }

  function applyDrawingTemplate(tool: ToolId, template: DrawingTemplate) {
    updateLibrary(current => ({ ...current, drawingDefaults: { ...current.drawingDefaults,
      [tool]: { style: template.style, options: template.options } } }));
    if (chart?.drawings.tool !== tool) setDrawing(tool);
    else close(true);
  }
  function deleteTimeframe(id: Timeframe) {
    updateLibrary(current => removeCustomTimeframe(current, id));
  }
  function openIndicator(id: string) {
    setMenu(current => current ? { kind: 'indicator', anchor: current.anchor, id } : current);
  }

  function openSearch(anchor: HTMLElement) { setSearchQuery(''); setMenu({ kind: 'search', anchor }); }
  function openPicker(anchor: HTMLElement) { setMenu({ kind: 'picker', anchor }); }
  const searchIcon = <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="6.7" cy="6.7" r="4.3" /><path d="m10 10 3.5 3.5" /></svg>;
  const addIcon = <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10" /><path d="M3 8h10" /></svg>;
  // A lupa e o + são pins normais (arrastáveis entre os favoritos); a lupa só existe quando a busca está disponível.
  const actionItems: Shortcut[] = [
    ...(selectSymbol ? [{ key: 'action:search', label: 'Search symbol', short: '', icon: searchIcon,
      activate: (anchor?: HTMLButtonElement) => { if (anchor) openSearch(anchor); } }] : []),
    { key: 'action:add', label: 'Add', short: '', icon: addIcon,
      activate: (anchor?: HTMLButtonElement) => { if (anchor) openPicker(anchor); } },
  ];
  /** Loads the bars another timeframe of this ticker opens with: the newest ones a switch counts, and the warm-up. */
  function prepareTimeframe(timeframe: Timeframe) {
    const target = symbolTimeframes.find(item => item === timeframe);
    if (!pilotSymbol || !target || target === pilotTimeframe) return;
    const bars = HISTORY_SWITCH_BARS + indicatorWarmup(availableIndicators.filter(item => indicatorVisible(item, timeframe)), timeframe);
    const load = (interval: HistoryInterval, count: number) => void preloadHistory(pilotSymbol, interval, count, () => true).catch(() => {});
    load(historyIntervalOf(target), sourceNeed({ end: null, bars }, target, mode).need.bars);
    if (isIntraday(target)) load('1D', 1);
  }
  const offeredTimeframes: readonly string[] = symbolTimeframes;
  const shortcuts: Shortcut[] = [
    ...actionItems,
    ...library.templates.map(item => ({ key: 'template:' + item.id, label: item.name, short: item.icon || item.name.slice(0, 3).toUpperCase(), activate: () => applyTemplate(item) })),
    ...INDICATORS.map(item => ({ key: 'indicator:' + item.id, label: item.name, short: item.short, activate: () => addIndicator(item.id) })),
    ...saved.map(item => ({ key: 'indicator:builder:' + item.id, label: item.name,
      short: item.name.slice(0, 3).toUpperCase(), activate: () => addBuilderIndicator(item) })),
    ...CHART_TYPES.map(item => ({ key: 'type:' + item.id, label: item.name, short: item.short, icon: CHART_TYPE_ICONS[item.id], activate: () => void choose(current => ({ ...current, type: item.id })) })),
    ...[...TIMEFRAMES, ...(library.customTimeframes ?? []).map(timeframeInfo)].filter(item => offeredTimeframes.includes(item.id)).map(item => ({
      key: 'timeframe:' + item.id, label: item.name, short: item.short,
      barShort: item.id.endsWith('m') ? String(timeframeCount(item.id))
        : item.id.endsWith('h') ? String(timeframeCount(item.id) * 60) : undefined,
      activate: () => void choose(current => ({ ...current, timeframe: item.id })), prepare: () => prepareTimeframe(item.id) })),
    ...drawingShortcuts(setDrawing),
    ...Object.entries(library.drawingTemplates ?? {}).flatMap(([tool, templates]) =>
      (templates ?? []).map(template => ({ key: `drawingTemplate:${tool}:${template.name}`, label: template.name,
        short: template.name.slice(0, 3).toUpperCase(), icon: DRAWING_ICONS[tool as ToolId],
        activate: () => applyDrawingTemplate(tool as ToolId, template) }))),
  ];
  const byKey = new Map(shortcuts.map(item => [item.key, item]));
  const groupedFavorites = new Set<string>();
  const groups = new Map<string, Shortcut[]>();
  for (const group of library.favoriteGroups ?? []) {
    const members = group.members.flatMap(key => {
      const item = byKey.get(key);
      if (!item || !isFavorite(key)) return [];
      groupedFavorites.add(key);
      return [item];
    });
    groups.set(group.id, members);
    byKey.set(group.id, { key: group.id, label: group.label, short: group.label, activate: () => {} });
  }
  const globalFavorites = [...favoritePositions(library)].flatMap(([key, slot]) => {
    const item = byKey.get(key);
    return item && !groupedFavorites.has(key) ? [{ item, slot }] : [];
  }).sort((a, b) => a.slot - b.slot);
  const nextSlot = globalFavorites.reduce((max, entry) => Math.max(max, entry.slot), -1) + 1;
  const drawingFavorites = drawingFavoriteList.filter(key => !groupedFavorites.has(key)).flatMap((key, index) => {
    const item = byKey.get(key);
    return item ? [{ item, slot: nextSlot + index }] : [];
  });
  const favorites = [...globalFavorites, ...drawingFavorites];
  const shown = favorites.filter(({ slot }) => slot < capacity);
  // Entradas da lupa/+ para o menu de ⋯: abrem a função e trazem o pin para pinar/despinar.
  const headerActions: ChartHeaderAction[] = actionItems.map(item => ({
    key: item.key, label: item.label, icon: item.icon,
    pinned: library.favorites.includes(item.key),
    open: item.activate, togglePin: () => toggleFavorite(item.key),
  }));
  const activeShortcut = (item: Shortcut) => item.key.startsWith('drawing:') ? item.key === 'drawing:' + tool :
    item.key.startsWith('type:') ? item.key === 'type:' + settings.type :
    item.key.startsWith('timeframe:') ? item.key === 'timeframe:' + settings.timeframe : undefined;

  const selectedIndicator = menu?.kind === 'indicator' ? availableIndicators.find(item => item.id === menu.id) : undefined;

  function editIndicator(change: (item: ChartSettings['indicators'][number]) => ChartSettings['indicators'][number]) {
    if (!selectedIndicator) return;
    void update(current => ({
      ...current, indicators: current.indicators.map(item => item.id === selectedIndicator.id ?
        change(item) : item),
    }));
  }

  function moveStudy(id: string, direction: -1 | 1) {
    const pane = studySeries.get(id)?.pane;
    if (!chart || !pane) return;
    const neighbor = chart.panes[chart.panes.indexOf(pane) + direction];
    if (!neighbor) return;
    const crossingPrice = neighbor === chart.drawings.pane;
    const target = crossingPrice ? chart.panes[chart.panes.indexOf(neighbor) + direction] : neighbor;
    const otherId = target && availableIndicators.find(item => studySeries.get(item.id)?.pane === target)?.id;
    void update(current => {
      const indicators = [...current.indicators];
      const index = indicators.findIndex(item => item.id === id);
      if (index < 0) return current;
      if (crossingPrice) {
        const [item] = indicators.splice(index, 1);
        const other = indicators.findIndex(indicator => indicator.id === otherId);
        indicators.splice(other < 0 ? index : other + (direction === -1 ? 1 : 0), 0,
          { ...item, abovePrice: direction === -1 || undefined });
      } else {
        const other = indicators.findIndex(item => item.id === otherId);
        if (other < 0) return current;
        [indicators[index], indicators[other]] = [indicators[other], indicators[index]];
      }
      return { ...current, indicators };
    });
  }
  const appearance = settings.appearance;
  const savedNavigation = appearance.advanced?.navigationVisibility;
  const navigationVisibility = savedNavigation === 'Always' || savedNavigation === 'Never'
    ? savedNavigation : CHART_NAVIGATION_VISIBILITY[0];
  const pineOverlays = chart && Array.from(builderResults, ([id, result]) => {
    const pane = studySeries.get(id)?.pane;
    return pane && result.graphics ? <PineOverlay key={id} chart={chart} pane={pane} result={result.graphics} /> : null;
  });
  return <>
    {header({
      shortcuts: <ChartShortcuts toolbar={toolbar} capacity={capacity} shortcuts={shown} isActive={activeShortcut}
        groups={groups} saveGroup={(label, id) => updateLibrary(current => saveFavoriteGroup(current, label, id))}
        moveOut={key => updateLibrary(current => restoreChartFavorite(current, key, capacity, shown.map(item => item.slot)))}
        separators={library.favoriteSeparators ?? []}
        move={(key, slot) => updateLibrary(current => moveChartFavorite(current, key, slot))}
        toggleSeparator={slot => updateLibrary(current => toggleFavoriteSeparator(current, slot))}
        remove={toggleFavorite} />,
      timeControls: settings.staticMode ? <StaticChartControls settings={settings} bars={bars} change={update} /> : undefined,
      open: (kind, anchor) => setMenu({ kind, anchor }),
      actions: headerActions,
    })}
    <div className="grid-panel-content">
      <section
        className="chart-panel"
        data-static={settings.staticMode || undefined}
        data-choosing-range={!!rangeSelection || undefined}
        data-history-need={`${need.bars} ${need.end ?? 'latest'}`}
        data-size={appearance.advanced?.displaySize}
        data-light={appearance.advanced?.theme === 'Light' || undefined}
        aria-label="Interactive chart"
        onContextMenu={event => {
          if (!chart || event.target !== chart.el) return;
          const rect = chart.el.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const x = (event.clientX - rect.left) * chart.width / rect.width;
          const y = (event.clientY - rect.top) * chart.height / rect.height;
          const hit = chart.region(x, y);
          if (hit.kind === 'none') return;
          const region = hit.kind === 'separator' ? { kind: 'plot' as const, pane: chart.panes[hit.index] } : hit;
          event.preventDefault();
          event.stopPropagation();
          const point = { x: event.clientX, y: event.clientY };
          if (hit.kind === 'plot' && !chart.hitPrimitive(x - chart.plotLeft, y)) {
            const series = chart.seriesAt(x - chart.plotLeft, y)?.series;
            const study = series && [...studySeries].find(([, source]) => source.series.includes(series));
            if (study) {
              setContext(undefined);
              setMenu({ kind: 'indicator', anchor: chart.el, point, id: study[0] });
              return;
            }
          }
          setMenu(undefined);
          setContext({ anchor: chart.el, point, region });
        }}
        onKeyDown={event => {
          if (menu?.kind === 'search' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key.length !== 1 || !/[a-zA-Z0-9.]/.test(event.key)) return;
          if (!selectSymbol || !searchSymbols?.length || tool || selectedDrawing) return;
          if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
          const pin = toolbar.current?.querySelector<HTMLElement>('[data-key="action:search"]') ?? toolbar.current;
          if (!pin) return;
          event.preventDefault();
          setSearchQuery(event.key);
          setMenu({ kind: 'search', anchor: pin });
        }}>
        <div className="chart-plot">
        <ChartLayoutView chart={chart} onChart={setChart} label={`${symbol ?? 'Historical'} chart`}
          navigationVisibility={navigationVisibility} staticMode={settings.staticMode}
          indicators={activeIndicators} studySeries={studySeries} moveStudy={moveStudy}
          overlays={<>
            {pineOverlays}
            {emptyRange && <div className="chart-static-empty" role="status">No bars in this range.</div>}
          </>}
          dataLine={!emptyRange && <div className="chart-overlay">
            <ChartDataLine chart={chart} bars={bars} symbol={metricSymbol} dataValues={historicalStatic ? undefined : dataValues}
              fundamentals={metricSymbol ? fundamentals : undefined} timeframe={settings.timeframe} appearance={appearance} utc={cryptoPair}
              indicators={activeIndicators} seriesByStudy={studySeries} selectedId={selectedIndicator?.id}
              staticEnd={fixed && 'to' in fixed ? fixed.to : undefined}
              pilotControls={<>
                {symbol && appearance.advanced?.dataSymbol !== false && <span>{symbol}</span>}
                {appearance.advanced?.dataTimeframe !== false && <span>{settings.timeframe}</span>}
              </>}
              open={(anchor, id) => { setContext(undefined); toggle('indicator', anchor, id); }} />
          </div>} />
        {!bars.length && historyStatus && <div className="chart-history-status">
          <span role="status">{historyStatus.text}</span>
          {historyStatus.retry && <button type="button" onClick={() => {
            history.retry();
            studyDaily.retry();
          }}>Retry</button>}
        </div>}
        {bars.length > 0 && (historyStatus || staleSession || missingRS || missingDailyStudies || errors.length > 0) && <div className="chart-history-note">
          {errors.map((error, index) => <span role="status" key={index}>{error}</span>)}
          {historyStatus && <span role="status">{historyStatus.text}</span>}
          {staleSession && <span role="status">Live session unavailable: the newest bars may be out of date</span>}
          {missingRS && <span role="status">RS Line unavailable for this range</span>}
          {missingDailyStudies && <span role="status">Daily studies unavailable for this range</span>}
          {(historyStatus?.retry || staleSession) && <button type="button" onClick={history.retry}>Retry</button>}
        </div>}
        {rangeSelection && <div className="chart-range-prompt">
          <span role="status">{rangeSelection.first === undefined ? 'Select the first bar' : 'Select the second bar'}</span>
          <button type="button" onClick={() => setRangeSelection(undefined)}>Cancel</button>
        </div>}
        {controller && <DrawingToolbar key={symbol} drawings={selectedDrawings} lockAll={!!settings.drawings.lockAll}
          update={applyDrawingStyle} settings={() => selectedDrawing && openEditor(selectedDrawing.id)}
          lock={() => selectedDrawing && controller.update([selectedDrawing.id], item => { item.locked = !item.locked; })}
          duplicate={() => controller.duplicate(editableIds)}
          hide={() => selectedDrawing && controller.update([selectedDrawing.id], item => { item.hidden = true; })}
          reorder={direction => { if (editableIds[0]) controller.reorder(editableIds[0], direction); }}
          remove={() => controller.remove(editableIds)}
          templates={selectedDrawing ? library.drawingTemplates?.[selectedDrawing.type] ?? [] : []}
          saveTemplate={name => {
            if (!selectedDrawing) return;
            const { type, style, options } = selectedDrawing.toSpec();
            changeDrawingTemplate(type, name, { name, style, options });
          }}
          applyTemplate={template => controller.update(editableIds, item => {
            item.style = structuredClone(template.style);
            item.options = structuredClone(template.options);
          })}
          reset={() => controller.update(editableIds, resetDrawing)} />}
        </div>
      </section>
    </div>
    {context && chart && <ChartContextMenu request={context} chart={chart} settings={settings} change={update}
      open={section => setMenu(section === 'Settings'
        ? { kind: 'settings', anchor: context.anchor, point: context.point }
        : { kind: 'picker', anchor: context.anchor, point: context.point, section })}
      onClose={() => setContext(undefined)} />}
    {menu?.kind === 'picker' && <ChartPicker key={menu.section ?? 'Indicators'} initialSection={menu.section} builderResults={builderResults}
      openPublicLibrary={openPublicLibrary && (() => { close(); openPublicLibrary(); })}
      anchor={menu.anchor} point={menu.point} shortcuts={shortcuts} library={library}
      toggleFavorite={toggleFavorite} favorited={isFavorite} active={activeShortcut} settings={settings} symbol={symbol} deleteTimeframe={deleteTimeframe} openIndicator={openIndicator}
      templates={{ save: saveTemplate, update: (id, options) => updateTemplate(id, item => ({ ...item, ...options })),
        overwrite: id => updateTemplate(id, item => {
          const { view: _, ...rest } = item;
          return { ...rest, settings: templateSnapshot(), ...templateWindow() };
        }), remove: removeTemplate, apply: applyTemplate }}
      changeDrawings={drawings => update(current => ({ ...current, drawings: { ...current.drawings, ...drawings } }))}
      cursor={() => setDrawing(null)} tree={{
        sources: drawingSources,
        selected: controller?.selected()[0]?.toSpec(),
        open: (source, key, id) => {
          close();
          if (source.dashboardId === dashboardId && source.chartId === panelId && key === (symbol ? 'symbol:' + symbol : 'demo') && controller?.find(id)) {
            controller.selectIds([id]);
            if (!controller.lockAll && !controller.find(id)?.locked) openEditor(id);
          } else openDrawingSource?.(source, key);
        },
        manage: () => setMenu({ kind: 'drawingList', anchor: menu.anchor }),
        save: (kind, template, previous) => changeDrawingTemplate(kind, previous, template),
        apply: applyDrawingTemplate,
        remove: (kind, name) => changeDrawingTemplate(kind, name, undefined),
      }} onClose={() => close()} />}
    {menu?.kind === 'search' && selectSymbol && <ChartSymbolSearch anchor={menu.anchor} current={symbol ?? undefined} interval={settings.staticMode ? undefined : pilotInterval} query={searchQuery} setQuery={setSearchQuery}
      symbols={searchSymbols ?? []} selectSymbol={selectSymbol} onClose={() => close(true)} />}
    {menu?.kind === 'drawingList' && chart && <DrawingList chart={chart} anchor={menu.anchor} close={() => close(true)} edit={id => {
      close();
      openEditor(id);
    }} />}
    {menu?.kind === 'settings' && <ChartSettingsMenu anchor={menu.anchor} point={menu.point} settings={settings} change={update} continuous={cryptoPair}
      symbol={metricSymbol} fundamentals={metricSymbol ? fundamentals : undefined}
      localValues={new Set(Object.keys(dataValues ?? {}).filter(id => isDailyPoint(id) && Number.isFinite(dataValues?.[id])))}
      applyToDashboard={applyToDashboard} syncSettings={syncSettings} setSync={setSync} wingSettings={wingSettings}
      onClose={() => close(true)} />}
    {menu && selectedIndicator && <IndicatorMenu key={selectedIndicator.id} anchor={menu.anchor} point={menu.point} indicator={selectedIndicator} timeframe={settings.timeframe}
      chooseRange={selectedIndicator.kind === 'fixedProfile' && chart ? () => {
        setRangeSelection({ id: selectedIndicator.id });
        close();
        chart.el.focus({ preventScroll: true });
      } : undefined}
      builderSource={selectedIndicator.builder && scripts.get(selectedIndicator.builder.id)?.source}
      builderResult={builderResults.get(selectedIndicator.id)}
      defaults={selectedIndicator.builder ? library.builderDefaults?.[selectedIndicator.builder.id] : library.indicatorDefaults?.[selectedIndicator.kind]}
      onClose={() => close()} change={changes => editIndicator(item => ({ ...item, ...changes }))} replace={value => editIndicator(() => value)}
      save={() => {
        const { id: _, kind, ...value } = selectedIndicator;
        if (value.builder) {
          const scriptId = value.builder.id;
          updateLibrary(current => ({ ...current, builderDefaults: { ...current.builderDefaults, [scriptId]: value } }));
          return;
        }
        updateLibrary(current => ({ ...current, indicatorDefaults: { ...current.indicatorDefaults, [kind]: value } }));
      }}
      clear={() => updateLibrary(current => {
        if (selectedIndicator.builder) {
          const builderDefaults = { ...current.builderDefaults };
          delete builderDefaults[selectedIndicator.builder.id];
          return { ...current, builderDefaults };
        }
        const indicatorDefaults = { ...current.indicatorDefaults };
        delete indicatorDefaults[selectedIndicator.kind];
        return { ...current, indicatorDefaults };
      })}
      remove={() => {
        removeIndicator(selectedIndicator.id);
        close();
      }} />}
    {drawing && drawingView && controller && <DrawingDialog key={drawing.id} drawing={drawing} view={drawingView}
      update={patch => controller.update([drawing.id], patch)}
      applyDefaults={() => controller.update([drawing.id], resetDrawing)}
      saveDefaults={() => {
        const { style, options } = drawing.toSpec();
        updateLibrary(current => ({ ...current, drawingDefaults: { ...current.drawingDefaults, [drawing.type]: { style, options } } }));
      }}
      loadDefaults={savedDrawing ? () => controller.update([drawing.id], item => {
        item.style = structuredClone(savedDrawing.style);
        item.options = structuredClone(savedDrawing.options);
      }) : null}
      clearDefaults={() => updateLibrary(current => {
        const drawingDefaults = { ...current.drawingDefaults };
        delete drawingDefaults[drawing.type];
        return { ...current, drawingDefaults };
      })}
      onClose={closeEditor} />}
  </>;
}
