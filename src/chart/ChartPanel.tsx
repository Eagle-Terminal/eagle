import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ActionMenu, SettingsIcon } from '../ActionMenu.tsx';
import { ema, sma } from './calc/ma.ts';
import { CHART_TYPES, INDICATORS, TIMEFRAMES, indicatorLabel, newIndicator } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, IndicatorKind, TemplateSettings, Timeframe } from './chartSettings.ts';
import { ChartPicker, ChartSettingsMenu, IndicatorMenu, drawingShortcuts } from './ChartMenus.tsx';
import type { Shortcut } from './ChartMenus.tsx';
import { type Chart, type ChartColors, type Pane, type Series, type ToolId } from './engine/index.ts';
import { ChartView } from './engine/react/ChartView.tsx';
import { barsForTimeframe, demoBars } from './demoBars.ts';
import { kmaSeries, updateRsSeries } from './studies.ts';
import type { RsSeries } from './studies.ts';

const THEME: ChartColors = {
  background: '#080808', grid: '#222222', separator: '#202020', separatorAxis: '#202020',
  priceAxisText: '#a2a2a2', sessionBreak: '#303030', timeAxisBackground: '#0b0b0b',
  timeAxisBorder: '#202020', timeAxisText: '#a2a2a2', crosshairLabelBackground: '#303030',
  crosshairTimeText: '#eaeaea',
};
const CHART_OPTIONS = { fontFamily: 'Arial, sans-serif' };
const volumeFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

export type ChartHeaderControls = { afterTitle: ReactNode; beforeOptions: ReactNode };
type Update<T> = (update: (current: T) => T) => void;
type OpenMenu = { kind: 'picker' | 'settings' | 'overflow' | 'indicator'; anchor: HTMLButtonElement; id?: string };
type DrawingText = { id: string; text: string; isNew: boolean };

type ChartSeries = {
  pane: Pane;
  volumePane?: Pane;
  price?: Series;
  averages: Map<string, Series>;
  relativeStrength: Map<string, RsSeries>;
};

