import { createElement, useContext, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { events, type View } from './view.ts';
import { attachGestures } from './gestures.ts';
import { PanelSplit, splitCss } from './PanelSplit.tsx';
import type { SplitOptions } from './splitSpec.ts';
import type { Data, Interaction, PanelSize } from './runtime.ts';
import { panelSizing } from './panelSizing.ts';
import { eagleUICss } from './eagleUI.ts';
import { NativeChart, nativeChartCSS } from './NativeChart.tsx';
import { ChartSyncProvider } from './chartSync.tsx';
import { inkProperty } from './seriesInk.ts';
import { NativePopover, PopupSurface } from './NativePopover.tsx';
import { ProgramTopbar, ProgramSurface } from './ProgramTopbar.tsx';
import { usePanelSettings } from '../../dashboard/PanelSettings.ts';
import { PanelEventContext, type PanelEventPort } from '../../dashboard/PanelEvents.ts';
import { useChartPreferences } from './ChartPreferences.tsx';
import type { ChartSpec } from './chartSpec.ts';
import type { Prices, Update } from './panelMessages.ts';
import { historyUpdate, sameRequests } from './panelHistory.ts';
import type { HistoryDemand } from '../../eagle/historyDemand.ts';
import type { Feed } from '../pineMarket.ts';
import type { QuoteData, QuoteDemand } from '../../eagle/quoteSpec.ts';
import { usePanelQuotes } from '../usePanelQuotes.ts';
import { deliveryGroup, observing } from '../../monitor/delivery.ts';
import { completeQuotes } from '../../monitor/catalog.ts';
import { isCryptoSymbol, historySymbolFor } from '../../chart/historyUniverse.ts';
import { usePanelHistory } from '../usePanelHistory.ts';
import { attachPanel } from './panelPool.ts';
import type { RuntimeStatus } from '../usePine.ts';
import { SDKWidget, widgetCSS } from './SDKWidget.tsx';
import type { LinkData, PanelEffect } from '../../eagle/connection.ts';
import { SeriesChart } from '../SeriesChart.tsx';
import { PineDetails } from '../PineLayer.tsx';
import type { SDKChartData } from '../../eagle/studies.ts';

const sharedControls = `
  * {box-sizing:border-box;font-family:var(--eagle-font)!important}
  button,input,select,textarea {background:var(--eagle-surface);border:1px solid var(--eagle-border);color:inherit;font:inherit;border-radius:4px;padding:6px 9px;min-width:0}
  button,select,input[type=checkbox] {cursor:pointer}
  button:enabled:hover {filter:brightness(1.25);border-color:var(--eagle-accent)}
  button:disabled {opacity:.45}
  :focus-visible {outline:1px solid var(--eagle-accent);outline-offset:1px}
  ${eagleUICss}
`;
const base = `
  :host {color-scheme:dark;display:block;position:relative;contain:layout paint style;isolation:isolate;overflow:auto;max-height:75vh;background:var(--eagle-background);color:var(--eagle-text);font:13px/1.45 var(--eagle-font);font-variant-numeric:tabular-nums}
  ${sharedControls}
  table {border-collapse:collapse;width:100%}
  h1,h2,h3,h4,h5,h6,p,figure,dl,dd {margin:0}
  fieldset {border:1px solid var(--eagle-border);min-width:0}
  mark {background:var(--eagle-accent);color:var(--eagle-background)}
  @media (prefers-reduced-motion:reduce) {* {transition:none!important}}
  .sdk-chart {min-width:0;padding:14px;background:var(--eagle-surface);border:1px solid var(--eagle-border);border-radius:6px;overflow:hidden}
  .sdk-chart h3 {font-size:14px}
  .series-info,.series-stats,.series-dates,.plot-legend {display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--eagle-muted)}
  .series-info {margin-top:5px;justify-content:flex-start}
  .series-info time {margin-left:auto}
  .series-info strong {font-size:21px}
  .series-info span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .plot-legend {flex-wrap:wrap;justify-content:flex-start;column-gap:12px}
  .series-plot {position:relative;margin:18px 62px 34px 0;height:186px}
  .series-plot svg {width:100%;height:100%;position:relative;display:block;cursor:crosshair}
  .series-grid {position:absolute;width:100%;border-top:1px solid var(--eagle-border)}
  .series-grid span {position:absolute;left:calc(100% + 6px);transform:translateY(-50%);white-space:nowrap;font-size:11px;color:var(--eagle-muted)}
  .series-dates {margin-top:6px}
  .series-dates span:nth-child(even) {display:none}
  .series-plot i {position:absolute;width:7px;height:7px;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none}
  .series-stats {border-top:1px solid var(--eagle-border);padding-top:8px;flex-wrap:wrap}
  .series-stats b {display:block;font-size:13px;font-weight:500;color:var(--eagle-text)}
  ${widgetCSS}
  ${splitCss}
  ${nativeChartCSS}
  .topbar-overflow {min-width:min(160px,100% - 8px);gap:6px}
  .topbar-overflow > :is([data-eagle-ui=select],[data-eagle-ui=metric]) {justify-content:space-between}
  .topbar-overflow > button[data-eagle-ui=icon] {width:100%;gap:7px;min-height:23px;height:auto}
  .topbar-overflow > button[data-eagle-ui=icon] svg {flex:none}
  .topbar-overflow > button[data-eagle-ui=icon]::after {content:attr(aria-label);font-size:11px;text-align:left}
`;
type PanelEvent = SyntheticEvent<Element> | React.KeyboardEvent<Element> | React.MouseEvent<Element>
  | React.PointerEvent<Element> | React.WheelEvent<Element>;

// Projete apenas os campos públicos. O evento, seu alvo e a matriz ficam no navegador.
function interaction(id:number,event:PanelEvent):Interaction {
  const target=event.currentTarget;
  const message:Interaction={id};
  if (target.matches('input,select,textarea')) {
    message.value=(target as HTMLInputElement).value;
    if (target.localName==='input') message.checked=(target as HTMLInputElement).checked;
  }
  if ('key' in event) message.key=event.key;
  if ('shiftKey' in event) {
    const {shiftKey,ctrlKey,altKey,metaKey}=event;
    Object.assign(message,{shiftKey,ctrlKey,altKey,metaKey});
  }
  if ('clientX' in event) {
    const {clientX,clientY,button,buttons}=event;
    const {width,height,left,top}=target.getBoundingClientRect();
    Object.assign(message,{x:clientX-left,y:clientY-top,width,height,button,buttons});
    if ('pointerType' in event) message.pointerType=event.pointerType;
    if ('deltaY' in event) {
      const {deltaMode,deltaX,deltaY}=event;
      Object.assign(message,{deltaMode,deltaX,deltaY});
    }
    if (target.namespaceURI==='http://www.w3.org/2000/svg') {
      const svg=target.localName==='svg' ? target as SVGSVGElement : (target as SVGElement).ownerSVGElement;
      // Inclui viewBox, preserveAspectRatio, deslocamento e escala CSS.
      const matrix=svg?.getScreenCTM?.();
      if (matrix) {
        const {a,b,c,d,e,f}=matrix;
        const det=a*d-b*c;
        if (det) {
          message.svgX=(d*(clientX-e)-c*(clientY-f))/det;
          message.svgY=(a*(clientY-f)-b*(clientX-e))/det;
        }
      }
    }
  }
  return message;
}

type Pending={message:Update;continuous?:'onWheel'|'onPointerMove'|'onCrosshairMove'|'onZoomChange'|'onDrag'};

// Uma posição por callback e por quadro, inclusive quando o worker leva mais tempo.
// Uma tecla, clique ou outra ação separa os movimentos em dois lotes.
function enqueue(queue:Pending[],message:Update,name?:string) {
  const continuous=name==='onPointerMove' || name==='onWheel' || name==='onCrosshairMove' || name==='onZoomChange' || name==='onDrag' ? name : undefined;
  const last=queue.at(-1)?.message;
  if (last && (('width' in last && 'width' in message) || ('link' in last && 'link' in message) ||
      ('controls' in last && 'controls' in message))) queue.pop();
  if (continuous && 'event' in message) {
    const event=message.event;
    for (let i=queue.length-1;i>=0 && queue[i].continuous;i--) {
      const {message:previous,continuous:kind}=queue[i];
      if (kind!==continuous || !('event' in previous) || previous.event.id!==event.id || previous.event.revision!==event.revision ||
          previous.event.deltaMode!==event.deltaMode) continue;
      if (continuous==='onWheel') {
        event.deltaX=(previous.event.deltaX ?? 0)+(event.deltaX ?? 0);
        event.deltaY=(previous.event.deltaY ?? 0)+(event.deltaY ?? 0);
      }
      queue.splice(i,1);
      break;
    }
  }
  queue.push({message,continuous});
  return continuous;
}

// Realces sem uma ida ao worker. Só os nós com variantes precisam de estado local.
function Highlight({tag,attrs,nodes}:{tag:string;attrs:Record<string,unknown>;nodes:React.ReactNode[]}) {
  const [hover,setHover]=useState(false);
  const [focus,setFocus]=useState(false);
  const {hoverStyle,focusStyle,style,...props}=attrs;
  function handle(name:string,update:()=>void) {
    const callback=attrs[name] as ((event:PanelEvent)=>void)|undefined;
    props[name]=(event:PanelEvent)=>{ update(); callback?.(event); };
  }
  if (hoverStyle) {
    handle('onPointerEnter',()=>setHover(true));
    handle('onPointerLeave',()=>setHover(false));
    handle('onPointerCancel',()=>setHover(false));
  }
  if (focusStyle) {
    handle('onFocus',()=>setFocus(true));
    handle('onBlur',()=>setFocus(false));
  }
  props.style=Object.assign({},style,hover && hoverStyle,focus && focusStyle);
  return createElement(tag,props,...nodes);
}

function ConfiguredChart({model,send}:{model:ChartSpec;send:RenderContext['send']}) {
  const {options,settings}=useChartPreferences(model);
  return <NativeChart model={model} options={options} settings={settings} send={send}/>;
}

type RenderContext={
  send:(event:Interaction,name?:string)=>void;
  toolbar?:View;
  settings:React.ReactNode[];
  settingKeys:Map<string,number>;
};

function LegacySettingsAction({id,label,run}:{id:string;label:string;run:()=>void}) {
  usePanelSettings(id,label,run,true);
  return null;
}

function paint(node:View, context:RenderContext, index=0, keys?:Map<string,number>):React.ReactNode {
  if (typeof node==='string') return node;
  const {send,toolbar,settings}=context;
  const {tag,attrs,children}=node;
  if (tag==='eagle-plot') {
    const model=attrs.model as ChartSpec;
    return <ConfiguredChart key={'chart:'+model.id} model={model} send={send}/>;
  }
  if (tag==='eagle-widget') return <SDKWidget key={index} widget={attrs} send={send}/>;
  if (tag==='eagle-chart') {
    const {title,design,days,history,result}=attrs as SDKChartData;
    return <section className="sdk-chart" aria-label={title} key={index}>
      <h3>{title}</h3>
      <SeriesChart design={design} history={history} days={days} color="var(--eagle-accent)" result={result}/>
      <PineDetails draw={result.draw}/>
    </section>;
  }
  // Dois .map() irmãos podem gerar os mesmos índices. A ponte já achatou as listas.
  let key='auto:'+index;
  if (attrs.key!=null && keys) {
    const label=String(attrs.key);
    const occurrence=keys.get(label) ?? 0;
    keys.set(label,occurrence+1);
    key='key:'+occurrence+':'+label;
  }
  const props:Record<string,unknown> = {...attrs,key};
  if (typeof attrs['data-eagle-ink']==='string') {
    const style=attrs.style as React.CSSProperties|undefined;
    const attr=tag==='strong'?'color':'backgroundColor';
    const fallback=style?.[attr] ?? 'var(--eagle-text)';
    props.style={...style,[attr]:'var('+inkProperty(attrs['data-eagle-ink'])+', '+fallback+')'};
  }
  for (const [k,v] of Object.entries(attrs)) {
    if (!events.has(k)) continue;
    props[k]=(event:PanelEvent)=>{
      if (k==='onContextMenu') event.preventDefault();
      send(interaction(Number(v),event),k);
    };
  }
  attachGestures(props,(name,event,delta)=>send({...interaction(Number(attrs[name]),event),...delta},name));
  // O worker responde de forma assíncrona. Preserve o cursor e o texto digitado entre respostas.
  if (['input','select','textarea'].includes(tag)) {
    delete props.value;
    delete props.checked;
    props.defaultValue=attrs.value;
    props.defaultChecked=attrs.checked;
    props.ref=(input:HTMLInputElement|null)=>{
      if (!input || input.matches(':focus') && !['select-one','checkbox','radio','range'].includes(input.type)) return;
      if (attrs.value!==undefined && input.value!==String(attrs.value)) input.value=String(attrs.value);
      if (attrs.checked!==undefined) input.checked=!!attrs.checked;
    };
  }
  const siblings=children.length ? new Map<string,number>() : undefined;
  const nodes:React.ReactNode[]=[];
  children.forEach((child,i)=>{
    const item=paint(child,context,i,siblings);
    if (item!==null) nodes.push(item);
  });
  if (node===toolbar) nodes.unshift(<slot name="panel-filters" key="filters"/>);
  if (tag==='eagle-split') return <PanelSplit key={key} options={attrs as SplitOptions} nodes={nodes} send={send}/>;
  const popup=attrs['data-eagle-ui'];
  // Registre os blocos uma única vez, mesmo dentro de menus fechados ou de
  // itens que a barra replica no menu de controles de uma tela estreita.
  if (popup==='settings' || popup==='settingsAction') {
    if (attrs.disabled || attrs.hidden) return null;
    const label=String(attrs['aria-label'] ?? '').trim() || 'Configurações';
    const name=JSON.stringify([popup,attrs.key ?? label]);
    const occurrence=context.settingKeys.get(name) ?? 0;
    context.settingKeys.set(name,occurrence+1);
    const id=name+':'+occurrence;
    if (popup==='settingsAction' && typeof attrs.onClick==='number') {
      const eventId=attrs.onClick;
      settings.push(<LegacySettingsAction key={id} id={id} label={label}
        run={()=>send({id:eventId,button:0,buttons:0},'onClick')}/>);
    } else if (popup==='settings' && nodes.length) {
      settings.push(<NativePopover key={id} kind="settings" attrs={props} nodes={nodes}/>);
    }
    return null;
  }
  if (!nodes.length && (popup==='overflow' || popup==='tooltip' || popup==='toolbar')) return null;
  if (popup==='topbar') return <ProgramTopbar key={key} nodes={nodes} css={sharedControls}/>;
  if (popup==='overflow' || popup==='tooltip') {
    return <NativePopover key={key} kind={popup} attrs={props} nodes={nodes}/>;
  }
  if (attrs.hoverStyle || attrs.focusStyle) return <Highlight key={key} tag={tag} attrs={props} nodes={nodes}/>;
  return createElement(tag,props,...nodes);
}

// Uma preferência privada em outra instância não altera este programa.
function sameLink(a:LinkData|undefined,b:LinkData) {
  if (!a || a.linked!==b.linked) return false;
  if (a===b) return true;
  return a.indicators.length===b.indicators.length &&
    a.indicators.every((item,i)=>item.name===b.indicators[i].name && item.code===b.indicators[i].code) &&
    (['filters','storage','alerts','choices','watchlists','companies','panels'] as const).every(k=>
      a[k]===b[k] || JSON.stringify(a[k])===JSON.stringify(b[k]));
}

const noRequests:HistoryDemand[]=[];
type Display={tree:View; revision:number; requests:HistoryDemand[]; quotes?:QuoteDemand; notice?:string; logs?:string[]};

export function ProgramPanel({code,symbol,period,bars,incomplete,accent,report,universe,feeds,source,snapshots,liveThrough,link,apply,controls,native=false,filters,children}:Omit<Data,keyof PanelSize> & {
  children?:React.ReactNode;
  native?:boolean;
  filters?:React.ReactNode;
  code:string; report?:(status:RuntimeStatus)=>void; apply?:(effects:PanelEffect[])=>void;
}) {
  const {hub,id:panelId,color}=useContext(PanelEventContext) ?? {};
  const host=useRef<HTMLDivElement>(null);
  const post=useRef<(command:Update,name?:string)=>void>(()=>{});
  const sizing=useRef<ReturnType<typeof panelSizing> | undefined>(undefined);
  const [root,setRoot]=useState<ShadowRoot>();
  const [display,setDisplay]=useState<Display>();
  const [reply,setReply]=useState<Display>();
  const prices=useMemo<Prices>(()=>({symbol,period,bars,incomplete,universe,feeds,source,snapshots,liveThrough}),
    [symbol,period,bars,incomplete,universe,feeds,source,snapshots,liveThrough]);
  // Only the local market can publish newer snapshots for the same chart.
  // A replaced CSV still starts a new worker session, even with equal labels.
  const fixedPrices=source==='local' ? undefined : prices;
  const latestPrices=useRef(prices);
  useLayoutEffect(()=>{
    latestPrices.current=prices;
    if (source==='local') post.current({prices});
  },[prices,source]);
  const history=usePanelHistory(reply?.requests ?? noRequests,prices);
  const quotes=usePanelQuotes(reply?.quotes);
  const deliveredQuotes=useRef<QuoteData|undefined>(undefined);
  const delivered=useRef<readonly Feed[]>([]);
  const settled=useRef<number|undefined>(undefined);
  const loading=history.loading || quotes.loading;
  useLayoutEffect(()=>{
    if (!reply) return;
    // Keep the worker and its UI state alive while the native history cache
    // resolves this batch. The next revision contains the hydrated chart.
    const update=historyUpdate(delivered.current,history.feeds);
    const changed=quotes.data!==deliveredQuotes.current;
    if (!loading && (update || changed)) {
      const reportDelivery = observing() ? deliveryGroup('builder') : undefined;
      if (reportDelivery) for (const feed of update ?? []) {
        if (feed.bars) reportDelivery(isCryptoSymbol(historySymbolFor(feed.symbol)) ? 'crypto' : 'stocks',
          feed.incomplete ? 'stale' : feed.bars.length ? 'ok' : 'partial');
      }
      if (changed && quotes.data && reportDelivery) {
        const available = new Set(quotes.data.rows.filter(row=>completeQuotes(row.values))
          .map(row => historySymbolFor(row.symbol)));
        for (const ticker of reply.quotes?.symbols ?? []) {
          const key = historySymbolFor(ticker);
          if (key) reportDelivery(isCryptoSymbol(key) ? 'crypto' : 'stocks', available.has(key) ? 'ok' : 'partial');
        }
      }
      delivered.current=history.feeds;
      deliveredQuotes.current=quotes.data;
      // Hydrate both inputs atomically. Release a previous selection on deselect.
      post.current({history:update,quotes:changed ? quotes.data ?? {rows:[]} : undefined,
        renewal:settled.current===reply.revision});
    } else if (!loading) {
      // Never show a new period label over a shorter, provisional series.
      settled.current=reply.revision;
      setDisplay(reply);
    }
    report?.({pending:loading || !!update || changed,logs:reply.logs});
  },[reply,history.feeds,quotes.data,loading,report]);
  // Os seletores pertencem ao Eagle. O slot só os alinha com os controles
  // do autor, sem compartilhar DOM ou callbacks com o código QuickJS.
  const tree=display?.tree;
  const toolbar=filters && typeof tree==='object' && tree.attrs['data-eagle-ui']==='panel'
    ? tree.children.find(child=>typeof child==='object' && child.attrs['data-eagle-ui']==='toolbar') : undefined;
  const content=useMemo(()=>{
    if (!display) return;
    const context:RenderContext={toolbar,settings:[],settingKeys:new Map(),send:(event,name)=>
      post.current({event:{...event,revision:display.revision}},name)};
    const body=paint(display.tree,context);
    return {body,settings:context.settings};
  },[display,toolbar]);
  const [error,setError]=useState('');
  const [retry,restart]=useState(0);
  const recovery=useRef<{rendered:boolean}|undefined>(undefined);
  const channel=useRef({link,apply,controls});
  useLayoutEffect(()=>{
    if (content) sizing.current?.sync();
  },[content]);
  useLayoutEffect(()=>{
    const {link:previous,controls:prev}=channel.current;
    channel.current={link,apply,controls};
    if (prev?.symbol!==controls?.symbol || prev?.interval!==controls?.interval || prev?.expiration!==controls?.expiration) {
      post.current({controls:controls ?? {}});
    }
    if (link && previous?.linked===link.linked && !sameLink(previous,link)) post.current({link});
  },[link,apply,controls]);
  useLayoutEffect(()=>{
    const target=host.current!;
    setRoot(target.shadowRoot ?? target.attachShadow({mode:'open'}));
    report?.({pending:true});
    setError('');
    delivered.current=[];
    deliveredQuotes.current=undefined;
    settled.current=undefined;
    setReply(undefined);
    setDisplay(undefined);
    let worker:ReturnType<typeof attachPanel>|undefined, clock:number|undefined;
    let port:PanelEventPort|undefined;
    let localAction=false;
    const pending:Pending[]=[];
    let frame:number|undefined;
    let active=true;
    function watch() {
      clock=window.setTimeout(()=>worker?.abort(),5000);
    }
    function stop() {
      active=false;
      port?.close();
      window.clearTimeout(clock);
      if (frame!==undefined) window.cancelAnimationFrame(frame);
      sizing.current?.close();
      sizing.current=undefined;
      worker?.close();
      post.current=()=>{};
    }
    function fail(message:string,logs?:string[]) {
      stop();
      setReply(undefined);
      setDisplay(undefined);
      setError(message);
      report?.({pending:false,error:message,logs});
    }
    function flush() {
      if (!active || !worker || !pending.length || clock!==undefined || (frame!==undefined && pending[0].continuous)) return;
      watch();
      const {message}=pending.shift()!;
      localAction='event' in message;
      worker.update(message);
    }
    function send(message:Update,name?:string) {
      if (!active || !worker) return;
      const continuous=enqueue(pending,message,name);
      if (pending.length>128) return fail('Muitas interações pendentes. Reinicie o painel.');
      if (continuous) {
        frame??=window.requestAnimationFrame(()=>{frame=undefined;flush();});
      } else if (frame!==undefined) {
        window.cancelAnimationFrame(frame);
        frame=undefined;
      }
      flush();
    }
    const timer=window.setTimeout(()=>{
      try {
        const previous=recovery.current;
        recovery.current=undefined;
        let rendered=false;
        worker=attachPanel(latestPrices.current,data=>{
          if (!active) return;
          window.clearTimeout(clock);
          clock=undefined;
          if ('error' in data) return fail(data.error,data.logs);
          try {
            // Rebuilding a peer after a worker crash must not replay effects
            // from its first render, nor any queued gestures from the old VM.
            if (data.effects?.length && (rendered || !previous?.rendered)) channel.current.apply?.(data.effects);
            rendered=true;
            if (port) {
              port.subscribe(data.subscriptions);
              if (localAction && data.events?.length) port.publish(data.events);
            }
          } catch (e) { return fail(e instanceof Error ? e.message : 'Ação rejeitada pelo dashboard.',data.logs); }
          const requests=data.requests ?? noRequests;
          setReply(last=>({tree:data.tree,revision:data.revision,logs:data.logs,quotes:data.quotes,notice:data.notice,
            requests:last && sameRequests(last.requests,requests) ? last.requests : requests}));
          flush();
        },{isolated:!!previous,recover:()=>{
          if (!active) return;
          stop();
          recovery.current={rendered};
          restart(value=>value+1);
        }});
        if (hub && panelId && color && channel.current.link?.linked) {
          port=hub.connect(panelId,color,events=>{
            // Uma fonte externa lenta ou muito ativa não pode lotar a fila de gestos locais.
            if (pending.length<8) send({events});
          });
        }
        post.current=send;
        sizing.current=panelSizing(target,native,send);
        watch();
        worker.open(code,{...sizing.current.initial,accent,link:channel.current.link,controls:channel.current.controls});
      } catch { fail('O navegador não conseguiu iniciar o worker do painel.'); }
    },report ? 240 : 0);
    return ()=>{window.clearTimeout(timer);stop();};
  // Ao trocar de grupo descarte também as respostas em voo e o estado local da VM anterior.
  },[code,source,symbol,period,fixedPrices,accent,report,retry,link?.linked,native,hub,panelId,color]);
  const missing=[...history.missing,...quotes.missing];
  const retryMissing=()=>{
    if (history.missing.length) history.retry?.();
    if (quotes.missing.length) quotes.retry();
  };
  return <>
    {!toolbar && filters}
    {error ? <div role="alert">{error} <button type="button" onClick={()=>restart(retry+1)}>Retry</button></div>
      : !reply && <p role="status">Running panel…</p>}
    {reply && (reply!==display || loading || missing.length>0 || reply.notice) && <div className="eb-controls">
      {reply!==display || loading ? <small role="status">Loading market data…</small> :
        !missing.length ? <small role="status">{reply.notice}</small> :
        <><small role="status" title={missing.slice(0,20).join(', ')}>
          {quotes.missing.length ? 'Limited or unavailable market data' : 'Limited or unavailable history'} · {missing.slice(0,3).join(', ')}
          {missing.length>3 ? ' +' + (missing.length-3) : ''}
        </small>{(history.retry || quotes.missing.length>0) && <button type="button" onClick={retryMissing}>Retry</button>}</>}
    </div>}
    <div ref={host} className="jsx-view" aria-label="Programmable panel">
      {toolbar && <div slot="panel-filters">{filters}</div>}
      {root && content && createPortal(<ProgramSurface.Provider value={root}>
        <style>{base}</style>
        {children}
        <ChartSyncProvider>
          <PopupSurface.Provider value={root}>{content.settings}</PopupSurface.Provider>
          {content.body}
        </ChartSyncProvider>
      </ProgramSurface.Provider>,root)}
    </div>
  </>;
}
