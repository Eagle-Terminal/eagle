import {createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {chartLayout, clamp, type ChartGutters, type ChartLayout, type Range, type Zoom} from './chartScales.ts';
import type {ChartSeries, ChartSpec} from './chartSpec.ts';
import type {ChartOptions} from './chartOptions.ts';
import type {ChartSync} from './chartSyncSpec.ts';

type Options={
  sync?:ChartSync;
  format:ChartSpec['timeFormat'];
  layout?:ChartLayout;
  zoom:Zoom;
  zoomEnabled:boolean;
  onZoomTime:(range:Range)=>void;
};

type Position={source:string; x?:number};
type Link={
  source:string;
  scope:string;
  receiveCursor:(position:Position)=>void;
  receiveZoom:(range?:Range)=>void;
};

// Os portais React herdam o grupo da própria cópia. O provedor não guarda
// candles nem dispara uma nova execução do programa durante o movimento.
type Pane=ChartGutters & {
  scope:string; width:number; first:number; last:number;
  reserve:(gutters:ChartGutters|undefined)=>void;
};
const Session=createContext<{links:Set<Link>;panes:Set<Pane>}|null>(null);

export function ChartSyncProvider({children}:{children:ReactNode}) {
  const [session]=useState(()=>({links:new Set<Link>(),panes:new Set<Pane>()}));
  return <Session.Provider value={session}>{children}</Session.Provider>;
}

function scopeOf({sync,format,layout}:Pick<Options,'sync'|'format'|'layout'>) {
  if (!sync || !layout || sync.time && !layout.hasTime) return;
  // Compartilhar uma fração visual exige time:false nas duas pontas.
  return (sync.time ? format : 'relative')+':'+sync.group;
}

// Um painel aceita até quatro gráficos. Somente os de mesma largura e janela
// podem alinhar a hora em pixels. Tolere erros de arredondamento no zoom.
function alignPanes(panes:Set<Pane>,scope:string) {
  for (const pane of panes) {
    if (pane.scope!==scope) continue;
    let {left,right}=pane;
    const tolerance=Math.max((pane.last-pane.first)*1e-9,
      Math.max(Math.abs(pane.first),Math.abs(pane.last))*Number.EPSILON*8);
    for (const other of panes) {
      if (other.scope!==scope || other.width!==pane.width ||
          Math.abs(other.first-pane.first)>tolerance || Math.abs(other.last-pane.last)>tolerance) continue;
      left=Math.max(left,other.left);
      right=Math.max(right,other.right);
    }
    pane.reserve(left===pane.left && right===pane.right ? undefined : {left,right});
  }
}

export function useSyncedChartLayout(model:ChartSpec,series:ChartSeries[],o:ChartOptions,w:number,h:number,zoom:Zoom) {
  const panes=useContext(Session)?.panes;
  const [gutters,reserve]=useState<ChartGutters>();
  const layout=useMemo(()=>chartLayout(model,series,o,w,h,zoom,gutters),[model,series,o,w,h,zoom,gutters]);
  const a='error' in layout ? undefined : layout;
  const scope=scopeOf({sync:model.sync,format:model.timeFormat,layout:a});
  const left=a?.naturalGutters.left,right=a?.naturalGutters.right;
  const first=model.sync?.time ? a?.timeAt(0) : 0;
  const last=model.sync?.time ? a?.timeAt(1) : 1;
  // Registre medidas naturais, nunca as margens já ajustadas pelo grupo.
  useLayoutEffect(()=>{
    if (!panes || !scope || left===undefined || right===undefined || first===undefined || last===undefined) {
      reserve(undefined);
      return;
    }
    const pane:Pane={scope,width:w,left,right,first,last,
      reserve:next=>reserve(old=>old?.left===next?.left && old?.right===next?.right ? old : next)};
    panes.add(pane);
    alignPanes(panes,scope);
    return ()=>{
      panes.delete(pane);
      alignPanes(panes,scope);
    };
  },[panes,scope,w,left,right,first,last]);
  return layout;
}

function linkedPosition({layout,sync}:Options, position?:Position) {
  if (!layout || position?.x===undefined || !sync?.cursor) return;
  const x=sync.time ? (layout.time(position.x)-layout.left)/layout.width : position.x;
  if (x>=0 && x<=1) return x;
}

// O zoom do Chart SDK usa frações da série completa. O layout projeta a
// janela visível. Converter pelas duas janelas evita alinhar dados por índice.
function timeWindow({layout,zoom,sync}:Options, range:Range):Range {
  if (!layout || !sync?.time) return range;
  const [lo,hi]=zoom.time;
  const time=(p:number)=>layout.timeAt((p-lo)/(hi-lo));
  return [time(range[0]),time(range[1])];
}

function receiveWindow({layout,zoom,zoomEnabled,sync,onZoomTime}:Options, range?:Range) {
  if (!layout?.hasTime || !zoomEnabled || !sync?.zoom) return;
  const [lo,hi]=zoom.time;
  let start=0,end=1;
  if (range) {
    const first=layout.timeAt(0),last=layout.timeAt(1);
    const project=(n:number)=>sync.time ? lo+(n-first)/(last-first)*(hi-lo) : n;
    start=clamp(project(range[0]));
    end=clamp(project(range[1]));
    if (!(end>start)) return;
    // Respeite o limite de ampliação local mesmo para séries bem mais longas.
    const minSpan=1/256;
    if (end-start<minSpan) {
      start=clamp((start+end-minSpan)/2,0,1-minSpan);
      end=start+minSpan;
    }
  }
  if (Math.abs(lo-start)>1e-12 || Math.abs(hi-end)>1e-12) onZoomTime([start,end]);
}

export function useChartSync(options:Options) {
  const links=useContext(Session)?.links;
  const source=useId();
  const scope=scopeOf(options);
  const enabled=!!options.sync?.cursor;
  const [position,setPosition]=useState<Position>();
  const latest=useRef(options);
  useLayoutEffect(()=>{latest.current=options;});

  // Alterar cotações ou reconstruir o layout não encerra a inscrição.
  useLayoutEffect(()=>{
    if (!links || !scope) return;
    setPosition(undefined);
    const link:Link={
      source,scope,
      receiveCursor(next) {
        if (!enabled) return;
        // Um pointerleave atrasado não pode apagar o cursor do novo emissor.
        setPosition(old=>{
          if (next.x===undefined) return old?.source===next.source ? undefined : old;
          return old?.source===next.source && old.x===next.x ? old : next;
        });
      },
      receiveZoom:range=>receiveWindow(latest.current,range),
    };
    links.add(link);
    return ()=>{
      links.delete(link);
      if (enabled) for (const other of links) {
        if (other.scope===scope) other.receiveCursor({source});
      }
    };
  },[links,scope,source,enabled]);

  // Somente gestos locais publicam. Receber um evento nunca o retransmite.
  const publishCursor=useCallback((x?:number)=>{
    const current=latest.current;
    const key=scopeOf(current);
    if (!links || !key || !current.sync?.cursor || !current.layout) return;
    const next={source,x:x!==undefined && current.sync.time ? current.layout.timeAt(x) : x};
    if (x!==undefined) setPosition(undefined);
    for (const link of links) {
      if (link.source!==source && link.scope===key) link.receiveCursor(next);
    }
  },[links,source]);

  const publishZoom=useCallback((range:Range)=>{
    const current=latest.current;
    const key=scopeOf(current);
    if (!links || !key || !current.zoomEnabled || !current.sync?.zoom || !current.layout?.hasTime) return;
    const next=range[0]===0 && range[1]===1 ? undefined : timeWindow(current,range);
    for (const link of links) {
      if (link.source!==source && link.scope===key) link.receiveZoom(next);
    }
  },[links,source]);

  return {linkedX:scope ? linkedPosition(options,position) : undefined,publishCursor,publishZoom};
}
