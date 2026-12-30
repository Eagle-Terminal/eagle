import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dashboardScale } from '../appearance.ts';
import { ChartCandlestick, Info, PanelsTopLeft, Server } from 'lucide-react';
import { healthLabel, origins, panelLabels, signalMinutes, stamp, type Consumer, type MonitorRow, type Signal } from './status.ts';
import type { Sample } from './catalog.ts';

export function Dot({state, empty}: {state:Signal; empty?:boolean}) {
  return <i aria-hidden="true" className={'healthDot health-' + state + (empty ? ' noSignal' : '')}/>;
}

function useActiveTip() { return useState(''); }
const ActiveTip = createContext<ReturnType<typeof useActiveTip> | null>(null);
export function SignalScope({children}:{children:ReactNode}) {
  const active = useActiveTip();
  return <ActiveTip.Provider value={active}>{children}</ActiveTip.Provider>;
}

function SignalButton({label, className, children, content}:{
  label:string; className:string; children:ReactNode; content:ReactNode;
}) {
  const [active, setActive] = useContext(ActiveTip)!;
  const id = useId();
  const open = active === id;
  const trigger = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);
  function cancel() { window.clearTimeout(timer.current); }
  function show() { cancel(); setActive(id); }
  function close() { cancel(); setActive(current => current === id ? '' : current); }
  function leave() { cancel(); timer.current = window.setTimeout(close, 150); }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open || !trigger.current || !card.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const box = card.current;
    // The trigger rect is in viewport pixels, the fixed card uses Eagle's layout scale.
    const scale = dashboardScale(document);
    const center = (anchor.left + anchor.width / 2) / scale;
    const left = Math.max(8, Math.min(center - box.offsetWidth / 2, window.innerWidth / scale - box.offsetWidth - 8));
    const below = (window.innerHeight - anchor.bottom) / scale - 18;
    const above = anchor.top / scale - 18;
    box.style.removeProperty('--tip-height');
    const flip = below < box.offsetHeight && above > below;
    box.dataset.side = flip ? 'above' : 'below';
    box.style.left = left + 'px';
    box.style.setProperty('--tip-x', Math.max(16, Math.min(box.offsetWidth - 16, center - left)) + 'px');
    box.style.setProperty('--tip-height', Math.max(0, flip ? above : below) + 'px');
    box.style.top = (flip ? anchor.top / scale - box.offsetHeight - 10 : anchor.bottom / scale + 10) + 'px';
    function outside(e:Event) {
      if (!box.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) close();
    }
    function escape(e:KeyboardEvent) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', close);
    };
  });
  return <>
    <button className={className} ref={trigger} aria-label={label} aria-describedby={open ? id : undefined}
      onFocus={show} onBlur={close} onClick={show}
      onPointerEnter={e => {
        if (e.pointerType === 'touch') return;
        cancel();
        if (!open) timer.current = window.setTimeout(show, 300);
      }}
      onPointerLeave={e => { if (e.pointerType !== 'touch') leave(); }}>
      {children}
    </button>
    {open && createPortal(<div role="tooltip" ref={card} id={id} className="eagleSignalTip"
      onPointerEnter={cancel} onPointerLeave={leave}>
      <div className="signalBody">{content}</div>
    </div>,document.body)}
  </>;
}

