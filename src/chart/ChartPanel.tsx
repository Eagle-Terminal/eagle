import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { defaultDataBox } from './chartAppearance.ts';
import { sourcePrice } from './calc/indicators.ts';
import { ema, sma } from './calc/ma.ts';
import { CHART_TYPES, INDICATORS, TIMEFRAMES, availableIndicator, indicatorLabel, newIndicator } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, IndicatorKind, TemplateSettings, Timeframe } from './chartSettings.ts';
import { ChartPicker, ChartSettingsMenu, IndicatorMenu, drawingShortcuts } from './ChartMenus.tsx';
import type { Shortcut } from './ChartMenus.tsx';
import { LIGHT_THEME_COLORS, type Chart, type Badge, type ChartColors, type CrosshairStyle, type GridMode, type IndicatorLabelMode, type LineStyle, type Pane, type PriceLine, type Series, type ToolId } from './engine/index.ts';
import { ChartView } from './engine/react/ChartView.tsx';
import { barsForTimeframe, demoBars, displayChartTime, extendedSessionBands } from './demoBars.ts';
import { kmaSeries, updateRsSeries } from './studies.ts';
import type { RsSeries } from './studies.ts';
import { technicalDefinition } from './technicalCatalog.ts';
import { calculateTechnical, resolveStudyFills, updateStudyLines } from './technicalStudies.ts';
import type { StudyOutput } from './technicalStudies.ts';

const THEME: ChartColors = {
  background: '#080808', grid: '#222222', separator: '#202020', separatorAxis: '#202020',
  priceAxisText: '#a2a2a2', sessionBreak: '#303030', timeAxisBackground: '#0b0b0b',
  timeAxisBorder: '#202020', timeAxisText: '#a2a2a2', crosshairLabelBackground: '#303030',
  crosshairTimeText: '#eaeaea',
};
const translucency = (color: string, percent: number) => color + Math.round(255 * percent / 100).toString(16).padStart(2, '0');
const CHART_OPTIONS = { fontFamily: 'Arial, sans-serif' };
const volumeFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

export type ChartHeaderControls = {
  shortcuts: ReactNode;
  additionalShortcuts: Shortcut[];
  open: (menu: 'picker' | 'settings', anchor: HTMLButtonElement) => void;
};
type Update<T> = (update: (current: T) => T) => void;
type OpenMenu = { kind: 'picker' | 'settings' | 'indicator'; anchor: HTMLButtonElement; id?: string };
type DrawingText = { id: string; text: string; isNew: boolean };

type ChartSeries = {
  pane: Pane;
  volumePane?: Pane;
  price?: Series;
  hasStudyBarColors?: boolean;
  averages: Map<string, Series>;
  relativeStrength: Map<string, RsSeries>;
  technical: Map<string, { pane: Pane; lines: Map<string, Series> }>;
};

