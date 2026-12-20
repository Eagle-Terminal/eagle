import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ChartOptions } from './chartOptions.ts';
import type { ChartSeries, ChartSpec, ChartEvent, ChartEventData } from './chartSpec.ts';
import type { Interaction } from './runtime.ts';
import { ChartAnnotations, referenceAt, type MovingReference } from './ChartAnnotations.tsx';
import { seriesKey, traces, type Series } from './ChartTraces.tsx';
import type { ChartTooltip } from './chartLayers.ts';
import { useChartSync, useSyncedChartLayout } from './chartSync.tsx';
import { useSeriesInk } from './seriesInk.ts';
import { NativePopover } from './NativePopover.tsx';
import { chartLayout, clamp, decimalFixed, focus, interpolate, valueText, whole, type ChartLayout, type Range, type Zoom } from './chartScales.ts';

export const nativeChartCSS=`
  .eagle-plot {
    display:flex;flex-direction:column;flex:1 1 0%;min-width:0;min-height:0;
    height:100%;width:100%;color:var(--eagle-text);background:var(--eagle-background);
    line-height:1.35;font-size:11px;font-variant-numeric:tabular-nums
  }
  .eagle-plot-head {display:flex;align-items:center;gap:6px;padding:3px 7px;flex:none;min-width:0}
  .eagle-plot-head > b {max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:2}
  .eagle-plot-legend {display:flex;min-width:0;align-items:center;gap:3px}
  .eagle-popup.overflow button.eagle-plot-key {display:flex;align-items:center;gap:6px;white-space:nowrap}
  .eagle-plot-head button.eagle-plot-key, .eagle-plot-head button.eagle-plot-reset {
    padding:3px 5px;background:transparent;border:0;color:var(--eagle-text);display:flex;
    align-items:center;justify-content:center;gap:5px;flex:none;height:22px;white-space:nowrap
  }
  .eagle-plot-head button.eagle-plot-key:hover,.eagle-plot-head button.eagle-plot-reset:hover {
    background:var(--eagle-surface);color:var(--eagle-accent)
  }
  .eagle-plot-key[aria-pressed=false] {opacity:.55;text-decoration:line-through}
  .eagle-plot-legend button.eagle-plot-key {flex:0 1 auto;min-width:0}
  .eagle-plot-key span {max-width:138px;overflow:hidden;text-overflow:ellipsis}
  .eagle-plot-key i {display:block;width:13px;height:2px;border-radius:1px}
  .eagle-plot-key i[data-type=histogram] {height:7px}
  .eagle-plot-key i[data-type=markers] {height:6px;width:6px;border-radius:50%}
  .eagle-plot-key i[data-shape=square] {border-radius:0}
  .eagle-plot-key i[data-shape=diamond] {border-radius:0;transform:rotate(45deg)}
  .eagle-plot-key i[data-shape=triangle],.eagle-plot-key i[data-shape=triangleDown] {
    height:7px;width:8px;border-radius:0;clip-path:polygon(50% 0,100% 100%,0 100%)
  }
  .eagle-plot-key i[data-shape=triangleDown] {transform:rotate(180deg)}
  .eagle-plot-key i[data-shape=cross] {
    width:8px;height:8px;clip-path:polygon(0 40%,40% 40%,40% 0,60% 0,60% 40%,100% 40%,100% 60%,60% 60%,60% 100%,40% 100%,40% 60%,0 60%)
  }
  .eagle-plot-head button.eagle-plot-reset {margin-left:auto;padding:4px;width:22px;color:var(--eagle-muted)}
  .eagle-plot-body {position:relative;flex:1 1 260px;min-height:0;min-width:0;contain:strict;overflow:hidden}
  .eagle-plot-body > svg {display:block;position:absolute;inset:0;width:100%;height:100%;user-select:none}
  .eagle-plot-body > svg:focus-visible {outline-offset:-1px}
  .eagle-plot-empty {position:absolute;inset:0;display:grid;place-items:center;color:var(--eagle-muted);padding:4px;text-align:center;overflow:auto}
  .eagle-plot-tip {
    position:absolute;padding:6px 8px;pointer-events:none;max-width:calc(100% - 12px);max-height:calc(100% - 12px);
    background:color-mix(in srgb,var(--eagle-surface) 96%,transparent);
    border:1px solid var(--eagle-border);border-radius:4px;box-shadow:0 3px 12px #0003;overflow:hidden;white-space:nowrap
  }
  .eagle-plot-tip > div {display:flex;align-items:center;gap:8px;justify-content:space-between}
  .eagle-plot-tip span {color:var(--eagle-muted);overflow:hidden;text-overflow:ellipsis}
  .eagle-plot-tip b {overflow:hidden;text-overflow:ellipsis}
  .eagle-plot-tip [data-tooltip-header] {padding-bottom:3px;margin-bottom:3px;border-bottom:1px solid var(--eagle-border)}
  .eagle-plot-tip i {display:inline-block;width:6px;height:6px;margin-right:5px;border-radius:50%}
  @keyframes eagle-chart-fade {from {opacity:0} to {opacity:1}}
  @media (prefers-reduced-motion:no-preference) {
    .eagle-plot-fade {animation-name:eagle-chart-fade;animation-timing-function:ease-out}
  }
  @container (width < 360px) {
    .eagle-plot-head {gap:3px;padding:2px 4px}
    .eagle-plot-head button.eagle-plot-key {gap:3px;padding:2px 4px}
  }
`;

