import { useState } from 'react';

import { distribution, orderedRows, type PanelRow, type PanelData } from './panel.ts';
import type { Bar } from './series.ts';

type Values = (number | null)[];
type Format = (v:number | null)=>string;
type Labels = readonly Pick<Bar,'date'>[];
const numeric = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2, minimumFractionDigits:2});
const fmt: Format = n => n == null ? '—' : numeric.format(n);
const paint = (n:number) => n > 0 ? 'var(--tile-positive, #51ceab)' : n < 0 ? 'var(--tile-negative, #f28186)' : '#9a9fa8';

export function DataTable({label,rows,columns,kind,format=fmt}: {
  label:string; rows:PanelRow[]; columns:string[]; kind:'ranking'|'watchlist'|'historyTable'; format?:Format;
}) {
  const historical = kind === 'historyTable', ranking = kind === 'ranking';
  const [sort,setSort] = useState({column:ranking ? 0 : -1, descending:true});
  const [query,setQuery] = useState('');
  const header = historical ? 'Barra' : ranking ? 'Item' : 'Ativo';
  const ordered = orderedRows(rows,sort.column,sort.descending,query);
  const max = Math.max(...rows.map(r=>Math.abs(r.values[0] ?? 0)),0);
  return <section className={'panel-table panel-wide ' + kind} aria-label={label}>
    <header>
      <b>{label}</b>
      <input type="search" aria-label={'Filtrar ' + label} placeholder={historical ? 'Buscar data' : 'Filtrar'} value={query}
        onChange={e=>setQuery(e.target.value)} />
    </header>
    <div className="panel-scroll">
      <table aria-label={label}>
        <thead><tr><th>{header}</th>{columns.map((col,i)=>
          <th key={i} aria-sort={sort.column!==i ? 'none' : sort.descending ? 'descending' : 'ascending'}>
            <button type="button" onClick={()=>setSort({column:i,descending:i!==sort.column || !sort.descending})}>
              {col} <span aria-hidden="true">{i!==sort.column ? '↕' : sort.descending ? '↓' : '↑'}</span>
            </button>
          </th>)}</tr></thead>
        <tbody>{ordered.map((row,i)=><tr key={i}>
          <th scope="row">{ranking && <small>{i+1}</small>}{row.name}</th>
          {row.values.map((n,j)=><td key={j} style={{color:n==null ? '#919597' : ranking ? paint(n) : undefined}}>
            {ranking && n!==null && max>0 && <i style={{width:Math.abs(n)/max*100+'%', background:paint(n)}}/>}
            {format(n)}
          </td>)}
        </tr>)}</tbody>
      </table>
      {!ordered.length && <div className="panel-empty">{rows.length ? 'Nenhum resultado' : 'Sem dados'}</div>}
    </div>
  </section>;
}

