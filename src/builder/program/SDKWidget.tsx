import { lazy, Suspense, type CSSProperties } from 'react';
import type { AdvancedProps } from './AdvancedWidget.tsx';
import { format as displayValue } from './widgetFormat.ts';
import type { WidgetData } from '../../eagle/components.ts';
import { DataTable, Gauge, Scatter, SeriesView } from '../PanelWidgets.tsx';

// O Shadow DOM não herda os seletores de studio.css, apenas as variáveis do tema.
export const widgetCSS = `
  .sdk-widget {
    --tile-positive:var(--eagle-positive); --tile-negative:var(--eagle-negative);
    min-width:0; overflow:hidden; overflow-wrap:anywhere; text-align:left;
    background:var(--eagle-surface); color:var(--eagle-text);
    border:1px solid var(--eagle-border); border-radius:6px; font-size:13px;
  }
  .sdk-widget .metric-tile {display:grid; grid-template-columns:minmax(0,1fr); gap:6px; padding:12px 14px}
  .sdk-widget .metric-tile span, .sdk-widget .panel-empty {color:var(--eagle-muted)}
  .sdk-widget .metric-tile strong {font-size:23px; line-height:1.2; font-weight:600}
  .sdk-widget .metric-tile svg {display:block; width:100%; height:52px}
  .sdk-widget .panel-empty {text-align:center; padding:12px}
  .sdk-widget .gauge-track, .sdk-widget .gauge-track > div {height:7px; border-radius:5px; background:var(--eagle-border)}
  .sdk-widget .gauge-limits, .sdk-widget footer, .sdk-widget .panel-wide header {
    display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:5px; color:var(--eagle-muted); font-size:11px
  }
  .sdk-widget .gauge-limits, .sdk-widget .metric-tile footer {margin-top:5px}
  .sdk-widget .panel-history {display:flex; gap:1px; height:18px}
  .sdk-widget .panel-history i {flex:1}
  .sdk-widget .panel-heatmap > div {display:grid; gap:2px; min-height:46px}
  .sdk-widget .panel-heatmap i {border-radius:2px; min-height:4px}
  .sdk-widget .panel-heatmap i:not([style]) {background:repeating-linear-gradient(45deg,var(--eagle-border) 0 2px,transparent 2px 4px)}
  .sdk-widget .panel-distribution > div {display:flex; gap:2px; align-items:end; height:55px; border-bottom:1px solid var(--eagle-border)}
  .sdk-widget .panel-distribution i {flex:1; border-radius:2px 2px 0 0}
  .sdk-widget :is(.panel-distribution,.panel-heatmap) i:hover {outline:1px solid var(--eagle-text)}
  .sdk-widget .panel-wide header {padding:10px 12px; border-bottom:1px solid var(--eagle-border)}
  .sdk-widget .panel-wide header b {color:var(--widget-color,var(--eagle-text)); font-size:13px}
  .sdk-widget .scatter-body {display:grid; grid-template-columns:auto minmax(0,1fr); gap:6px; padding:12px; font-size:11px; color:var(--eagle-muted)}
  .sdk-widget .scatter-body > div {display:flex; flex-direction:column; justify-content:space-between}
  .sdk-widget .scatter-body footer {grid-column:2}
  .sdk-widget .scatter-body svg {
    border:1px solid var(--eagle-border);
    background:linear-gradient(var(--eagle-border) 1px,transparent 1px),linear-gradient(90deg,var(--eagle-border) 1px,transparent 1px);
    background-size:25% 25%
  }
  .sdk-widget .panel-scroll {max-height:265px; overflow:auto; scrollbar-width:thin}
  .sdk-widget .panel-table input {width:min(120px,100%); background:var(--eagle-background); padding:5px 8px; font-size:12px}
  .sdk-widget table {text-align:right; white-space:nowrap; font-size:12px}
  .sdk-widget :is(td,th) {padding:7px 12px; border-bottom:1px solid var(--eagle-border); font-weight:normal}
  .sdk-widget th:first-child {text-align:left}
  .sdk-widget thead th {position:sticky; top:0; z-index:1; background:var(--eagle-background); color:var(--eagle-muted)}
  .sdk-widget th button {color:inherit; border:none; padding:0; background:none}
  .sdk-widget th[aria-sort]:not([aria-sort=none]) {color:var(--widget-color,var(--eagle-accent))}
  .sdk-widget tr:hover :is(td,th[scope=row]) {background:var(--eagle-background)}
  .sdk-widget th small {display:inline-block; min-width:2em; color:var(--eagle-muted)}
  .sdk-widget .ranking td {position:relative; width:60%}
  .sdk-widget .ranking i {pointer-events:none; position:absolute; inset:5px 0 5px auto; opacity:.15; border-radius:3px}
`;

const Advanced=lazy(()=>import('./AdvancedWidget.tsx'));

function Contents({ data,send }: { data: WidgetData; send?:AdvancedProps['send'] }) {
  if ('advanced' in data) return <Suspense fallback={<p role="status">Carregando componente…</p>}>
    <Advanced data={data} send={send}/>
  </Suspense>;
  const { kind, title, color = 'var(--eagle-accent)' } = data;
  const format = (v: number | null) => v == null ? '—' : data.kind === 'status'
    ? v ? data.yes : data.no : displayValue(v,data.digits);

  if ('rows' in data) {
    return <DataTable key={JSON.stringify([data.kind, title, data.columns])} kind={data.kind} label={title}
      rows={data.rows} columns={data.columns} format={format} />;
  }
  if (kind === 'scatter') {
    return <Scatter label={title} data={data} history={data.history} color={color} fmt={format} />;
  }
  const value = 'values' in data ? data.values.at(-1) ?? null : data.value;
  return <div className={'metric-tile view-' + kind}>
    <span>{title}</span>
    <strong style={{ color }}>{typeof value === 'string' ? value : typeof value === 'boolean' ? value ? 'Sim' : 'Não' : format(value)}</strong>
    {kind === 'gauge' && <Gauge label={title} value={data.value} min={data.min} max={data.max} color={color} />}
    {'values' in data && <SeriesView kind={kind} values={data.values} history={data.history} color={color} format={format} />}
  </div>;
}

export function SDKWidget({ widget,send }: { widget: Record<string, unknown>; send?:AdvancedProps['send'] }) {
  // Somente dados normalizados por validateWidget chegam ao painel.
  const data = widget as WidgetData;
  const style = data.color ? { '--widget-color': data.color, '--tile-positive': data.color } as CSSProperties : undefined;
  return <div className="sdk-widget" data-kind={data.kind} style={style}><Contents data={data} send={send} /></div>;
}
