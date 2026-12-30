import { cloneElement, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { paintPriceBars } from '../chart/priceSeries.ts';
import { PreviewSettings } from './PreviewSettings.tsx';
import { Switch } from '../chart/StudyFields.tsx';
import { ChartView } from '../chart/engine/react/ChartView.tsx';
import type { Chart } from '../chart/engine/chart.ts';
import { LIGHT_THEME_COLORS } from '../chart/engine/theme.ts';
import { SymbolOptions } from './SymbolOptions.tsx';
import { PreviewMarket } from './previewMarket.ts';
import { setParameter, type Parameter } from './pine.ts';
import { builderPinePlan } from '../chart/builderPinePlan.ts';
import { builderLines } from '../chart/builderPlot.ts';
import type { BuilderPineMarket } from '../chart/builderPineMarket.ts';
import type { FrameProps } from './ProgramFrame.tsx';
import { periods, symbols, useBuilderHistory } from './panelData.ts';
import type { Project } from './scripts.ts';
import { usePine } from './usePine.ts';
import { PineOverlay } from './PineOverlay.tsx';
import { PineDetails } from './PineLayer.tsx';

function compile(code: string) {
  try { return { plan: code.trim() ? builderPinePlan(code) : undefined }; }
  catch (e) { return { error: e instanceof Error ? e.message : 'Invalid Pine script' }; }
}

function inputFields(items: Parameter[], change: (item: Parameter, value: string) => void) {
  return items.map(item => {
    const choices = item.options ?? (item.source ? ['open','high','low','close','hl2','hlc3','ohlc4'] : undefined);
    return { id: item.line, label: item.title,
      control: choices ? <select aria-label={item.title} value={item.value} onChange={e => change(item, e.target.value)}>
        {choices.map(v => <option key={v}>{v}</option>)}</select> :
        item.control === 'bool' ? <Switch label={item.title} on={item.value === 'true'} change={on => change(item, String(on))}/> :
        <input aria-label={item.title} type={item.control === 'string' ? 'text' : item.control === 'color' ? 'color' : 'number'} min={item.min} max={item.max}
          step={item.step} defaultValue={item.value} onBlur={e => {
            if (e.target.checkValidity() && e.target.value !== '') change(item, e.target.value);
            else e.target.value = item.value;
          }}/>,
    };
  });
}

type PaintLayers = Map<string, (string | undefined)[]>;

function Study({ chart, code, input, report, compiled, id, setPaint }: Pick<FrameProps, 'code' | 'report'> & {
  chart: Chart; input: BuilderPineMarket; compiled?: ReturnType<typeof compile>;
  id: string; setPaint: Dispatch<SetStateAction<PaintLayers>>;
}) {
  const { plan, error } = useMemo(() => compiled ?? compile(code), [code, compiled]);
  const response = usePine(code, plan, input, report);
  useEffect(() => { if (error) report?.({ pending: false, error }); }, [report, error]);
  const result = response?.result;
  const colors = result?.barColors;
  useEffect(() => {
    if (!colors) return;
    setPaint(previous => new Map(previous).set(id, colors));
    return () => setPaint(previous => {
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }, [colors, id, setPaint]);
  const [target, setTarget] = useState<Chart['panes'][number]>();
  useEffect(() => {
    if (!plan || !result) return;
    const pane = plan.overlay ? chart.panes[0] : chart.addPane({ratio: 1.8, minHeight: 0.1, marginTop: 0.12, marginBottom: 0.12});
    const plots = builderLines(plan, result).map(line => {
      const series = pane.addSeries(line.type, line.options);
      series.setData(line.data);
      return series;
    });
    setTarget(pane);
    return () => {
      if (plan.overlay) plots.forEach(series => pane.removeSeries(series));
      else chart.removePane(pane);
    };
  }, [chart, plan, result]);
  if (error || response?.error) return <span className="eb-warning">{error || response?.error}</span>;
  if (!plan) return null;
  const draw = result?.draw;
  const graphics = draw && (draw.boxes.size || draw.lines.size || draw.labels.size || draw.markers.length ||
    draw.background.length || result.fills.length);
  return <div className="eb-legend" aria-label={plan.title}>
    <strong>{plan.title}</strong>
    {plan.outputs.map((plot, i) => !plot.hidden && <span key={i} style={{color: result?.colors[i] ?? plot.color}}>
      {plot.label} {result?.series[i].at(-1)?.toFixed(2) ?? '…'}</span>)}
    {!!graphics && target && result && <PineOverlay chart={chart} pane={target} result={result}/>}
    {draw && !!(draw.tables.size || draw.alertCount) && <div style={{maxHeight:125, overflow:'auto'}}>
      <PineDetails draw={draw}/></div>}
  </div>;
}

export default function IndicatorFrame({ code, header, report, projects, revision }: FrameProps & { projects: Project[]; revision: number }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [chart, setChart] = useState<Chart | null>(null);
  const price = useRef<Chart['panes'][number]['series'][number] | null>(null);
  const [paint, setPaint] = useState<PaintLayers>(new Map());
  const [override, setOverride] = useState<{ code: string; revision: number; source: string }>();
  const source = override?.code === code && override.revision === revision ? override.source : code;
  const dashboard = useContext(PreviewMarket);
  const [symbol, select] = useState(dashboard?.symbol ?? '');
  const [period, interval] = useState('D');
  const [volume, toggle] = useState(true);
  const [layers, setLayers] = useState<string[]>([]);
  const history = useBuilderHistory(symbol, period, !!code, true);
  const bars = history.market?.bars;
  const compiled = useMemo(() => compile(source), [source]);
  const { plan } = compiled;
  const choices = projects.filter(item => item.type === 'Indicator' && item.source !== code);
  useEffect(() => {
    if (!history.market) report?.({ pending: !!history.loading });
  }, [report, history.market, history.loading]);
  useEffect(() => {
    if (!chart || !bars) return;
    const theme = () => {
      const css = getComputedStyle(document.documentElement);
      chart.setTheme(document.documentElement.dataset.theme === 'light' ? LIGHT_THEME_COLORS : {
        background: css.getPropertyValue('--surface-panel').trim() || '#080808', grid: '#252525',
        separator: '#252525', separatorAxis: '#202020', priceAxisText: '#aaa', sessionBreak: '#303030',
        timeAxisBackground: '#0b0b0b', timeAxisBorder: '#202020', timeAxisText: '#aaa',
        crosshairLabelBackground: '#303030', crosshairTimeText: '#eaeaea',
      });
    };
    theme();
    const observer = new MutationObserver(theme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    chart.setGrid('grid', { horizontalStyle: 'dotted', verticalStyle: 'dotted' });
    const pane = chart.addPane({ratio:4, minHeight:0.3, marginTop:0.14});
    price.current = pane.addSeries('candlestick', { upColor:'#26b59a', downColor:'#ed595d', lastValueBadge:true });
    chart.setTimes(bars.map(b => b.time));
    chart.setSpacing(6);
    chart.setRightMargin(5);
    return () => { price.current = null; observer.disconnect(); chart.removePane(pane); };
  }, [chart, bars]);
  useEffect(() => {
    if (!chart || !bars || !price.current) return;
    const colors = ['', ...layers].flatMap(id => {
      const layer = paint.get(id);
      return layer ? [{ colors: layer, previewOriginal: true }] : [];
    });
    price.current.setData(colors.length ? paintPriceBars(bars, colors) : [...bars]);
  }, [chart, bars, layers, paint]);
  useEffect(() => {
    if (!chart || !volume || !bars) return;
    const pane = chart.addPane({ ratio:1, minHeight:0.1, format:'volume' });
    pane.addSeries('columns', {maxColumnWidth: 5}).setData(bars.map(b => ({value:b.volume, color:b.close >= b.open ? '#207b68' : '#9d4549'})));
    return () => chart.removePane(pane);
  }, [chart, bars, volume]);
  const removal = (id: string) => setLayers(layers.filter(key => key !== id));
  const inputs = plan?.inputs;
  return <>{cloneElement(header, { chartSettings: inputs?.length ?
    [{ id: 'inputs', label: 'Inputs', open: setAnchor }] : undefined })}
    {anchor && !!inputs?.length && <PreviewSettings anchor={anchor} close={() => setAnchor(null)}
      sections={[{ name: 'Inputs', fields: inputFields(inputs, (item, value) =>
        setOverride({ code, revision, source: setParameter(source, item, value) })) }]}/>}

    <div className="eb-controls">
      <select aria-label="Chart symbol" value={symbol} onChange={e => select(e.target.value)}>
        <option value="" disabled>Choose symbol</option>
        {symbol && !symbols.includes(symbol) && <option>{symbol}</option>}
        <SymbolOptions/>
      </select>
      <select aria-label="Chart timeframe" value={period} onChange={e => interval(e.target.value)}>
        {Object.entries(periods).map(([v,label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      <button aria-pressed={volume} onClick={() => toggle(!volume)}>Volume</button>
      <select aria-label="Add indicator" value="" onChange={e => setLayers([...layers, e.target.value])}>
        <option value="" disabled>+ Indicator</option>
        {choices.map(item => <option key={item.id} value={item.id} disabled={layers.includes(item.id)}>{item.name}</option>)}
      </select>
      {choices.filter(item => layers.includes(item.id)).map(item =>
        <button key={item.id} onClick={() => removal(item.id)} aria-label={'Remove ' + item.name}>{item.name} ×</button>)}
    </div>
    {history.message && <div className="eb-controls" role="status">{history.message}
      {history.error && <button onClick={history.retry}>Retry</button>}</div>}
    {chart && history.market && code && <Study key={revision} id="" setPaint={setPaint} chart={chart} code={source} compiled={compiled} input={history.market} report={report}/>}
    {chart && history.market && choices.filter(item => layers.includes(item.id)).map(item =>
      <Study key={item.id} id={item.id} setPaint={setPaint} chart={chart} code={item.source} input={history.market!}/>)}
    {!!bars && typeof ResizeObserver !== 'undefined' && typeof Worker !== 'undefined' &&
      <ChartView className="eb-chart" aria-label="Price chart" onChart={setChart}/>}
  </>;
}