function duration(ms:number) {
  const seconds = Math.floor(ms/1000);
  const min = Math.floor(seconds/60);
  if (!min) return ms < 1000 ? ms+' ms' : seconds+' s';
  return min+' min'+(seconds%60 ? ' e '+String(seconds%60).padStart(2,'0')+' s' : '');
}
function age(time:number, now:number) {
  const seconds = Math.floor((now-time)/1000);
  if (seconds < 0 || seconds >= 86400) return stamp(time)+' UTC';
  if (!seconds) return 'Agora';
  if (seconds < 60) return seconds === 1 ? 'Há 1 segundo' : 'Há '+seconds+' segundos';
  return 'Há '+(seconds < 3600 ? Math.floor(seconds/60)+' min' : Math.floor(seconds/3600)+' h');
}
function Times({sample,now}:{sample:Sample;now:number}) {
  return <>
    {sample.ms != null && <><dt>Tempo de resposta</dt><dd>{sample.ms} ms</dd></>}
    <dt>Último sinal</dt><dd>{age(sample.observed,now)}</dd>
    {sample.success && sample.success !== sample.observed ? <><dt>Último sucesso</dt><dd>{stamp(sample.success)} UTC</dd></> : null}
    {sample.failure && (sample.failure !== sample.observed || sample.state !== 'error') ? <><dt>Última falha</dt><dd>{stamp(sample.failure)} UTC
      {sample.failureCode ? ' · HTTP '+sample.failureCode : ''}</dd></> : null}
  </>;
}
const notes = {
  ok:'O painel confirmou o recebimento de dados.',
  expected:'Dentro do atraso previsto para esta fonte.',
  partial:'A entrega ao painel foi parcial.',
  stale:'Os dados estão desatualizados.',
  error:'O painel registrou uma falha ao receber os dados.',
  unknown:'O último sinal não permite confirmar a entrega.',
};
function panelNote(link:Consumer,now:number) {
  if (!link.sample) return 'Nenhum sinal registrado para este vínculo. Isso não indica falha.';
  const validity = signalMinutes(link.sample);
  if (now - link.sample.observed > validity * 60_000) {
    return 'O sinal expirou após '+validity+' min sem nova confirmação. Os dados podem continuar visíveis.';
  }
  return notes[link.state];
}
function Heading({name,state,label,icon,empty}:{name:string;state:Signal;label:string;icon:ReactNode;empty:boolean}) {
  return <header>{icon}<strong>{name}</strong><span className={'health-'+state}><Dot state={state} empty={empty}/>{label}</span></header>;
}
export function PanelSignal({link,item,now}:{link:Consumer;item:MonitorRow['item'];now:number}) {
  const {name,state,sample,delay} = link;
  const evidence = state !== 'unknown' ? sample?.delivery : undefined;
  const label = !sample ? 'Sem registro' : panelLabels[state];
  const icon = name === 'Chart' ? <ChartCandlestick/> : <PanelsTopLeft/>;
  return <SignalButton className={'linkTag signal-'+state} label={link.full+' · '+item.name+' · '+label}
    content={<>
      <Heading name={link.full} state={state} label={label} icon={icon} empty={!sample}/>
      <dl>
        <dt>Provedor</dt><dd>{item.name}</dd>
        {evidence?.origin && <><dt>Origem</dt><dd>{origins[evidence.origin]}</dd></>}
        <dt>Dados</dt><dd>{item.data}</dd>
        {typeof evidence?.complete === 'boolean' && <><dt>Integridade</dt>
          <dd className={evidence.complete ? 'health-ok' : 'health-partial'}>{evidence.complete ? 'Completa' : 'Parcial'}</dd></>}
      </dl>
      {sample && <dl>
        {delay && <>
          <dt>Atraso previsto</dt><dd>{duration(delay.expectedMs)}</dd>
          <dt>Atraso observado</dt><dd className={'health-'+state}>{duration(delay.observedMs)}</dd>
        </>}
        <Times sample={sample} now={now}/>
        {state==='unknown' && sample.state!=='unknown' && <><dt>Último estado</dt><dd>{panelLabels[sample.state]}</dd></>}
      </dl>}
      <footer><Info/>{panelNote(link,now)}</footer>
    </>}>
    <Dot state={state} empty={!sample}/><span className="tagName">{name}</span>
  </SignalButton>;
}

export function ProviderSignal({item,now}:{item:MonitorRow['item'];now:number}) {
  const {name,data,state} = item;
  const label = healthLabel[state];
  return <SignalButton className={'sourceHealth health-'+state} label={name+' · '+data+' · '+label}
    content={<>
      <Heading name={name} state={state} label={label} icon={<Server/>} empty={!item.last}/>
      <dl><dt>Dados</dt><dd>{data}</dd>
        {'feeds' in item ? item.feeds.map(feed => <div key={feed.label}>
          <dt>{feed.label}</dt><dd className={'health-'+feed.state}>{healthLabel[feed.state]}{feed.sample?.http ? ' · HTTP '+feed.sample.http : ''}</dd>
        </div>) : item.sample && <>
          <dt>Verificação</dt><dd>{item.method}</dd>
          {item.sample.http && <><dt>Resposta</dt><dd>HTTP {item.sample.http}</dd></>}
          {item.routeNote && <><dt>Última rota</dt><dd>{item.routeNote}</dd></>}
          {item.retryAt && <><dt>Nova tentativa a partir de</dt><dd>{stamp(item.retryAt)} UTC</dd></>}
          <Times sample={item.sample} now={now}/>
        </>}
      </dl>
      <footer><Info/>{!item.last ? 'Nenhuma observação registrada para esta fonte.' :
        state === 'error' ? 'A verificação falhou. Painéis ainda podem exibir dados já disponíveis.' :
        state === 'unknown' ? 'Sem confirmação recente da fonte. Isso não indica falha.' :
        state === 'partial' && 'sample' in item && item.sample?.origin === 'cache' ?
          'O cache respondeu. Falta confirmação recente da fonte.' :
        'A entrega a cada painel é acompanhada separadamente.'}</footer>
    </>}>
    <Dot state={state} empty={!item.last}/>{label}
  </SignalButton>;
}