const linePalette=['var(--eagle-info)','var(--eagle-accent)','var(--eagle-positive)','var(--eagle-negative)','var(--eagle-warning)'];
type Cursor={x:number;y:number};

function colorize(series:ChartSeries[],o:ChartOptions):Series[] {
  let line=0;
  return series.map((s,index)=>{
    let defaultColor=linePalette[index%linePalette.length];
    if(s.kind==='line' && !s.color){
      defaultColor=line===0?o.lineColor:linePalette[(line-1)%linePalette.length];
      line++;
    }
    // Horários de abertura de candles diários podem variar uma hora no horário de verão.
    const daily=(s.kind==='line'||s.axis==='time') && s.points.length>0 && (s.points.length===1 ? s.points[0][0]%86400000===0 :
      s.points.every(([t],i)=>i===0 || t-s.points[i-1][0]>=23*3600000));
    const palette=s.colors?[...new Set(s.colors.filter(Boolean))].slice(0,4):[];
    const swatch=palette.length>1?'linear-gradient(to right,'+palette.map((ink,i)=>
      ink+' '+(100*i/palette.length)+'% '+(100*(i+1)/palette.length)+'%').join(',')+')':palette[0]??undefined;
    return {...s,index,daily,swatch,ink:s.color??defaultColor,positive:s.positiveColor??o.positiveColor,negative:s.negativeColor??o.negativeColor};
  });
}

function Legend({series,shown,toggle,width,highlight,controlled}:{
  series:Series[];shown:Series[];toggle:(s:Series)=>void;width:number;
  highlight:(s?:Series)=>void;controlled:boolean
}) {
  let count=0;
  for (const s of series) {
    const remaining=width-Math.min(138,s.name.length*6)-32;
    if (remaining<(count===series.length-1?0:26)) break;
    width=remaining;
    count++;
  }
  const keys=series.map(s=>{
    const active=shown.includes(s), histogram=s.kind==='histogram';
    const swatch=s.swatch??(histogram?'linear-gradient(to right,'+s.negative+' 50%,'+s.positive+' 50%)':s.ink);
    return <button key={seriesKey(s)} type="button" className="eagle-plot-key" aria-pressed={active}
      aria-disabled={s.visible!==undefined && !controlled || undefined}
      onPointerEnter={()=>highlight(active?s:undefined)} onPointerLeave={()=>highlight()}
      onFocus={()=>highlight(active?s:undefined)} onBlur={()=>highlight()}
      title={s.name+(histogram?' · negativo à esquerda, positivo à direita':'')} onClick={()=>toggle(s)}>
      <i data-type={s.kind} data-shape={s.shape} style={{background:swatch}}/><span>{s.name}</span>
    </button>;
  });
  return <div className="eagle-plot-legend" role="group" aria-label="Chart series">
    {keys.slice(0,count)}
    {count<keys.length && <NativePopover kind="overflow" attrs={{'aria-label':'Mostrar mais séries'}} nodes={keys.slice(count)}/>}
  </div>;
}