function useChartSeries(chart: Chart | null, settings: ChartSettings, bars: ReturnType<typeof demoBars>, daily: ReturnType<typeof demoBars>) {
  const view = useRef<ChartSeries | null>(null);
  const { appearance, type, indicators, timeframe } = settings;

  useEffect(() => {
    if (!chart) return;
    const pane = chart.addPane({ ratio: 4, minHeight: 0.3, marginTop: 0.14 });
    view.current = { pane, averages: new Map(), relativeStrength: new Map() };
    return () => {
      if (view.current?.volumePane) chart.removePane(view.current.volumePane);
      for (const study of view.current?.relativeStrength.values() ?? []) chart.removePane(study.pane);
      chart.removePane(pane);
      view.current = null;
    };
  }, [chart]);

  useEffect(() => {
    if (!chart) return;
    chart.setTimes(bars.map(bar => bar.time));
    chart.setBarSource(index => bars[index] ?? null);
    chart.resetView();
  }, [chart, bars]);

  useEffect(() => {
    if (!chart) return;
    chart.setTheme({ ...THEME, background: appearance.background });
    chart.setGrid(appearance.grid ? 'grid' : 'none');
    chart.setCrosshairStyle({ mode: appearance.crosshair ? 'normal' : 'hidden' });
    view.current?.pane.setMode(appearance.scale);
  }, [chart, appearance.background, appearance.crosshair, appearance.grid, appearance.scale]);

  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const priceOptions = { upColor: appearance.up, downColor: appearance.down, color: appearance.up };
    if (current.price?.type !== type) {
      if (current.price) current.pane.removeSeries(current.price);
      current.price = current.pane.addSeries(type, priceOptions, 0);
    } else current.price.applyOptions(priceOptions);
    current.price.setData(type === 'line' ? bars.map(bar => ({ value: bar.close })) : bars);
    chart.drawings.hlcMagnet = type === 'classicHlc' || type === 'hlc';
  }, [chart, bars, type, appearance.up, appearance.down]);

  useEffect(() => {
    const current = view.current;
    if (!chart || !current) return;
    const closes = bars.map(bar => bar.close);
    const averages = indicators.flatMap(indicator => {
      const { kma } = indicator;
      if (kma) return kmaSeries(kma, bars, daily, timeframe).map(({ key, line, data }) => ({
        id: `${indicator.id}:${key}`, data,
        options: { color: line.color, lineWidth: indicator.width, lastValueBadge: kma.axisBadges,
          hoverHighlight: line.type !== 'WMA', behindPrice: line.type !== 'WMA' && line.behindPrice },
      }));
      if (indicator.kind !== 'sma' && indicator.kind !== 'ema') return [];
      const data = (indicator.kind === 'sma' ? sma : ema)(closes, indicator.period).map(value => ({ value }));
      return [{ id: indicator.id, data, options: { color: indicator.color, lineWidth: indicator.width,
        lastValueBadge: false, hoverHighlight: true, behindPrice: indicator.behindPrice } }];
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
    for (const { id, rs, color, width } of indicators) {
      if (!rs) continue;
      let study = current.relativeStrength.get(id);
      if (!study) {
        const pane = chart.addPane({ ratio: 1.25, minHeight: 0.1, marginTop: 0.13, marginBottom: 0.13 });
        study = { pane, line: pane.addSeries('line', { hoverHighlight: true, lastValueBadge: true }),
          first: pane.addSeries('line', { lastValueBadge: true }), second: pane.addSeries('line', { lastValueBadge: true }) };
        current.relativeStrength.set(id, study);
      }
      const benchmark = barsForTimeframe(demoBars(rs.benchmark), timeframe);
      updateRsSeries(study, rs, bars, benchmark, color, width);
    }
    const volume = indicators.find(indicator => indicator.kind === 'volume');
    if (!volume) {
      if (current.volumePane) chart.removePane(current.volumePane);
      current.volumePane = undefined;
      return;
    }
    current.volumePane ??= chart.addPane({ ratio: 1, minHeight: 0.1, format: 'volume' });
    const columns = current.volumePane.series[0] ?? current.volumePane.addSeries('columns', { maxColumnWidth: 5 });
    columns.setData(bars.map(bar => ({
      value: bar.volume,
      color: volume.colorByBar ? (bar.close >= bar.open ? appearance.up : appearance.down) : volume.color,
    })));
  }, [chart, bars, daily, timeframe, indicators, appearance.up, appearance.down]);
}

function useShortcutCapacity(clock: RefObject<HTMLButtonElement | null>) {
  const [capacity, setCapacity] = useState(0);
  useLayoutEffect(() => {
    const header = clock.current?.closest('header');
    if (!header) return;
    const resize = () => setCapacity(Math.max(0, Math.floor((header.getBoundingClientRect().width - 166) / 26)));
    const Observer = header.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) { resize(); return; }
    const observer = new Observer(resize);
    observer.observe(header);
    resize();
    return () => observer.disconnect();
  }, [clock]);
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

function ChartDataLine({ chart, bars, timeframe, appearance }: {
  chart: Chart | null; bars: ReturnType<typeof demoBars>; timeframe: Timeframe; appearance: Appearance;
}) {
  const [index, setIndex] = useState<number | null>(null);
  useEffect(() => {
    setIndex(null);
    return chart?.on('crosshair', event => setIndex(event.index));
  }, [chart, bars]);
  const activeBar = bars[index ?? -1] ?? bars.at(-1);
  return <div className="chart-data-line">
    <span className="chart-panel-source">Simulated data</span>
    <span>{timeframe}</span>
    {activeBar && appearance.showOhlc && (['open', 'high', 'low', 'close'] as const).map(field =>
      <span key={field}>{field[0].toUpperCase()} {activeBar[field].toFixed(2)}</span>)}
    {activeBar && appearance.showVolume && <span>Vol {volumeFormat.format(activeBar.volume)}</span>}
  </div>;
}

export default function ChartPanel({ symbol, header, settings, library, update, updateLibrary }: {
  symbol: string | null; header: (controls: ChartHeaderControls) => ReactNode;
  settings: ChartSettings; library: ChartLibrary; update: Update<ChartSettings>; updateLibrary: Update<ChartLibrary>;
}) {
  const [chart, setChart] = useState<Chart | null>(null);
  const [menu, setMenu] = useState<OpenMenu>();
  const [tool, setTool] = useState<ToolId | null>(null);
  const [drawingText, setDrawingText] = useState<DrawingText>();
  const clock = useRef<HTMLButtonElement>(null);
  const capacity = useShortcutCapacity(clock);
  const dailyBars = useMemo(() => demoBars(symbol ?? 'DEMO'), [symbol]);
  const bars = useMemo(() => barsForTimeframe(dailyBars, settings.timeframe), [dailyBars, settings.timeframe]);
  useChartSeries(chart, settings, bars, dailyBars);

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
  ];
  const drawings = drawingShortcuts(setDrawing);
  const byKey = new Map([...shortcuts, ...drawings].map(item => [item.key, item]));
  const favorites = library.favorites.flatMap(key => byKey.get(key) ?? []);
  const shown = favorites.slice(0, favorites.length > capacity ? Math.max(0, capacity - 1) : capacity);
  const overflow = favorites.slice(shown.length);
  const favoriteButton = (item: Shortcut) => <button key={item.key} type="button" className="chart-head-button chart-shortcut"
    title={item.label} aria-label={item.label}
    aria-pressed={item.key.startsWith('drawing:') ? item.key === 'drawing:' + tool :
      item.key.startsWith('type:') ? item.key === 'type:' + settings.type :
      item.key.startsWith('timeframe:') ? item.key === 'timeframe:' + settings.timeframe : undefined}
    onClick={item.activate}>{item.short}</button>;

  const selectedIndicator = menu?.kind === 'indicator' ? settings.indicators.find(item => item.id === menu.id) : undefined;
  const appearance = settings.appearance;
  return <>
    {header({
      afterTitle: <>
        <button ref={clock} type="button" className="chart-head-button" aria-label="Open chart tools" title="Chart tools"
          aria-haspopup="dialog" aria-expanded={menu?.kind === 'picker'} onClick={event => toggle('picker', event.currentTarget)}>
          <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 6v4l3 2" /></svg>
        </button>
        {shown.filter(item => !item.key.startsWith('drawing:')).map(favoriteButton)}
      </>,
      beforeOptions: <>
        {overflow.length > 0 && <button type="button" className="chart-head-button" aria-label="More chart shortcuts" title="More chart shortcuts"
          aria-haspopup="menu" aria-expanded={menu?.kind === 'overflow'} onClick={event => toggle('overflow', event.currentTarget)}>»</button>}
        {shown.filter(item => item.key.startsWith('drawing:')).map(favoriteButton)}
        <button type="button" className="chart-head-button" aria-label="Chart settings" title="Chart settings"
          aria-haspopup="dialog" aria-expanded={menu?.kind === 'settings'} onClick={event => toggle('settings', event.currentTarget)}>
          <SettingsIcon />
        </button>
      </>,
    })}
    <div className="grid-panel-content">
      <section className="chart-panel" aria-label="Interactive chart">
        <ChartView className="chart-panel-canvas" options={CHART_OPTIONS} onChart={setChart}
          aria-label={`${symbol ?? 'DEMO'} chart with simulated data`} />
        <div className="chart-overlay">
          <ChartDataLine chart={chart} bars={bars} timeframe={settings.timeframe} appearance={appearance} />
          {appearance.showLegend && <div className="chart-panel-legend" aria-label="Indicators">
            {settings.indicators.map(indicator =>
              <button key={indicator.id} type="button" style={{ color: indicator.color }} aria-haspopup="dialog"
                aria-expanded={selectedIndicator?.id === indicator.id} title={`Edit ${indicatorLabel(indicator)}`}
                onClick={event => toggle('indicator', event.currentTarget, indicator.id)}>{indicatorLabel(indicator)}</button>)}
          </div>}
        </div>
      </section>
    </div>
    {menu?.kind === 'picker' && <ChartPicker anchor={menu.anchor} shortcuts={shortcuts} library={library}
      toggleFavorite={toggleFavorite} saveTemplate={saveTemplate} onClose={() => close()} />}
    {menu?.kind === 'settings' && <ChartSettingsMenu anchor={menu.anchor} settings={settings} change={update} drawings={drawings}
      library={library} toggleFavorite={toggleFavorite} cursor={() => setDrawing(null)} onClose={() => close()} />}
    {menu?.kind === 'overflow' && <ActionMenu anchor={menu.anchor} label="More chart shortcuts" alignEnd onClose={() => close()}>
      {overflow.map(item => <button key={item.key} type="button" role="menuitem" onClick={item.activate}>{item.label}</button>)}
    </ActionMenu>}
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