export function Scatter({label,data,history,color,fmt}: {
  label:string;data:Extract<PanelData,{points:unknown}>;history:Labels;color:string;fmt:Format;
}) {
  const {points} = data;
  const [focus,setFocus] = useState<number>();
  const point = points[focus ?? -1] ?? points.at(-1);
  if (!point) return <div className="panel-empty">{label} · Sem pares válidos</div>;
  const xs = points.map(p=>p.x), ys = points.map(p=>p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const x = (n:number)=>x1===x0 ? 50 : 2+96*(n-x0)/(x1-x0);
  const y = (n:number)=>y1===y0 ? 50 : 94-88*(n-y0)/(y1-y0);
  return <section className="panel-scatter panel-wide">
    <header><b>{label}</b><span>{history[point.index].date} · X {fmt(point.x)} · Y {fmt(point.y)}</span></header>
    <div className="scatter-body">
      <div><span>{fmt(y1)}</span><span>{fmt(y0)}</span></div>
      <svg width="100%" height="118" role="img" aria-label={label+' · '+points.length+' pares'}
        onPointerLeave={()=>setFocus(undefined)}>
        {points.map((p,i)=><circle key={i} cx={x(p.x)+'%'} cy={y(p.y)+'%'}
          r={p===point ? 4.5 : 3} fill={color} fillOpacity={p===point ? 1 : .45}
          stroke={p===point ? '#fff' : 'none'} onPointerEnter={()=>setFocus(i)}>
          <title>{history[p.index].date} · {fmt(p.x)} × {fmt(p.y)}</title>
        </circle>)}
      </svg>
      <footer><span>{fmt(x0)}</span><span>{fmt(x1)}</span></footer>
    </div>
  </section>;
}

export function SeriesView({kind,values,history,format,color}: {
  kind:string; values:Values; history:Labels; format:Format; color:string;
}) {
  const data = values.filter((v): v is number=>v!==null);
  if (!data.length) return <div className="panel-empty">Sem dados</div>;
  const min = Math.min(...data), max = Math.max(...data);
  const description = (v:number|null,i:number)=>history[history.length-values.length+i].date+' · '+format(v);
  if (kind === 'heatmap') {
    const magnitude = Math.max(Math.abs(min),Math.abs(max)) || 1;
    return <div className="panel-heatmap">
      <div style={{gridTemplateColumns:'repeat('+Math.min(20,Math.ceil(values.length/Math.ceil(values.length/10)))+', minmax(0, 1fr))'}}>
        {values.map((v,i)=><i key={i} title={description(v,i)} aria-label={description(v,i)}
          style={v==null ? undefined : {backgroundColor:paint(v),opacity:.23+.77*Math.abs(v)/magnitude}} />)}
      </div>
      <footer><span>{format(min)}</span><span>{format(max)}</span></footer>
    </div>;
  }
  if (kind === 'distribution') {
    const bins = distribution(values), peak = Math.max(...bins.map(b=>b.count));
    return <div className="panel-distribution">
      <div>{bins.map((b,i)=><i key={i} style={{height:100*b.count/peak+'%',background:color}}
        title={format(b.from)+' – '+format(b.to)+' · '+b.count+' barras'} />)}</div>
      <footer><span>{format(min)}</span><span>{format(max)}</span></footer>
    </div>;
  }
  if (kind === 'columns') {
    const top = Math.max(max,0), low = Math.min(min,0);
    const y = (v:number)=>29-28*(v-low)/(top-low || 1);
    const width = 100/values.length;
    return <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="Colunas">
      <line x1="0" x2="100" y1={y(0)} y2={y(0)} stroke="#555" vectorEffect="non-scaling-stroke" />
      {values.map((v,i)=>v!=null && <rect key={i} x={width*i} width={width*.8} y={Math.min(y(v),y(0))}
        height={Math.abs(y(v)-y(0))} fill={v<0 ? paint(v) : color}>
        <title>{description(v,i)}</title>
      </rect>)}
    </svg>;
  }
  if (kind === 'status') return <div className="panel-history" aria-hidden="true">
    {values.map((v,i)=><i key={i} title={description(v,i)} style={{backgroundColor:v===null ? 'transparent' : v ? color : '#555'}} />)}
  </div>;
  const x = (i:number)=>i*100/Math.max(1,values.length-1);
  const y = (v:number)=>max===min ? 15 : 28-(v-min)*26/(max-min);
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
    <path fill="none" stroke={color} strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeWidth="1.5"
      d={linePath(values,x,y)} />
    {values.map((v,i)=>v!=null && values[i-1]==null && values[i+1]==null &&
      <circle key={i} cx={x(i)} cy={y(v)} r="1" fill={color} />)}
  </svg>;
}

function linePath(values: (number | null)[], x: (i: number) => number, y: (v: number) => number) {
  return values.map((value, i) => value === null ? '' : (values[i - 1] == null ? 'M' : 'L') + x(i) + ' ' + y(value)).join(' ');
}

export function Gauge({ label, value, min, max, color }: {
  label: string; value: number | null; min: number; max: number; color: string;
}) {
  const clamped = value === null ? null : Math.max(min, Math.min(max, value));
  return <div className="panel-gauge">
    <div className="gauge-track" role={clamped === null ? undefined : 'meter'} aria-label={label}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={clamped ?? undefined}
      aria-valuetext={value?.toLocaleString('pt-BR')}>
      {clamped !== null && <div style={{ backgroundColor: color, width: (clamped - min) / (max - min) * 100 + '%' }} />}
    </div>
    <div className="gauge-limits"><span>{min.toLocaleString('pt-BR')}</span><span>{max.toLocaleString('pt-BR')}</span></div>
  </div>;
}