function Axes({a,options:o}:{a:ChartLayout;options:ChartOptions}) {
  const ticks=a.hasTime?a.ticks.map(a.time):a.gammaTicks.map(a.gamma);
  return <>
    {o.grid && <g stroke="var(--eagle-border)" strokeWidth={.8} opacity={.75}>
      {a.priceLabels.map(({y},i)=><line key={'p'+i} x1={a.left} x2={a.right} y1={y} y2={y}/>)}
      {ticks.map((x,i)=><line key={'t'+i} x1={x} x2={x} y1={a.top} y2={a.bottom}/>)}
    </g>}
    {a.hasGamma && <line stroke="var(--eagle-muted)" strokeOpacity={.6}
      strokeDasharray="3 4" x1={a.zero} x2={a.zero} y1={a.top} y2={a.bottom}/>}
    <g fontSize={a.font} fill="var(--eagle-muted)" dominantBaseline="central">
      {a.leftAxis && <g data-axis="left" textAnchor="end">
        {a.axisLabels.map(({y,text},i)=><text key={i} x={a.left-6} y={y}>{text}</text>)}
      </g>}
      {a.rightAxis && <g data-axis="right" textAnchor="start">
        {a.axisLabels.map(({y,text},i)=><text key={i} x={a.right+6} y={y}>{text}</text>)}
      </g>}
      {a.timeY!==undefined && <g data-axis="time" textAnchor="middle">
        {a.timeLabels.map(({x,text},i)=><text key={i} x={x} y={a.timeY}>{text}</text>)}
      </g>}
      {a.gammaY!==undefined && <g data-axis="gamma" textAnchor="middle">
        {a.gammaLabels.map(({x,text},i)=><text key={i} x={x} y={a.gammaY}
          fill={text==='0'?'var(--eagle-accent)':undefined}>{text}</text>)}
      </g>}
    </g>
    {o.watermark && <text x={a.zero} y={a.top+a.height/2} fill="var(--eagle-text)"
      fontSize={Math.min(a.width*.15,a.height*.25,76)} opacity={.055} fontWeight={800} textAnchor="middle"
      letterSpacing=".12em" dominantBaseline="central">EAGLE</text>}
  </>;
}


function readPoint(s:Series,a:ChartLayout,c:Cursor) {
  if (!s.points.length) return;
  const line=s.kind==='line'||s.axis==='time';
  let best=Infinity,index=0;
  if (line) {
    const value=a.timeAt(c.x);
    let l=0,r=s.points.length;
    while(l<r) {
      const i=(l+r)>>>1;
      if(s.points[i][0]<value) l=i+1;
      else r=i;
    }
    const before=s.points[l-1],after=s.points[l];
    index=!after || before && value-before[0]<after[0]-value ? l-1 : l;
  } else {
    for(const [i,p] of s.points.entries()) {
      const distance=Math.abs(a.price(p[1])-a.top-c.y*a.height);
      if(distance<best) {index=i;best=distance;}
    }
  }
  const [v,p]=s.points[index];
  const x=line?a.time(v):a.gamma(v);
  const y=a.price(p);
  const ink=s.colors?.[index]??(s.kind==='histogram'?(v<0?s.negative:s.positive):s.ink);
  const text=line?valueText(p):valueText(p)+' · '+a.exposureLabel(v);
  const sample:NonNullable<ChartEventData['points']>[number]=
    {id:seriesKey(s),name:s.name,kind:s.kind,...(line?{time:v,value:p}:{strike:p,value:v})};
  return {x,y,index,text,ink,name:s.name,time:line?a.timeLabel(v,true,s.daily):undefined,sample};
}

function readings(shown:Series[],a:ChartLayout,c:Cursor) {
  const x=a.left+c.x*a.width;
  const points=shown.flatMap(s=>readPoint(s,a,c)??[]);
  const sorted=points.filter(p=>p.time!==undefined && p.x>=a.left && p.x<=a.right)
    .sort((p,q)=>Math.abs(p.x-x)-Math.abs(q.x-x));
  const nearest=sorted.find(p=>p.sample.kind==='line')??sorted[0];
  // Um sinal esparso pertence a uma barra, e não às barras vizinhas.
  const active=nearest?.sample.kind==='line'
    ? points.filter(p=>p.sample.kind!=='markers'||p.sample.time===undefined||p.sample.time===nearest.sample.time)
    : points;
  return {points:active,nearest,x:nearest?.x??x};
}

