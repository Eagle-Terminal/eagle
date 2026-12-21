import { useState } from 'react';
import type { WidgetProps } from './AdvancedWidget.tsx';
import { format } from './widgetFormat.ts';
import type { PlotLine } from '../../eagle/advancedComponents.ts';

const palette=['var(--eagle-accent)','var(--eagle-info)','var(--eagle-positive)','var(--eagle-negative)',
  'var(--eagle-text)','color-mix(in srgb,var(--eagle-info),var(--eagle-negative))','var(--eagle-muted)',
  'color-mix(in srgb,var(--eagle-positive),var(--eagle-warning))'];
const width=500,top=10,height=162;
const compact=new Intl.NumberFormat('pt-BR',{notation:'compact',maximumFractionDigits:2});
const axisText=(n:number)=>Math.abs(n)>=10000?compact.format(n):Number(n.toPrecision(4)).toLocaleString('pt-BR',{maximumSignificantDigits:4});
function scale(lines:PlotLine[],axis:PlotLine['axis']) {
  const members=lines.filter(line=>line.axis===axis);
  const values=members.flatMap(s=>s.values.filter((n):n is number=>n!==null));
  if (!values.length) return null;
  if (members.some(s=>s.type!=='line')) values.push(0);
  let min=Math.min(...values),max=Math.max(...values);
  if (min===max) {
    const gap=Math.abs(min)*.05||1;
    min-=gap;max+=gap;
  }
  return {min,max,y:(value:number)=>top+height*((max-value)/(max-min))};
}

// Crie contornos independentes para cada trecho válido. As lacunas interrompem
// também o preenchimento. Um trecho de uma única observação ainda deixa um ponto.
function paths(line:PlotLine,x:(i:number)=>number,y:(v:number)=>number,offset:number,barWidth:number) {
  let stroke='',fill='';
  let run=-1;
  for (let i=0;i<line.values.length;i++) {
    const value=line.values[i];
    if (value===null) continue;
    const px=x(i),py=y(value);
    if (line.type==='columns') {
      fill+='M'+(px+offset)+','+y(0)+'V'+py+'h'+barWidth+'V'+y(0)+'Z';
      continue;
    }
    const start=run<0,end=line.values[i+1]==null;
    const coords=px+','+py;
    if (start) run=i;
    stroke+=(start?'M':'L')+coords+(start && end?'h0.01':'');
    if (line.type==='area') {
      fill+=(start?'M'+px+','+y(0)+'L':'L')+coords;
      if (end) fill+='V'+y(0)+'H'+x(run)+'Z';
    }
    if (end) run=-1;
  }
  return {stroke,fill};
}
export function Plot({data,emit}:WidgetProps<'plot'>) {
  const [hidden,setHidden]=useState<number[]>([]);
  const [cursor,setCursor]=useState<number>();
  const used=new Set(data.series.map(s=>s.color));
  const colors=[data.color??palette[0],...palette.slice(1)].filter(c=>!used.has(c));
  const series=data.series.map((s,i)=>({...s,color:s.color??colors.shift()??palette[i],index:i}));
  const lines=series.filter(s=>!hidden.includes(s.index));
  const axes={left:scale(lines,'left'),right:scale(lines,'right')};
  const left=axes.left?62:8, right=axes.right?width-62:width-8;
  const n=data.labels.length,spacing=(right-left)/Math.max(n,1);
  const x=(i:number)=>left+(i+.5)*spacing;
  const columns=lines.filter(s=>s.type==='columns');
  const barWidth=spacing*.78/Math.max(1,columns.length);
  const selected=cursor===undefined?n-1:Math.min(cursor,n-1);
  const fromPointer=(svg:SVGSVGElement,clientX:number)=>{
    const box=svg.getBoundingClientRect();
    const px=(clientX-box.left)*width/(box.width||width);
    return Math.max(0,Math.min(n-1,Math.floor((px-left)/spacing)));
  };
  function choose(index:number) {
    setCursor(index);emit?.({index,value:data.labels[index]});
  }
  return <>
    <header><strong>{data.title}</strong><span>{data.labels[selected]}</span></header>
    <div className="sdk-legend">
      {series.map((s,i)=><button key={i} type="button" aria-pressed={!hidden.includes(i)}
        disabled={lines.length===1 && lines[0].index===i} onClick={()=>setHidden(hidden.includes(i)?hidden.filter(k=>k!==i):[...hidden,i])}>
        <i style={{background:s.color}}/>{s.label}
        <b>{format(s.values[selected]??null,data.digits)}</b>
      </button>)}
    </div>
    {!axes.left && !axes.right ? <div className="panel-empty">Sem dados.</div> :
      <svg className="sdk-plot" viewBox="0 0 500 198" width="100%" tabIndex={0} role="slider" aria-label={data.title}
        aria-valuemin={1} aria-valuemax={n} aria-valuenow={selected+1} aria-valuetext={data.labels[selected]}
        onPointerMove={e=>setCursor(fromPointer(e.currentTarget,e.clientX))}
        onClick={e=>choose(fromPointer(e.currentTarget,e.clientX))}
        onKeyDown={e=>{
          if (!['ArrowLeft','ArrowRight','Home','End','Enter',' '].includes(e.key)) return;
          e.preventDefault();
          if (e.key==='Enter'||e.key===' ') choose(selected);
          else setCursor(e.key==='Home'?0:e.key==='End'?n-1:Math.max(0,Math.min(n-1,selected+(e.key==='ArrowLeft'?-1:1))));
        }}>
        {Array.from({length:5},(_,i)=>{
          const y=top+height*i/4;
          return <g key={i}>
            <line x1={left} x2={right} y1={y} y2={y} stroke="var(--eagle-border)"/>
            {(['left','right'] as const).map(side=>{
              const axis=axes[side];
              return axis && <text key={side} x={side==='left'?left-6:right+6} y={y+4} textAnchor={side==='left'?'end':'start'}>
                {axisText(axis.max-(axis.max-axis.min)*i/4)}
              </text>;
            })}
          </g>;
        })}
        {[...new Set([0,Math.floor((n-1)/2),n-1])].map(i=><text key={i} y={191}
          x={i===0?left:i===n-1?right:x(i)} textAnchor={i===0?'start':i===n-1?'end':'middle'}>
          {data.labels[i].slice(0,16)}
        </text>)}
        {lines.map(line=>{
          const axis=axes[line.axis];
          if (!axis) return null;
          const offset=barWidth*(columns.indexOf(line)-columns.length/2);
          const {stroke,fill}=paths(line,x,axis.y,offset,barWidth*.96);
          return <g key={line.index}>
            {fill && <path d={fill} fill={line.color} opacity={line.type==='area' ? .16 : .68}/>}
            {stroke && <path d={stroke} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"/>}
          </g>;
        })}
        <line x1={x(selected)} x2={x(selected)} y1={top} y2={top+height} stroke="var(--eagle-muted)" strokeDasharray="3 3"/>
        {lines.map(s=>{
          const v=s.values[selected];
          return v!==null && <circle key={s.index} cx={x(selected)} cy={axes[s.axis]!.y(v)} r={3.5} fill={s.color} stroke="var(--eagle-background)"/>;
        })}
      </svg>}
  </>;
}
