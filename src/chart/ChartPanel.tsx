import { MARKET_NEGATIVE, MARKET_POSITIVE } from '../appearance.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { CHART_NAVIGATION_VISIBILITY, chartClock24, chartTimezone, DEFAULT_CHART_TIMEZONE, resolveDataBox } from './chartAppearance.ts';
import { formatCrosshairTime } from './engine/core/timeTicks.ts';
import { calculateDataBarATR, DATA_POINTS, dataBarValues, matchingRule } from './chartDataBar.ts';
import type { ChartSyncGroup, ChartSyncKey, ChartSyncSettings } from './chartSync.ts';
import { sourcePrice } from './calc/indicators.ts';
import { ema, sma } from './calc/ma.ts';
import { addCustomTimeframe, removeCustomTimeframe, CHART_TYPES, INDICATORS, TIMEFRAMES, availableIndicator, favoritePositions, indicatorLabel, indicatorShowsLegendValues, indicatorVisible, moveChartFavorite, newIndicator, toggleChartFavorite, toggleDrawingFavorite, toggleFavoriteSeparator } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, ChartTemplate, ChartTemplateOptions, IndicatorKind, TemplateSettings, Timeframe } from './chartSettings.ts';
import { ChartShortcuts, useShortcutCapacity } from './ChartShortcuts.tsx';
import { ChartPicker, ChartSettingsMenu, drawingShortcuts } from './ChartMenus.tsx';
import { CHART_TYPE_ICONS, DRAWING_ICONS } from './chartIcons.tsx';
import type { DrawingTemplate } from './drawingStorage.ts';
import { IndicatorMenu } from './IndicatorMenu.tsx';
import type { PickerSection, Shortcut } from './ChartMenus.tsx';
import type { PanelSize } from '../workspace.ts';
import { ChartSymbolSearch } from './ChartSymbolSearch.tsx';
import type { ChartSearchSymbol } from './ChartSymbolSearch.tsx';
import { LIGHT_THEME_COLORS, toolDefaults, type Chart, type Badge, type ChartColors, type CrosshairStyle, type Drawing, type DrawingStyle, type GridMode, type IndicatorLabelMode, type LineStyle, type Pane, type PriceLine, type Series, type ToolId } from './engine/index.ts';
import { ChartView } from './engine/react/ChartView.tsx';
import { navigateTime } from './engine/interaction.ts';
import { barsForTimeframe, demoBars, displayChartTime, extendedSessionBands } from './demoBars.ts';
import { isIntraday, parseTimeframe, timeframeCount, timeframeInfo } from './timeframes.ts';
import { engineSeriesType, isBarChart, isCandleChart, priceData } from './priceSeries.ts';
import { chartCountdown } from './chartCountdown.ts';
import { eventMarkers, shownEventKinds, watermarkLines } from './chartInfo.ts';
import type { ChartCompany, ChartEvent } from './chartInfo.ts';
import type { ApplySection } from './chartAppearance.ts';
import { kmaSeries, updateRsSeries } from './studies.ts';
import type { RsSeries } from './studies.ts';
import { seriesOverlayHasLayer, technicalDefinition } from './technicalCatalog.ts';
import { calculateTechnical, resolveStudyFills, updateStudyLines } from './technicalStudies.ts';
import type { StudyOutput, StudyReadout } from './technicalStudies.ts';