function TooltipRows({tip,points,time}:{tip:ChartTooltip;points:ReturnType<typeof readings>['points'];time?:string}) {
  const rows=tip.rows.map((row,i)=>{
    const p=row.series?points.find(p=>p.sample.id===row.series):undefined;
    if (row.series && !p) return null;
    const value=p?(row.values?row.values[p.index]:p.sample.value):row.value;
    const formatted=value==null?'—':typeof value==='number'?
      (row.precision===undefined?valueText(value):decimalFixed(value,row.precision)):value;
    const ink=row.color??p?.ink;
    return <div key={i}>
      <span>{ink && <i style={{background:ink}}/>}{row.label}</span>
      <b style={{color:row.color}}>{formatted}{value!=null && row.suffix}</b>
    </div>;
  });
  if (!rows.some(Boolean)) return <span>Sem dados visíveis</span>;
  return <>
    {(tip.title || tip.showTime && time) && <div data-tooltip-header="">
      {tip.title && <b>{tip.title}</b>}{tip.showTime && time && <span>{time}</span>}
    </div>}
    {rows}
  </>;
}

function fromPointer(element:SVGSVGElement,a:ChartLayout,e:{clientX:number;clientY:number}) {
  const rect=element.getBoundingClientRect();
  const x=(e.clientX-rect.left)*element.viewBox.baseVal.width/(rect.width||1);
  const y=(e.clientY-rect.top)*element.viewBox.baseVal.height/(rect.height||1);
  return {x:clamp((x-a.left)/a.width),y:clamp((y-a.top)/a.height)};
}

function brush(domain:Range,start:number,end:number,length:number):Range {
  const x=interpolate(domain,start),y=interpolate(domain,end);
  if (Math.abs(end-start)*length<8 || Math.abs(y-x)<1/256) return domain;
  return [Math.min(x,y),Math.max(x,y)];
}

function usePlotSize() {
  const ref=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({w:480,h:260});
  useLayoutEffect(()=>{
    const target=ref.current!;
    const measure=()=>{
      const w=target.clientWidth,h=target.clientHeight;
      if (w && h) setSize(s=>s.w===w && s.h===h ? s : {w,h});
    };
    measure();
    if (typeof ResizeObserver==='undefined') return;
    const observer=new ResizeObserver(measure);
    observer.observe(target);
    return ()=>observer.disconnect();
  },[]);
  return {ref,...size};
}

type ChartProps={
  model:ChartSpec;options:ChartOptions;settings?:ReactNode;
  send?:(event:Interaction,name:ChartEvent)=>void;
};