function useChartSeries(chart: Chart | null, settings: ChartSettings, bars: ReturnType<typeof demoBars>, daily: ReturnType<typeof demoBars>, symbol: string) {
  const view = useRef<ChartSeries | null>(null);
  const { appearance, type, indicators, timeframe } = settings;
  const advanced = appearance.advanced;
  const extended = advanced?.session === 'Extended';
  const [studySeries, setStudySeries] = useState(new Map<string, Series[]>());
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
      calendar: advanced?.gridMode === 'calendar' ? {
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
      fontSize: Number(advanced?.scaleFont ?? 11), textColor: advanced?.scaleColor as string | undefined,
      indicatorLabels: advanced?.indicatorLabels as IndicatorLabelMode | undefined, allowOverlap: advanced?.allowOverlap === true,
    });
    chart.setWatermark(advanced?.watermark ? {
      lines: [{ text: 'Simulated data', weight: 600, size: Number(advanced.watermarkSize ?? 26) }],
      color: String(advanced.watermarkColor ?? '#858585'), alignment: (advanced.watermarkAlign ?? 'center') as 'left' | 'center' | 'right',
      x: Number(advanced.watermarkX ?? 50), y: Number(advanced.watermarkY ?? 38),
    } : null);
    const pane = view.current?.pane;
    pane?.setMode(appearance.scale);
    pane?.setMargins(Number(advanced?.topMargin ?? 14) / 100, Number(advanced?.bottomMargin ?? 10) / 100);
  }, [chart, appearance.background, appearance.crosshair, appearance.grid, appearance.scale, advanced]);

  useEffect(() => {
    if (!chart) return;
    chart.setSessionBreaks(timeframe === '5m' && advanced?.sessionBreaks === true);
    chart.setBands(timeframe === '5m' && extended && advanced?.shadeExtended !== false ? extendedSessionBands(
      bars, String(advanced?.preMarket ?? '#495e85') + '45', String(advanced?.postMarket ?? '#896144') + '45',
    ) : []);
  }, [chart, bars, timeframe, extended, advanced?.sessionBreaks, advanced?.shadeExtended, advanced?.preMarket, advanced?.postMarket]);

  useEffect(() => {
    if (!chart) return;
    const zone = String(advanced?.timezone ?? 'America/New_York');
    const cache = new Map<number, number>();
    const displayTime = zone === 'America/New_York' ? undefined : (time: number) => {
      const known = cache.get(time);
      if (known !== undefined) return known;
      const translated = displayChartTime(time, zone);
      if (cache.size >= 4096) cache.clear();
      cache.set(time, translated);
      return translated;
    };
    chart.setTimeLanguage({ displayTime, clock24: advanced?.hourFormat === '24h' });
  }, [chart, bars, advanced?.timezone, advanced?.hourFormat]);

  useEffect(() => {
    chart?.setRightMargin(Number(advanced?.rightMargin ?? 3));
  }, [chart, advanced?.rightMargin]);

  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const priceOptions = { upColor: appearance.up, downColor: appearance.down, color: appearance.up,
      previousClose: advanced?.previousClose === true, bodyVisible: advanced?.body !== false,
      borderVisible: advanced?.border !== false, wickVisible: advanced?.wick !== false,
      borderUpColor: (advanced?.borderUp as string | undefined) ?? null,
      borderDownColor: (advanced?.borderDown as string | undefined) ?? null,
      wickUpColor: (advanced?.wickUp as string | undefined) ?? null,
      wickDownColor: (advanced?.wickDown as string | undefined) ?? null };
    if (current.price?.type !== type) {
      if (current.price) current.pane.removeSeries(current.price);
      current.price = current.pane.addSeries(type, priceOptions, 0);
    } else current.price.applyOptions(priceOptions);
    if (!current.hasStudyBarColors || current.price.data.length !== bars.length) {
      current.price.setData(type === 'line' ? bars.map(bar => ({ value: bar.close })) : bars);
    }
    chart.drawings.hlcMagnet = type === 'classicHlc' || type === 'hlc';
    const bar = bars.at(-1), previous = bars.at(-2);
    const direction = bar && bar.close >= (advanced?.previousClose ? previous?.close ?? bar.open : bar.open) ? appearance.up : appearance.down;
    const color = advanced?.customSymbolColor ? String(advanced.symbolColor ?? '#858585') : direction;
    const badges: Badge[] = [];
    const lines: PriceLine[] = [];
    if (bar && (advanced?.symbolValue || advanced?.symbolName)) badges.push({ price: bar.close, color,
      prefix: advanced.symbolName ? symbol : undefined, prefixOnly: !advanced.symbolValue });
    if (bar && advanced?.symbolLine) lines.push({ price: bar.close, color,
      style: (advanced.symbolStyle ?? 'dotted') as LineStyle, width: Number(advanced.symbolWidth ?? 1) });
    if (bar && timeframe === '5m' && extended && advanced?.extendedLabels && advanced.extendedLabels !== 'Off') {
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
  }, [chart, bars, type, timeframe, symbol, extended, appearance.up, appearance.down, advanced]);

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
    const up = inputs?.customColors ? String(inputs.up ?? '#22c55e') : appearance.up;
    const down = inputs?.customColors ? String(inputs.down ?? '#ef4444') : appearance.down;
    columns.applyOptions(studyLineOptions(volume));
    columns.setData(bars.map((bar, i) => ({
      value: bar.volume,
      color: volume.colorByBar ? (bar.close >= (inputs?.previousClose ? bars[i - 1]?.close ?? bar.open : bar.open) ? up : down) : volume.color,
    })));
    const existing = current.volumePane.series[1];
    if (inputs?.averageOn) {
      const color = String(inputs.averageColor ?? '#2563eb');
      const average = existing ?? current.volumePane.addSeries('line', { color });
      average.applyOptions({ color, lineWidth: volume.width, ...studyLineOptions(volume) });
      average.setData(sma(values, Number(inputs.average ?? 20)).map(value => ({ value })));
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
    const priceFills: ReturnType<typeof resolveStudyFills> = [];
    for (const indicator of indicators) {
      const definition = technicalDefinition(indicator.kind);
      if (!definition) continue;
      let study = current.technical.get(indicator.id);
      if (!study) {
        const pane = definition.placement === 'price' ? current.pane : chart.addPane({
          ratio: 1.15, minHeight: 0.1, format: indicator.kind === 'evol' ? 'volume' : 'price',
        });
        study = { pane, lines: new Map() };
        current.technical.set(indicator.id, study);
      }
      const output = calculateTechnical(indicator, bars, timeframe, daily, extended);
      updateStudyLines(study.pane, study.lines, output.lines.map(line => ({
        ...line, options: { ...line.options, ...studyLineOptions(indicator, line.options.lineStyle) },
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
    current.pane.setPriceBoxes(overlays.flatMap(output => output.boxes));
    current.pane.setTables(overlays.flatMap(output => output.tables));
    current.pane.setTexts(overlays.flatMap(output => output.texts));
    current.pane.setSegments(overlays.flatMap(output => output.segments));
    current.price?.setMarkers(overlays.flatMap(output => output.markers));
    const coloring = overlays.flatMap(output => output.barColors ? [output.barColors] : []);
    if (current.price && (coloring.length || current.hasStudyBarColors)) {
      const data = (type === 'line' ? bars.map(bar => ({ value: bar.close })) : bars).map((item, index) => ({
        ...item, color: coloring.findLast(colors => colors[index] !== undefined)?.[index],
      }));
      current.price.setData(data);
      current.hasStudyBarColors = coloring.length > 0;
    }
  }, [chart, bars, daily, indicators, timeframe, extended, type]);

  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const seriesByStudy = new Map<string, Series[]>();
    for (const indicator of indicators) {
      const { id, kind } = indicator;
      const rs = current.relativeStrength.get(id);
      const technical = current.technical.get(id);
      if (rs) seriesByStudy.set(id, [rs.line, rs.first, rs.second]);
      else if (technical) seriesByStudy.set(id, [...technical.lines.values()]);
      else if (kind === 'volume') seriesByStudy.set(id, [...(current.volumePane?.series ?? [])]);
      else if (kind === 'kma') seriesByStudy.set(id, [...current.averages].filter(([key]) => key.startsWith(id + ':')).map(([, series]) => series));
      else {
        const series = current.averages.get(id);
        if (series) seriesByStudy.set(id, [series]);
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
    badgeText: precision !== undefined && precision >= 0 ? (value: number) => value.toFixed(precision) : undefined,
  };
}

function useShortcutCapacity(toolbar: RefObject<HTMLDivElement | null>) {
  const [capacity, setCapacity] = useState(0);
  useLayoutEffect(() => {
    const element = toolbar.current;
    if (!element) return;
    const resize = () => setCapacity(Math.max(0, Math.floor(element.clientWidth / 27)));
    const Observer = element.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) { resize(); return; }
    const observer = new Observer(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [toolbar]);
  return capacity;
}

function TextDialog({ drawing, onSave, onClose }: { drawing: DrawingText; onSave: (text: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(drawing.text);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
    else if (dialog) dialog.open = true;
  }, []);
  return <dialog ref={ref} className="panel-settings" aria-label="Drawing text" onCancel={event => { event.preventDefault(); onClose(); }}>
    <form className="create-form chart-text-form" onSubmit={event => { event.preventDefault(); onSave(value); }}>
      <label>Drawing text<textarea autoFocus value={value} onChange={event => setValue(event.target.value)} /></label>
      <button type="submit" className="create-submit">Save</button>
      <button type="button" className="create-submit" onClick={onClose}>Cancel</button>
    </form>
  </dialog>;
}

function ChartDataLine({ chart, bars, timeframe, appearance, indicators, seriesByStudy, selectedId, open }: {
  chart: Chart | null; bars: ReturnType<typeof demoBars>; timeframe: Timeframe; appearance: Appearance;
  indicators: ChartSettings['indicators']; seriesByStudy: Map<string, Series[]>;
  selectedId?: string; open: (anchor: HTMLButtonElement, id: string) => void;
}) {
  const [index, setIndex] = useState<number | null>(null);
  useEffect(() => {
    setIndex(null);
    return chart?.on('crosshair', event => setIndex(event.index));
  }, [chart, bars]);
  const current = index !== null && bars[index] ? index : bars.length - 1;
  const activeBar = bars[current], previous = bars[current - 1];
  const options = appearance.advanced;
  const fields = [['open', 'Open'], ['high', 'High'], ['low', 'Low'], ['close', 'Close']] as const;
  const shownTime = activeBar && timeframe === '5m' && options?.dataDate
    ? displayChartTime(activeBar.time, String(options.timezone ?? 'America/New_York')) : activeBar?.time;
  const change = activeBar && previous ? activeBar.close - previous.close : undefined;
  const studies = indicators.map(indicator => {
    const { outputs } = indicator;
    const label = indicatorLabel(indicator);
    const series = outputs?.legendValues || outputs?.dataBox ? seriesByStudy.get(indicator.id) ?? [] : [];
    const readout = series.filter(item => item.options.visible).map(item => item.valueAt(current)).filter(Number.isFinite)
      .map(value => outputs?.precision !== undefined && outputs.precision >= 0 ? value.toFixed(outputs.precision) :
        indicator.kind === 'volume' || indicator.kind === 'evol' ? volumeFormat.format(value) : value.toFixed(2)).join(' / ');
    const inputs = outputs?.hideInputs === false ? Object.entries(indicator.study ?? {})
      .filter(([, value]) => typeof value === 'number' || typeof value === 'string' && !value.startsWith('#'))
      .map(([, value]) => value).join(', ') : '';
    return { indicator, label, readout, inputs };
  });
  const studyData = studies.filter(item => item.indicator.outputs?.dataBox && item.readout);
  const showDataBox = options?.dataBox === true && index !== null && bars[index];
  const dataBox = showDataBox && (appearance.dataBox ?? defaultDataBox()).filter(item => item.show);
  const values = {
    Open: activeBar?.open.toFixed(2), High: activeBar?.high.toFixed(2), Low: activeBar?.low.toFixed(2),
    Close: activeBar?.close.toFixed(2), Volume: activeBar && volumeFormat.format(activeBar.volume),
    Change: change?.toFixed(2), 'Change %': change !== undefined && previous.close !== 0 ? (change / previous.close * 100).toFixed(2) + '%' : undefined,
  };
  return <>
    <div className="chart-data-line">
      {options?.dataSymbol !== false && <span className="chart-panel-source">Simulated data</span>}
      {options?.dataTimeframe !== false && <span>{timeframe}</span>}
      {shownTime !== undefined && options?.dataDate && <span>{new Date(shownTime * 1000).toISOString().slice(0, timeframe === '5m' ? 16 : 10).replace('T', ' ')}</span>}
      {activeBar && fields.map(([field, name]) => (options?.['data' + name] ?? appearance.showOhlc) &&
        <span key={field}>{name[0]} {activeBar[field].toFixed(2)}</span>)}
      {activeBar && (options?.dataVolume ?? appearance.showVolume) && <span>Vol {volumeFormat.format(activeBar.volume)}</span>}
      {activeBar && options?.dataDollarVolume && <span>$Vol {volumeFormat.format(activeBar.close * activeBar.volume)}</span>}
      {change !== undefined && options?.dataChange && <span>Chg {change.toFixed(2)}</span>}
      {change !== undefined && previous.close !== 0 && options?.dataChangePct && <span>Chg {(100 * change / previous.close).toFixed(2)}%</span>}
    </div>
    {appearance.showLegend && <div className="chart-panel-legend" aria-label="Indicators">
      {studies.map(({ indicator, label, readout, inputs }) =>
        <button key={indicator.id} type="button" style={{ color: indicator.color }} aria-haspopup="dialog" aria-label={label}
          aria-expanded={selectedId === indicator.id} title={`Edit ${label}`}
          onClick={event => open(event.currentTarget, indicator.id)}>{label}
          {inputs && <span> ({inputs})</span>}
          {indicator.outputs?.legendValues && readout && <span> {readout}</span>}
        </button>)}
    </div>}
    {dataBox && (dataBox.length > 0 || studyData.length > 0) && <dl className="chart-data-box" aria-label="Candle data">
      {dataBox.map(({ field }) => <div key={field}><dt>{field}</dt><dd>{values[field] ?? '-'}</dd></div>)}
      {studyData.map(({ indicator, label, readout }) => <div key={indicator.id}><dt>{label}</dt><dd>{readout}</dd></div>)}
    </dl>}
  </>;
}

export default function ChartPanel({ symbol, header, settings, library, update, updateLibrary }: {
  symbol: string | null; header: (controls: ChartHeaderControls) => ReactNode;
  settings: ChartSettings; library: ChartLibrary; update: Update<ChartSettings>; updateLibrary: Update<ChartLibrary>;
}) {
  const [chart, setChart] = useState<Chart | null>(null);
  const [menu, setMenu] = useState<OpenMenu>();
  const [tool, setTool] = useState<ToolId | null>(null);
  const [drawingText, setDrawingText] = useState<DrawingText>();
  const toolbar = useRef<HTMLDivElement>(null);
  const capacity = useShortcutCapacity(toolbar);
  const dailyBars = useMemo(() => demoBars(symbol ?? 'DEMO'), [symbol]);
  const activeSettings = useMemo(() => ({
    ...settings, indicators: settings.indicators.filter(indicator => availableIndicator(indicator.kind)),
  }), [settings]);
  const extended = settings.appearance.advanced?.session === 'Extended';
  const bars = useMemo(() => barsForTimeframe(dailyBars, settings.timeframe, extended), [dailyBars, settings.timeframe, extended]);
  const studySeries = useChartSeries(chart, activeSettings, bars, dailyBars, symbol ?? 'DEMO');

  useEffect(() => {
    if (!chart) return;
    const stopDrawing = chart.drawings.on(event => {
      if (event.type === 'tool') setTool(event.tool);
      if (event.type === 'editText') setDrawingText({ id: event.drawing.id, text: event.drawing.text, isNew: event.isNew });
    });
    return stopDrawing;
  }, [chart]);
  useEffect(() => {
    chart?.drawings.setTool(null);
    chart?.drawings.load([]);
    setDrawingText(undefined);
  }, [chart, symbol]);
  useEffect(() => { chart?.drawings.setFlags(settings.drawings); }, [chart, settings.drawings]);
  useEffect(() => { chart?.drawings.setTimeframe(settings.timeframe); }, [chart, settings.timeframe]);

  function close(restoreFocus = false) {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }
  function toggle(kind: OpenMenu['kind'], anchor: HTMLButtonElement, id?: string) {
    setMenu(current => current?.anchor === anchor ? undefined : { kind, anchor, id });
  }
  function toggleFavorite(key: string) {
    updateLibrary(current => ({
      ...current, favorites: current.favorites.includes(key) ? current.favorites.filter(item => item !== key) : [...current.favorites, key],
    }));
  }
  function choose(action: (current: ChartSettings) => ChartSettings) {
    update(action);
    close(true);
  }
  function addIndicator(kind: IndicatorKind) {
    const indicator = newIndicator(kind);
    choose(current => kind === 'volume' && current.indicators.some(item => item.kind === kind) ? current :
      { ...current, indicators: [...current.indicators, indicator] });
  }
  function setDrawing(next: ToolId | null) {
    close();
    if (!chart) return;
    chart.drawings.setTool(chart.drawings.tool === next ? null : next);
    chart.el.focus({ preventScroll: true });
  }
  function saveTemplate(name: string) {
    const { type, indicators, appearance } = settings;
    const template = { id: crypto.randomUUID(), name, settings: { type, indicators, appearance } satisfies TemplateSettings };
    updateLibrary(current => current.templates.some(item => item.name.toLowerCase() === name.toLowerCase()) ? current :
      { ...current, templates: [...current.templates, template] });
  }

  const shortcuts: Shortcut[] = [
    ...library.templates.map(item => ({ key: 'template:' + item.id, label: item.name, short: item.name.slice(0, 3).toUpperCase(), activate: () => choose(current => ({ ...current, ...item.settings })) })),
    ...INDICATORS.map(item => ({ key: 'indicator:' + item.id, label: item.name, short: item.short, activate: () => addIndicator(item.id) })),
    ...CHART_TYPES.map(item => ({ key: 'type:' + item.id, label: item.name, short: item.short, activate: () => choose(current => ({ ...current, type: item.id })) })),
    ...TIMEFRAMES.map(item => ({ key: 'timeframe:' + item.id, label: item.name, short: item.id, activate: () => choose(current => ({ ...current, timeframe: item.id })) })),
    ...drawingShortcuts(setDrawing),
  ];
  const byKey = new Map(shortcuts.map(item => [item.key, item]));
  const favorites = library.favorites.flatMap(key => byKey.get(key) ?? []);
  const shown = favorites.slice(0, capacity);
  const overflow = favorites.slice(shown.length);
  const favoriteButton = (item: Shortcut) => <button key={item.key} type="button" className="chart-head-button chart-shortcut"
    title={item.label} aria-label={item.label}
    aria-pressed={item.key.startsWith('drawing:') ? item.key === 'drawing:' + tool :
      item.key.startsWith('type:') ? item.key === 'type:' + settings.type :
      item.key.startsWith('timeframe:') ? item.key === 'timeframe:' + settings.timeframe : undefined}
    onClick={item.activate}>{item.short}</button>;

  const selectedIndicator = menu?.kind === 'indicator' ? activeSettings.indicators.find(item => item.id === menu.id) : undefined;
  const appearance = settings.appearance;
  return <>
    {header({
      shortcuts: <div className="chart-shortcuts" ref={toolbar}>{shown.map(favoriteButton)}</div>,
      additionalShortcuts: overflow,
      open: (kind, anchor) => setMenu({ kind, anchor }),
    })}
    <div className="grid-panel-content">
      <section className="chart-panel" data-size={appearance.advanced?.displaySize} data-light={appearance.advanced?.theme === 'Light' || undefined} aria-label="Interactive chart">
        <ChartView className="chart-panel-canvas" options={CHART_OPTIONS} onChart={setChart}
          aria-label={`${symbol ?? 'DEMO'} chart with simulated data`} />
        <div className="chart-overlay">
          <ChartDataLine chart={chart} bars={bars} timeframe={settings.timeframe} appearance={appearance}
            indicators={activeSettings.indicators} seriesByStudy={studySeries} selectedId={selectedIndicator?.id}
            open={(anchor, id) => toggle('indicator', anchor, id)} />
        </div>
      </section>
    </div>
    {menu?.kind === 'picker' && <ChartPicker anchor={menu.anchor} shortcuts={shortcuts} library={library}
      toggleFavorite={toggleFavorite} saveTemplate={saveTemplate} settings={settings.drawings}
      changeDrawings={drawings => update(current => ({ ...current, drawings: { ...current.drawings, ...drawings } }))}
      cursor={() => setDrawing(null)} onClose={() => close()} />}
    {menu?.kind === 'settings' && <ChartSettingsMenu anchor={menu.anchor} settings={settings} change={update} onClose={() => close()} />}
    {menu && selectedIndicator && <IndicatorMenu anchor={menu.anchor} indicator={selectedIndicator} onClose={() => close()}
      change={changes => update(current => ({
        ...current, indicators: current.indicators.map(item => item.id === selectedIndicator.id ? { ...item, ...changes } : item),
      }))} remove={() => {
        update(current => ({ ...current, indicators: current.indicators.filter(item => item.id !== selectedIndicator.id) }));
        close();
      }} />}
    {drawingText && <TextDialog key={drawingText.id} drawing={drawingText} onSave={text => {
      if (text.trim()) chart?.drawings.update([drawingText.id], drawing => { drawing.text = text; });
      else if (drawingText.isNew) chart?.drawings.remove([drawingText.id]);
      setDrawingText(undefined);
      chart?.el.focus({ preventScroll: true });
    }} onClose={() => {
      if (drawingText.isNew) chart?.drawings.remove([drawingText.id]);
      setDrawingText(undefined);
      chart?.el.focus({ preventScroll: true });
    }} />}
  </>;
}