const THEME: ChartColors = {
  background: '#080808', grid: '#222222', separator: '#202020', separatorAxis: '#202020',
  priceAxisText: '#a2a2a2', sessionBreak: '#303030', timeAxisBackground: '#0b0b0b',
  timeAxisBorder: '#202020', timeAxisText: '#a2a2a2', crosshairLabelBackground: '#303030',
  crosshairTimeText: '#eaeaea',
};
const translucency = (color: string, percent: number) => color + Math.round(255 * percent / 100).toString(16).padStart(2, '0');
const CHART_OPTIONS = { fontFamily: 'Arial, sans-serif' };
const volumeFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const TIME_NAVIGATION_BUTTONS = [
  ['left', <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 5-7 7 7 7M4 12h16" /></svg>, 'Scroll left'],
  ['right', <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 5 7 7-7 7M20 12H4" /></svg>, 'Scroll right'],
  ['zoomIn', '+', 'Zoom in'],
  ['zoomOut', '−', 'Zoom out'],
] as const;

function ChartNavigation({ chart, visibility }: { chart: Chart; visibility: 'On hover' | 'Always' }) {
  const [position, setPosition] = useState<{ left: string; top: string }>();

  useEffect(() => {
    function place() {
      const pricePane = chart.panes[0];
      if (!pricePane?.height || !chart.plotWidth) {
        setPosition(undefined);
        return;
      }
      setPosition({
        left: `${100 * (chart.plotLeft + chart.plotWidth / 2) / chart.width}%`,
        top: `${100 * (pricePane.top + pricePane.height) / chart.height}%`,
      });
    }

    place();
    return chart.on('layout', place);
  }, [chart]);

  if (!position) return null;
  return <div className="chart-navigation" role="group" aria-label="Chart navigation" data-visibility={visibility} style={position}>
    {TIME_NAVIGATION_BUTTONS.map(([action, icon, label]) =>
      <button key={action} type="button" aria-label={label} title={label} onClick={() => navigateTime(chart, action)}>
        {icon}
      </button>)}
  </div>;
}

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
type OpenMenu = { kind: 'picker' | 'settings' | 'indicator' | 'drawingList' | 'search'; anchor: HTMLElement; id?: string; section?: PickerSection };

type StudySeries = { series: Series[]; readout?: StudyReadout };

type ChartSeries = {
  pane: Pane;
  volumePane?: Pane;
  price?: Series;
  hasStudyBarColors?: boolean;
  averages: Map<string, Series>;
  relativeStrength: Map<string, RsSeries>;
  technical: Map<string, { pane: Pane; lines: Map<string, Series>; readout?: StudyReadout }>;
};

function useChartSeries(chart: Chart | null, settings: ChartSettings, bars: ReturnType<typeof demoBars>, daily: ReturnType<typeof demoBars>, symbol: string, scaleZoom = 1, company?: ChartCompany, events?: ChartEvent[]) {
  const view = useRef<ChartSeries | null>(null);
  const { appearance, type, indicators, timeframe } = settings;
  const advanced = appearance.advanced;
  const extended = advanced?.session === 'Extended';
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
  // Contagem regressiva do fechamento da barra, atualizada a cada segundo enquanto estiver ligada.
  const countdownOn = advanced?.countdown === true;
  const [countdown, setCountdown] = useState<string | null>(null);
  useEffect(() => {
    if (!countdownOn) return setCountdown(null);
    const tick = () => setCountdown(chartCountdown(timeframe, bars, Date.now() / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [countdownOn, timeframe, bars]);
  const [studySeries, setStudySeries] = useState(new Map<string, StudySeries>());
  const lastData = useRef<{ bars: typeof bars; daily: typeof daily } | null>(null);

  useEffect(() => {
    if (!chart) return;
    const pane = chart.addPane({ ratio: 4, minHeight: 0.3, marginTop: 0.14 });
    view.current = { pane, averages: new Map(), relativeStrength: new Map(), technical: new Map() };
    return () => {
      if (view.current?.volumePane) chart.removePane(view.current.volumePane);
      for (const study of view.current?.relativeStrength.values() ?? []) chart.removePane(study.pane);
      for (const study of view.current?.technical.values() ?? []) {
        if (study.pane !== pane) chart.removePane(study.pane);
      }
      chart.removePane(pane);
      view.current = null;
      lastData.current = null;
    };
  }, [chart]);

  useEffect(() => {
    if (!chart || lastData.current?.bars === bars) return;
    const keep = advanced?.keepOffset && lastData.current && lastData.current.daily !== daily;
    const viewport = keep ? chart.viewport() : null;
    lastData.current = { bars, daily };
    chart.setTimes(bars.map(bar => bar.time));
    chart.setBarSource(index => bars[index] ?? null);
    if (viewport) chart.setViewport(viewport);
    else chart.resetView();
  }, [chart, bars, daily, advanced?.keepOffset]);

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
    const displayTime = zone === DEFAULT_CHART_TIMEZONE ? undefined : (time: number) => {
      const known = cache.get(time);
      if (known !== undefined) return known;
      const translated = displayChartTime(time, zone);
      if (cache.size >= 4096) cache.clear();
      cache.set(time, translated);
      return translated;
    };
    chart.setTimeLanguage({ displayTime, clock24: chartClock24(advanced?.hourFormat) });
  }, [chart, advanced?.timezone, advanced?.hourFormat]);

  useEffect(() => {
    chart?.setRightMargin(Number(advanced?.rightMargin ?? 3));
  }, [chart, advanced?.rightMargin]);

  useEffect(() => {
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
    if (bar && countdown) badges.push({ price: bar.close, color: '#1e1f23', textColor: '#d1d2d6', text: countdown, attachBelow: true });
    if (bar && advanced?.symbolLine) lines.push({ price: bar.close, color,
      style: (advanced.symbolStyle ?? 'dotted') as LineStyle, width: Number(advanced.symbolWidth ?? 1) });
    if (bar && isIntraday(timeframe) && extended && advanced?.extendedLabels && advanced.extendedLabels !== 'Off') {
      const clock = bar.time % 86400;
      if (clock < 9.5 * 3600 || clock >= 16 * 3600) {
        const pre = clock < 9.5 * 3600;
        const color = String(pre ? advanced.preMarket ?? '#495e85' : advanced.postMarket ?? '#896144');
        badges.push({ price: bar.close, color, prefix: pre ? 'Pre' : 'Post' });
        if (advanced.extendedLabels === 'Value and line') lines.push({ price: bar.close, color, style: 'dotted' });
      }
    }
    current.pane.setBadges(badges);
    current.pane.setPriceLines(lines);
  }, [chart, bars, type, timeframe, symbol, extended, appearance.up, advanced, prices, barType, upColor, downColor, countdown]);

  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
      const averages = indicators.flatMap(indicator => {
      const styling = studyLineOptions(indicator);
      const { kma } = indicator;
      if (kma) return kmaSeries(kma, bars, daily, timeframe).map(({ key, line, data }) => ({
        id: `${indicator.id}:${key}`, data,
        options: { color: line.color, lineWidth: indicator.width, lastValueBadge: kma.axisBadges,
          hoverHighlight: line.type !== 'WMA', behindPrice: line.type !== 'WMA' && line.behindPrice, ...styling },
      }));
      if (indicator.kind !== 'sma' && indicator.kind !== 'ema') return [];
      const data = (indicator.kind === 'sma' ? sma : ema)(bars.map(bar => sourcePrice(bar, String(indicator.study?.source ?? 'Close').toLowerCase())), indicator.period).map(value => ({ value }));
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
    const activeRs = new Set(indicators.filter(item => item.rs).map(item => item.id));
    for (const [id, existing] of current.relativeStrength) {
      if (activeRs.has(id)) continue;
      chart.removePane(existing.pane);
      current.relativeStrength.delete(id);
    }
    for (const indicator of indicators) {
      const { id, rs, color, width } = indicator;
      if (!rs) continue;
      let study = current.relativeStrength.get(id);
      if (!study) {
        const pane = chart.addPane({ ratio: 1.25, minHeight: 0.1, marginTop: 0.13, marginBottom: 0.13 });
        study = { pane, line: pane.addSeries('line', { hoverHighlight: true, lastValueBadge: true }),
          first: pane.addSeries('line', { lastValueBadge: true }), second: pane.addSeries('line', { lastValueBadge: true }) };
        current.relativeStrength.set(id, study);
      }
      const benchmark = barsForTimeframe(demoBars(rs.benchmark), timeframe, extended);
      updateRsSeries(study, rs, bars, benchmark, color, width);
      const offset = Math.min(0.35, (rs.offset ?? 30) / Math.max(100, chart.el.clientHeight * 0.2));
      study.pane.setMargins(offset, offset);
      for (const series of [study.line, study.first, study.second]) series.applyOptions(studyLineOptions(indicator));
    }
    const volume = indicators.find(indicator => indicator.kind === 'volume');
    if (!volume) {
      if (current.volumePane) chart.removePane(current.volumePane);
      current.volumePane = undefined;
      return;
    }
    current.volumePane ??= chart.addPane({ ratio: 1, minHeight: 0.1, format: 'volume' });
    const columns = current.volumePane.series[0] ?? current.volumePane.addSeries('columns', { maxColumnWidth: 5 });
    const inputs = volume.study;
    const values = bars.map(bar => bar.volume);
    const up = inputs?.customColors ? String(inputs.up ?? MARKET_POSITIVE) : appearance.up;
    const down = inputs?.customColors ? String(inputs.down ?? MARKET_NEGATIVE) : appearance.down;
    columns.applyOptions(studyLineOptions(volume));
    columns.setData(bars.map((bar, i) => ({
      value: bar.volume,
      color: volume.colorByBar ? (bar.close >= (inputs?.previousClose !== false ? bars[i - 1]?.close ?? bar.open : bar.open) ? up : down) : volume.color,
    })));
    const existing = current.volumePane.series[1];
    if (inputs?.averageOn !== false) {
      const color = String(inputs?.averageColor ?? '#2563eb');
      const average = existing ?? current.volumePane.addSeries('line', { color });
      average.applyOptions({ color, lineWidth: volume.width, ...studyLineOptions(volume) });
      average.setData(sma(values, Number(inputs?.average ?? 20)).map(value => ({ value })));
    } else if (existing) current.volumePane.removeSeries(existing);
  }, [chart, bars, daily, timeframe, extended, indicators, appearance.up, appearance.down]);
  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const active = new Set(indicators.filter(item => technicalDefinition(item.kind)).map(item => item.id));
    for (const [id, study] of current.technical) {
      if (active.has(id)) continue;
      if (study.pane === current.pane) {
        for (const series of study.lines.values()) current.pane.removeSeries(series);
      } else chart.removePane(study.pane);
      current.technical.delete(id);
    }
    const overlays: StudyOutput[] = [];
    const visibleProfiles: typeof indicators = [];
    const profileReadouts = new Map<string, StudyReadout | undefined>();
    const priceFills: ReturnType<typeof resolveStudyFills> = [];
    for (const indicator of indicators) {
      const definition = technicalDefinition(indicator.kind);
      if (!definition) continue;
      let study = current.technical.get(indicator.id);
      if (!study) {
        const pane = definition.placement === 'price' ? current.pane : chart.addPane({
          ratio: 1.15, minHeight: 0.1, format: ['evol', 'obv', 'chaikin'].includes(indicator.kind) ? 'volume' : 'price',
        });
        study = { pane, lines: new Map() };
        current.technical.set(indicator.id, study);
      }
      if (indicator.kind === 'visibleProfile') {
        visibleProfiles.push(indicator);
        study.readout = index => profileReadouts.get(indicator.id)?.(index) ?? [];
        continue;
      }
      const output = calculateTechnical(indicator, bars, timeframe, daily, extended);
      study.readout = output.readout;
      updateStudyLines(study.pane, study.lines, output.lines.map(line => ({
        ...line, options: { ...line.options, ...studyLineOptions(indicator, line.options.lineStyle),
          ...(definition.placement === 'price' && seriesOverlayHasLayer(indicator.kind) && { behindPrice: indicator.behindPrice }) },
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
        const output = calculateTechnical(indicator, bars, timeframe, daily, extended, range);
        profileReadouts.set(indicator.id, output.readout);
        return output;
      });
      current.pane.setPriceBoxes([...priceBoxes, ...rendered.flatMap(output => output.boxes)]);
      current.pane.setSegments([...segments, ...rendered.flatMap(output => output.segments)]);
    };
    refreshProfiles(chart.visibleRange());
    current.price?.setMarkers([...eventMarkers(bars, timeframe, events, shownEventKinds(advanced)),
      ...overlays.flatMap(output => output.markers)]);
    const coloring = overlays.flatMap(output => output.barColors ? [output.barColors] : []);
    if (current.price && (coloring.length || current.hasStudyBarColors)) {
      const data = prices.map((item, index) => ({
        ...item, color: coloring.findLast(colors => colors[index] !== undefined)?.[index] ?? item.color,
      }));
      current.price.setData(data);
      current.hasStudyBarColors = coloring.length > 0;
    }
    if (visibleProfiles.length) return chart.on('range', refreshProfiles);
  }, [chart, bars, daily, indicators, timeframe, extended, prices]);

  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const seriesByStudy = new Map<string, StudySeries>();
    for (const indicator of indicators) {
      const { id, kind } = indicator;
      const rs = current.relativeStrength.get(id);
      const technical = current.technical.get(id);
      if (rs) seriesByStudy.set(id, { series: [rs.line, rs.first, rs.second] });
      else if (technical) seriesByStudy.set(id, { series: [...technical.lines.values()], readout: technical.readout });
      else if (kind === 'volume') seriesByStudy.set(id, { series: [...(current.volumePane?.series ?? [])] });
      else if (kind === 'kma') seriesByStudy.set(id, { series: [...current.averages].filter(([key]) => key.startsWith(id + ':')).map(([, series]) => series) });
      else {
        const series = current.averages.get(id);
        if (series) seriesByStudy.set(id, { series: [series] });
      }
    }
    setStudySeries(seriesByStudy);
  }, [chart, bars, daily, indicators, timeframe, extended, type, appearance.up, appearance.down]);
  return studySeries;
}

function studyLineOptions(indicator: ChartSettings['indicators'][number], defaultStyle: LineStyle = 'solid') {
  const { lineStyle, precision } = indicator.outputs ?? {};
  return {
    lineStyle: lineStyle && lineStyle !== 'default' ? lineStyle : defaultStyle,
    ...(indicator.outputs?.axisBadges !== undefined && { lastValueBadge: indicator.outputs.axisBadges }),
    badgeText: precision !== undefined && precision >= 0 ? (value: number) => value.toFixed(precision) : undefined,
  };
}

function ChartDataLine({ chart, bars, dailyBars, timeframe, appearance, indicators, seriesByStudy, selectedId, staticEnd, open }: {
  chart: Chart | null; bars: ReturnType<typeof demoBars>; dailyBars: ReturnType<typeof demoBars>; timeframe: Timeframe; appearance: Appearance;
  indicators: ChartSettings['indicators']; seriesByStudy: Map<string, StudySeries>;
  selectedId?: string; staticEnd?: number; open: (anchor: HTMLButtonElement, id: string) => void;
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
  const needsAtr = dataBar?.show && dataBar.selected.includes('atrMultiple');
  const dataBarAtr = useMemo(() => needsAtr ? calculateDataBarATR(dailyBars) : [], [dailyBars, needsAtr]);
  const latest = dailyBars.at(-1);
  const dataValues = latest && dataBar?.show && dataBar.selected.length ? dataBarValues(latest, dailyBars.at(-2), dataBarAtr.at(-1)) : null;
  const options = appearance.advanced;
  const fields = [['open', 'Open'], ['high', 'High'], ['low', 'Low'], ['close', 'Close']] as const;
  const shownTime = activeBar && isIntraday(timeframe) && options?.dataDate
    ? displayChartTime(activeBar.time, chartTimezone(options.timezone)) : activeBar?.time;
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
    const inputs = outputs?.hideInputs === false ? Object.entries(indicator.study ?? {})
      .filter(([, value]) => typeof value === 'number' || typeof value === 'string' && !value.startsWith('#'))
      .map(([, value]) => value).join(', ') : '';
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
  return <>
    {dataBar && dataValues && <div className="chart-data-bar" role="group" aria-label="Chart data bar">
      {dataBar.selected.map(id => {
        const style = dataBar.styles?.[id];
        const value = dataValues[id];
        const rule = matchingRule(value, style?.rules);
        const text = !Number.isFinite(value) ? '—' : id === 'volume' || id === 'dollarVolume' ? volumeFormat.format(value) :
          value.toFixed(2) + (id === 'changePct' ? '%' : '');
        return <span key={id} style={{ color: rule?.text ?? style?.text, backgroundColor: rule?.background ?? style?.background }}>
          {style?.label || DATA_POINTS[id].label} <strong>{text}</strong>
        </span>;
      })}
    </div>}
    <div className="chart-data-line">
      {options?.dataSymbol !== false && <span className="chart-panel-source">Simulated data</span>}
      {options?.dataTimeframe !== false && <span>{timeframe}</span>}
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
        <button key={indicator.id} type="button" style={{ color: indicator.color }} aria-haspopup="dialog" aria-label={label}
          aria-expanded={selectedId === indicator.id} data-off-timeframe={!shown || undefined}
          title={shown ? `Edit ${label}` : `${label} is hidden on this timeframe`}
          onClick={event => open(event.currentTarget, indicator.id)}>{label}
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

export default function ChartPanel({ symbol, header, settings, library, update, updateLibrary,
  panelId, syncGroup, syncSettings, setSync, applyToDashboard, size = 'normal', selectSymbol, searchSymbols, company, events, dashboardId, drawingSources, openDrawingSource }: {
  symbol: string | null; header: (controls: ChartHeaderControls) => ReactNode;
  settings: ChartSettings; library: ChartLibrary; update: (patch: (current: ChartSettings) => ChartSettings, symbol?: string) => Promise<boolean>; updateLibrary: Update<ChartLibrary>;
  applyToDashboard?: (section?: ApplySection) => void;
  panelId: string; syncGroup: ChartSyncGroup; syncSettings?: ChartSyncSettings;
  setSync?: (key: ChartSyncKey, enabled: boolean) => void;
  size?: PanelSize;
  selectSymbol?: (symbol: string) => void;
  searchSymbols?: ChartSearchSymbol[];
  company?: ChartCompany;
  events?: ChartEvent[];
  dashboardId: string;
  drawingSources: readonly DrawingSource[];
  openDrawingSource: (source: DrawingSource, key: string) => void;
}) {
  const scaleZoom = size === 'small' ? 0.85 : size === 'large' ? 1.15 : 1;
  const [chart, setChart] = useState<Chart | null>(null);
  const [menu, setMenu] = useState<OpenMenu>();
  const [context, setContext] = useState<ChartContext>();
  const [rangeSelection, setRangeSelection] = useState<{ id: string; first?: number }>();
  const toolbar = useRef<HTMLDivElement>(null);
  const capacity = useShortcutCapacity(toolbar);
  const [searchQuery, setSearchQuery] = useState('');
  const dailyBars = useMemo(() => demoBars(symbol ?? 'DEMO'), [symbol]);
  const availableIndicators = useMemo(() => settings.indicators.filter(indicator => availableIndicator(indicator.kind)), [settings.indicators]);
  const activeIndicators = useMemo(() => availableIndicators.filter(indicator => indicatorVisible(indicator, settings.timeframe)), [availableIndicators, settings.timeframe]);
  const activeSettings = { ...settings, indicators: activeIndicators };
  const extended = settings.appearance.advanced?.session === 'Extended';
  const bars = useMemo(() => barsForTimeframe(dailyBars, settings.timeframe, extended), [dailyBars, settings.timeframe, extended]);
  const studySeries = useChartSeries(chart, activeSettings, bars, dailyBars, symbol ?? 'DEMO', scaleZoom, company, events);
  const range = settings.staticMode ? settings.staticRange : undefined;
  const fixed = useMemo(() => range ? staticViewport(range, bars) : null, [range, bars]);
  const emptyRange = !!range && !fixed;
  useEffect(() => {
    if (chart) chart.viewportLocked = !!settings.staticMode;
  }, [chart, settings.staticMode]);
  useEffect(() => { chart?.setFixedViewport(fixed); }, [chart, fixed]);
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
      return syncGroup.add(panelId, chart, syncSettings);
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
  function choose(action: (current: ChartSettings) => ChartSettings) {
    update(action);
    close(true);
  }
  function addIndicator(kind: IndicatorKind) {
    const defaults = library.indicatorDefaults?.[kind];
    const indicator = defaults ? { ...structuredClone(defaults), kind, id: crypto.randomUUID() } : newIndicator(kind);
    choose(current => kind === 'volume' && current.indicators.some(item => item.kind === kind) ? current :
      { ...current, indicators: [...current.indicators, indicator] });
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
  function saveTemplate(options: ChartTemplateOptions) {
    const template = { ...options, id: crypto.randomUUID(), settings: templateSnapshot() };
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
    void update(current => ({ ...current, ...template.settings, timeframe: template.timeframe ?? current.timeframe }), template.symbol);
    close(true);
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
  function addTimeframe(input: string) {
    const id = parseTimeframe(input);
    if (!id) return false;
    updateLibrary(current => addCustomTimeframe(current, id));
    choose(current => ({ ...current, timeframe: id }));
    return true;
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
  const shortcuts: Shortcut[] = [
    ...actionItems,
    ...library.templates.map(item => ({ key: 'template:' + item.id, label: item.name, short: item.icon || item.name.slice(0, 3).toUpperCase(), activate: () => applyTemplate(item) })),
    ...INDICATORS.map(item => ({ key: 'indicator:' + item.id, label: item.name, short: item.short, activate: () => addIndicator(item.id) })),
    ...CHART_TYPES.map(item => ({ key: 'type:' + item.id, label: item.name, short: item.short, icon: CHART_TYPE_ICONS[item.id], activate: () => choose(current => ({ ...current, type: item.id })) })),
    ...[...TIMEFRAMES, ...(library.customTimeframes ?? []).map(timeframeInfo)].map(item => ({
      key: 'timeframe:' + item.id, label: item.name, short: item.short,
      barShort: item.id.endsWith('m') ? String(timeframeCount(item.id))
        : item.id.endsWith('h') ? String(timeframeCount(item.id) * 60) : undefined,
      activate: () => choose(current => ({ ...current, timeframe: item.id })) })),
    ...drawingShortcuts(setDrawing),
    ...Object.entries(library.drawingTemplates ?? {}).flatMap(([tool, templates]) =>
      (templates ?? []).map(template => ({ key: `drawingTemplate:${tool}:${template.name}`, label: template.name,
        short: template.name.slice(0, 3).toUpperCase(), icon: DRAWING_ICONS[tool as ToolId],
        activate: () => applyDrawingTemplate(tool as ToolId, template) }))),
  ];
  const byKey = new Map(shortcuts.map(item => [item.key, item]));
  const globalFavorites = [...favoritePositions(library)].flatMap(([key, slot]) => {
    const item = byKey.get(key);
    return item ? [{ item, slot }] : [];
  }).sort((a, b) => a.slot - b.slot);
  const nextSlot = globalFavorites.reduce((max, entry) => Math.max(max, entry.slot), -1) + 1;
  const drawingFavorites = drawingFavoriteList.flatMap((key, index) => {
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
  const appearance = settings.appearance;
  const savedNavigation = appearance.advanced?.navigationVisibility;
  const navigationVisibility = savedNavigation === 'Always' || savedNavigation === 'Never'
    ? savedNavigation : CHART_NAVIGATION_VISIBILITY[0];
  return <>
    {header({
      shortcuts: <ChartShortcuts toolbar={toolbar} capacity={capacity} shortcuts={shown} isActive={activeShortcut}
        separators={library.favoriteSeparators ?? []}
        move={(key, slot) => updateLibrary(current => moveChartFavorite(current, key, slot))}
        toggleSeparator={slot => updateLibrary(current => toggleFavoriteSeparator(current, slot))}
        remove={toggleFavorite} />,
      timeControls: settings.staticMode ? <StaticChartControls settings={settings} bars={bars} change={update} /> : undefined,
      open: (kind, anchor) => setMenu({ kind, anchor }),
      actions: headerActions,
    })}
    <div className="grid-panel-content">
      <section className="chart-panel" data-static={settings.staticMode || undefined} data-choosing-range={!!rangeSelection || undefined} data-size={appearance.advanced?.displaySize} data-light={appearance.advanced?.theme === 'Light' || undefined} aria-label="Interactive chart"
        onContextMenu={event => {
          if (!chart || event.target !== chart.el) return;
          const rect = chart.el.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const hit = chart.region((event.clientX - rect.left) * chart.width / rect.width,
            (event.clientY - rect.top) * chart.height / rect.height);
          if (hit.kind === 'none') return;
          const region = hit.kind === 'separator' ? { kind: 'plot' as const, pane: chart.panes[hit.index] } : hit;
          event.preventDefault();
          event.stopPropagation();
          setMenu(undefined);
          setContext({ anchor: chart.el, point: { x: event.clientX, y: event.clientY }, region });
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
        <ChartView className="chart-panel-canvas" options={CHART_OPTIONS} onChart={setChart}
          aria-label={`${symbol ?? 'DEMO'} chart with simulated data`}>
          {chart && !settings.staticMode && navigationVisibility !== 'Never' &&
            <ChartNavigation chart={chart} visibility={navigationVisibility} />}
        </ChartView>
        {emptyRange && <div className="chart-static-empty" role="status">No bars in this range.</div>}
        {!emptyRange && <div className="chart-overlay">
          <ChartDataLine chart={chart} bars={bars} dailyBars={dailyBars} timeframe={settings.timeframe} appearance={appearance}
            indicators={availableIndicators} seriesByStudy={studySeries} selectedId={selectedIndicator?.id}
            staticEnd={fixed && 'to' in fixed ? fixed.to : undefined}
            open={(anchor, id) => toggle('indicator', anchor, id)} />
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
      open={kind => setMenu({ kind: kind === 'tree' ? 'picker' : kind, anchor: context.anchor,
        section: kind === 'tree' ? 'Drawings tree' : undefined })}
      onClose={() => setContext(undefined)} />}
    {menu?.kind === 'picker' && <ChartPicker key={menu.section ?? 'Indicators'} initialSection={menu.section}
      anchor={menu.anchor} shortcuts={shortcuts} library={library}
      toggleFavorite={toggleFavorite} favorited={isFavorite} active={activeShortcut} settings={settings} symbol={symbol} addTimeframe={addTimeframe} deleteTimeframe={deleteTimeframe} openIndicator={openIndicator}
      templates={{ save: saveTemplate, update: (id, options) => updateTemplate(id, item => ({ ...item, ...options })),
        overwrite: id => updateTemplate(id, item => ({ ...item, settings: templateSnapshot() })), remove: removeTemplate, apply: applyTemplate }}
      changeDrawings={drawings => update(current => ({ ...current, drawings: { ...current.drawings, ...drawings } }))}
      cursor={() => setDrawing(null)} tree={{
        sources: drawingSources,
        selected: controller?.selected()[0]?.toSpec(),
        open: (source, key, id) => {
          close();
          if (source.dashboardId === dashboardId && source.chartId === panelId && key === (symbol ? 'symbol:' + symbol : 'demo') && controller?.find(id)) {
            controller.selectIds([id]);
            if (!controller.lockAll && !controller.find(id)?.locked) openEditor(id);
          } else openDrawingSource(source, key);
        },
        manage: () => setMenu({ kind: 'drawingList', anchor: menu.anchor }),
        save: (kind, template, previous) => changeDrawingTemplate(kind, previous, template),
        apply: applyDrawingTemplate,
        remove: (kind, name) => changeDrawingTemplate(kind, name, undefined),
      }} onClose={() => close()} />}
    {menu?.kind === 'search' && selectSymbol && <ChartSymbolSearch anchor={menu.anchor} query={searchQuery} setQuery={setSearchQuery}
      symbols={searchSymbols ?? []} selectSymbol={selectSymbol} onClose={() => close(true)} />}
    {menu?.kind === 'drawingList' && chart && <DrawingList chart={chart} anchor={menu.anchor} close={() => close(true)} edit={id => {
      close();
      openEditor(id);
    }} />}
    {menu?.kind === 'settings' && <ChartSettingsMenu anchor={menu.anchor} settings={settings} change={update}
      applyToDashboard={applyToDashboard} syncSettings={syncSettings} setSync={setSync} onClose={() => close(true)} />}
    {menu && selectedIndicator && <IndicatorMenu key={selectedIndicator.id} anchor={menu.anchor} indicator={selectedIndicator} timeframe={settings.timeframe}
      chooseRange={selectedIndicator.kind === 'fixedProfile' && chart ? () => {
        setRangeSelection({ id: selectedIndicator.id });
        close();
        chart.el.focus({ preventScroll: true });
      } : undefined}
      defaults={library.indicatorDefaults?.[selectedIndicator.kind]}
      onClose={() => close()} change={changes => editIndicator(item => ({ ...item, ...changes }))} replace={value => editIndicator(() => value)}
      save={() => {
        const { id: _, kind, ...value } = selectedIndicator;
        updateLibrary(current => ({ ...current, indicatorDefaults: { ...current.indicatorDefaults, [kind]: value } }));
      }}
      clear={() => updateLibrary(current => {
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