export function NativeChart({model,options:o,settings,send}:ChartProps) {
  const [hidden,setHidden]=useState<string[]>([]);
  const [highlight,setHighlight]=useState<string>();
  const pointerStart=useRef<Cursor|undefined>(undefined);
  const [zoom,setZoom]=useState(whole);
  const [cursor,setCursor]=useState<Cursor>();
  const [drag,setDrag]=useState<Cursor>();
  const [moving,setMoving]=useState<MovingReference>();
  const id=useId();
  const {ref,w,h}=usePlotSize();
  const svg=useRef<SVGSVGElement>(null);
  const all=useMemo(()=>colorize(model.series,o),[model.series,o]);
  useSeriesInk(model.id,all);
  const shown=useMemo(()=>all.filter(s=>s.visible ?? !(o.legend && hidden.includes(seriesKey(s)))),[o.legend,hidden,all]);
  const emphasis=o.legend && model.legendHighlight!==false && shown.some(s=>seriesKey(s)===highlight) ? highlight : undefined;
  const view=o.zoom?zoom:whole;
  const layout=useSyncedChartLayout(model,shown,o,w,h,view);
  const a='error' in layout ? undefined : layout;
  const {linkedX,publishCursor,publishZoom}=useChartSync({
    sync:model.sync,format:model.timeFormat,layout:a,zoom:view,zoomEnabled:o.zoom,
    onZoomTime:time=>setZoom(z=>({...z,time})),
  });
  const drawing=useMemo(()=>a && <g pointerEvents="none">
    <defs><clipPath id={id}><rect x={a.left} y={a.top} width={a.width} height={a.height}/></clipPath></defs>
    <Axes a={a} options={o}/>
    <ChartAnnotations layer="back" model={model} a={a} series={shown} options={o}/>
    <g clipPath={'url(#'+id+')'} fill="none">{traces(shown,a,o,model.drawings,id,emphasis)}</g>
  </g>,[shown,a,o,id,model,emphasis]);
  const annotations=useMemo(()=>a && <ChartAnnotations layer="front" model={model}
    a={a} series={shown} options={o} moving={moving}/>,[a,model,shown,o,moving]);

  function emit(name:ChartEvent,data:Omit<ChartEventData,'chartId'>) {
    const handler=model.handlers?.[name];
    if (handler!==undefined) send?.({id:handler,chartId:model.id,...data},name);
  }
  function report(c:Cursor,event:'onPointClick'|'onPointDoubleClick'|'onPointContextMenu'|'onCrosshairMove'='onCrosshairMove') {
    if (!a) return;
    const move=event==='onCrosshairMove';
    if (model.handlers?.[event]===undefined && (!move || !model.sync?.cursor)) return;
    const {x,points,nearest}=readings(shown,a,c);
    if (move) publishCursor((x-a.left)/a.width);
    if (model.handlers?.[event]===undefined) return;
    const cursorPrice=a.priceAt(c.y);
    emit(event,{active:true,time:nearest?.sample.time,price:nearest?.sample.value??cursorPrice,
      cursorPrice,cursorTime:a.hasTime?a.timeAt(c.x):undefined,x:a.left+c.x*a.width,y:a.top+c.y*a.height,
      points:points.map(p=>p.sample)});
  }
  function point(c:Cursor) {
    setCursor(c);
    report(c);
  }
  function clear(){
    pointerStart.current=undefined;
    setMoving(undefined);
    setCursor(undefined);
    setDrag(undefined);
    publishCursor();
    if (cursor) emit('onCrosshairMove',{active:false,points:[]});
  }
  function applyZoom(next:Zoom,reset=false) {
    setZoom(next);
    if (reset || next.time!==view.time) publishZoom(next.time);
    if (model.handlers?.onZoomChange===undefined) return;
    const nextLayout=chartLayout(model,shown,o,w,h,next);
    if ('error' in nextLayout) return;
    emit('onZoomChange',{reset,exposure:next.exposure,
      timeRange:nextLayout.hasTime?[nextLayout.timeAt(0),nextLayout.timeAt(1)]:undefined,
      priceRange:[nextLayout.priceAt(1),nextLayout.priceAt(0)]});
  }
  function reset(){clear();applyZoom(whole,true);}
  function toggle(s:Series){
    if (s.visible!==undefined && model.handlers?.onSeriesToggle===undefined) return;
    clear();
    setHighlight(undefined);
    const key=seriesKey(s), visible=!shown.includes(s);
    if (s.visible===undefined) setHidden(prev=>visible?prev.filter(i=>i!==key):[...prev,key]);
    emit('onSeriesToggle',{seriesId:key,visible});
  }
  function changeZoom(c:Cursor,factor:number,exposure:boolean) {
    applyZoom(exposure ? {...view,exposure:clamp(view.exposure*factor,.005,16)} : {
      time:focus(view.time,c.x,factor),price:focus(view.price,1-c.y,factor),exposure:view.exposure,
    });
  }
  useLayoutEffect(()=>{
    const el=svg.current;
    if (!el || !a || !o.zoom) return;
    function wheel(event:WheelEvent) {
      if(event.metaKey || event.ctrlKey) return;
      const delta=event.deltaY||event.deltaX;
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      changeZoom(fromPointer(el!,a!,event),delta>0?1.2:1/1.2,event.shiftKey && a!.hasGamma);
    }
    el.addEventListener('wheel',wheel,{passive:false});
    return ()=>el.removeEventListener('wheel',wheel);
  },[a,o.zoom,view,send]);

  const selectable=model.handlers?.onRangeSelect!==undefined;
  const movable=model.handlers?.onReferenceMove!==undefined;
  const draggable=o.zoom||selectable||movable;
  const doubleClick=model.handlers?.onPointDoubleClick!==undefined;
  const hovered=movable && cursor && a && !drag && referenceAt(model,a,cursor.x,cursor.y);
  const referenceValue=(layout:ChartLayout,ref:MovingReference,c:Cursor)=>ref.axis==='price'
    ? layout.priceAt(c.y) : ref.axis==='time'?layout.timeAt(c.x):layout.gammaAt(c.x);
  function down(e:PointerEvent<SVGSVGElement>) {
    if (!a || e.button!==0) return;
    const c=fromPointer(e.currentTarget,a,e);
    const ref=movable && !e.shiftKey && referenceAt(model,a,c.x,c.y);
    if (ref) {
      clear();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setMoving(ref);
      return;
    }
    point(c);
    pointerStart.current=c;
    if (!draggable && model.handlers?.onPointClick===undefined) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (o.zoom || selectable) setDrag(c);
  }
  function move(e:PointerEvent<SVGSVGElement>){
    if (!a || !(o.tooltip||o.crosshair||drag||movable||model.sync?.cursor||model.handlers?.onCrosshairMove!==undefined)) return;
    const c=fromPointer(e.currentTarget,a,e);
    if (moving) setMoving({...moving,value:referenceValue(a,moving,c)});
    else point(c);
  }
  function up(e:PointerEvent<SVGSVGElement>){
    const start=pointerStart.current;
    pointerStart.current=undefined;
    if (moving && a && e.button===0) {
      const c=fromPointer(e.currentTarget,a,e);
      setMoving(undefined);
      emit('onReferenceMove',{referenceId:moving.id,referenceAxis:moving.axis,referenceValue:referenceValue(a,moving,c)});
      return;
    }
    if(!a || !start || e.button!==0) return;
    const c=fromPointer(e.currentTarget,a,e);
    setDrag(undefined);
    point(c);
    if (Math.hypot((c.x-start.x)*a.width,(c.y-start.y)*a.height)<6) {
      report(c,'onPointClick');
      return;
    }
    if (drag && selectable && (!o.zoom || e.shiftKey)) {
      emit('onRangeSelect',{
        timeRange:a.hasTime?[a.timeAt(Math.min(start.x,c.x)),a.timeAt(Math.max(start.x,c.x))]:undefined,
        priceRange:[a.priceAt(Math.max(start.y,c.y)),a.priceAt(Math.min(start.y,c.y))],
      });
      return;
    }
    if (!o.zoom || !drag) return;
    const time=a.hasTime?brush(view.time,drag.x,c.x,a.width):view.time;
    const price=brush(view.price,1-drag.y,1-c.y,a.height);
    if (time!==view.time || price!==view.price) applyZoom({...view,time,price});
  }
  function key(e:KeyboardEvent<SVGSVGElement>){
    if(e.ctrlKey||e.metaKey||e.altKey || !a) return;
    const c=cursor??{x:.5,y:.5};
    if(e.key==='Escape') clear();
    else if(e.key==='Enter' && model.handlers?.onPointClick!==undefined) report(c,'onPointClick');
    else if(e.key==='ContextMenu' && model.handlers?.onPointContextMenu!==undefined) report(c,'onPointContextMenu');
    else if (e.key==='ArrowRight'||e.key==='ArrowLeft') point({...c,x:clamp(c.x+(e.key==='ArrowRight'?.025:-.025))});
    else if (e.key==='ArrowUp'||e.key==='ArrowDown') point({...c,y:clamp(c.y+(e.key==='ArrowDown'?.025:-.025))});
    else if (o.zoom && e.key==='0') reset();
    else if (o.zoom && ['+','=','-'].includes(e.key)) changeZoom(c,e.key==='-'?1.25:.8,e.shiftKey&&a.hasGamma);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const y=cursor&&a?a.top+a.height*cursor.y:0;
  const legendWidth=w-26-(o.zoom?25:0)-(model.title?Math.min(model.title.length*6.5,w*.4):0);
  const {points,nearest,x}=cursor&&a&&!drag&&(o.tooltip||o.crosshair)?readings(shown,a,cursor):
    {points:[],nearest:undefined,x:a&&cursor?a.left+cursor.x*a.width:0};
  const description='Use arrow keys to move the crosshair.'+
    (selectable?(o.zoom?' Shift-drag to select.':' Drag to select.'):'')+
    (o.zoom?' Drag to zoom. Use + and − to zoom and 0'+(doubleClick?'':' or double-click')+' to reset.'+
    (a?.hasGamma?' Shift-scroll to change the exposure scale.':''):'');
  return <section className="eagle-plot" aria-label={model.title??'Eagle chart'}>
    {(model.title || o.legend || o.zoom) && <div className="eagle-plot-head">
      {model.title && <b title={model.title}>{model.title}</b>}
      {o.legend && <Legend series={all} shown={shown} toggle={toggle} width={legendWidth}
        controlled={model.handlers?.onSeriesToggle!==undefined} highlight={s=>setHighlight(s?seriesKey(s):undefined)}/>}
      {o.zoom && <button type="button" className="eagle-plot-reset" onClick={reset} title="Reset zoom" aria-label="Reset zoom">
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2.5 2v4h4 M2.5 6A5.75 5.75 0 1 1 3 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>}
    </div>}
    <div ref={ref} className="eagle-plot-body">
      {!a?<div role="status" className="eagle-plot-empty">
        {!shown.length && all.length ? 'All series are hidden.' : layout.error}
      </div>:<>
        <svg ref={svg} role="group" aria-label={model.title??'Chart area'} aria-description={description}
          tabIndex={0} viewBox={'0 0 '+w+' '+h} preserveAspectRatio="none"
          style={{touchAction:draggable?'none':'auto',cursor:moving?'grabbing':hovered?'grab':o.crosshair?'crosshair':'default'}}
          onPointerDown={down} onPointerUp={up} onPointerMove={move}
          onPointerLeave={()=>{if(!drag && !moving) clear();}} onPointerCancel={clear}
          onBlur={clear} onKeyDown={key}
          onDoubleClick={doubleClick?e=>report(fromPointer(e.currentTarget,a,e),'onPointDoubleClick'):o.zoom?reset:undefined}
          onContextMenu={model.handlers?.onPointContextMenu===undefined?undefined:e=>{
            e.preventDefault();
            e.stopPropagation();
            report(fromPointer(e.currentTarget,a,e),'onPointContextMenu');
          }}>
          {drawing}
          {annotations}
          {!cursor && linkedX!==undefined && o.crosshair &&
            <line data-linked-cursor="" pointerEvents="none" stroke="var(--eagle-muted)" strokeDasharray="3 3"
              x1={a.left+a.width*linkedX} x2={a.left+a.width*linkedX} y1={a.top} y2={a.bottom}/>}

          {cursor && !drag && o.crosshair && <g pointerEvents="none" clipPath={'url(#'+id+')'}>
            <g stroke="var(--eagle-muted)" strokeDasharray="3 3" opacity={.8}>
              <line x1={x} x2={x} y1={a.top} y2={a.bottom}/>
              <line x1={a.left} x2={a.right} y1={y} y2={y}/>
            </g>
            {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={3.5} fill={p.ink} stroke="var(--eagle-background)" strokeWidth={1.5}/>)}
          </g>}
          {cursor && drag && <rect pointerEvents="none"
            x={Math.min(x,a.left+drag.x*a.width)} y={Math.min(y,a.top+drag.y*a.height)}
            width={Math.abs(cursor.x-drag.x)*a.width} height={Math.abs(cursor.y-drag.y)*a.height}
            stroke="var(--eagle-accent)" fill="var(--eagle-accent)" fillOpacity={.12} strokeDasharray="3 3"/>}
        </svg>
        {o.tooltip && cursor && !drag && <div className="eagle-plot-tip" role="tooltip"
          style={{[cursor.x<.5?'right':'left']:6,[cursor.y<.5?'bottom':'top']:6}}>
          {model.tooltip?<TooltipRows tip={model.tooltip} time={nearest?.time} points={points}/>:<>
            <div><span>{nearest?.time??'Price'}</span><b>{valueText(a.priceAt(cursor.y))}</b></div>
            {points.map((p,i)=><div key={i}><span><i style={{background:p.ink}}/>{p.name}</span><b>{p.text}</b></div>)}
          </>}
        </div>}
      </>}
    </div>
    {settings}
  </section>;
}
