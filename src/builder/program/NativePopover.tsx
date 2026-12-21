import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { icons } from './uiExtras.ts';
import { usePanelSettings } from '../../dashboard/PanelSettings.ts';

type Props = {
  kind:'settings'|'overflow'|'tooltip';
  attrs:Record<string,unknown>;
  nodes:ReactNode[];
  compact?:boolean;
};

// O cabeçalho tem 22 px. Seus menus são desenhados dentro da área útil do
// próprio programa, sem sobrepor outros painéis ou a barra do terminal.
export const PopupSurface=createContext<ShadowRoot|null>(null);

function Glyph({icon}:{icon:'more'|'close'}) {
  return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
    strokeWidth={icon==='more'?3.8:1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[icon][1]}/>
  </svg>;
}

// O popover permanece no ShadowRoot do próprio painel. A barra pode rolar
// separadamente e não corta as opções nas laterais ou na parte inferior.
function place(host:HTMLElement,anchor:HTMLElement,panel:HTMLElement) {
  const bounds=host.getBoundingClientRect();
  const trigger=anchor.getBoundingClientRect();
  const zoom=host.offsetWidth && bounds.width ? bounds.width/host.offsetWidth : 1;
  const x=(trigger.right-bounds.left)/zoom-panel.offsetWidth;
  const below=(trigger.bottom-bounds.top)/zoom+4;
  const above=(trigger.top-bounds.top)/zoom-panel.offsetHeight-4;
  const bottom=host.clientHeight-panel.offsetHeight-4;
  const y=below<=bottom ? below : above>=4 ? above : bottom;
  panel.style.left=host.scrollLeft+Math.max(4,Math.min(x,host.clientWidth-panel.offsetWidth-4))+'px';
  panel.style.top=host.scrollTop+Math.max(4,y)+'px';
}

const controls='button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]';
// Uma seção de configurações pode conter outros menus. Suas superfícies
// são irmãs no ShadowRoot, embora estejam aninhadas no JSX.
const PopupParents=createContext('');

export function NativePopover({kind,attrs,nodes,compact}:Props) {
  const tip=kind==='tooltip';
  const settings=kind==='settings';
  const label=String(attrs['aria-label'] ?? (settings?'Configurações':icons.more[0]));
  const style=attrs.style as CSSProperties|undefined;
  const id=useId();
  const parents=useContext(PopupParents);
  const [anchor,show]=useState<HTMLElement|null>(null);
  const popup=useRef<HTMLDivElement>(null);
  const anchorRoot=anchor?.getRootNode();
  const surface=useContext(PopupSurface);
  const root=anchor ? surface ?? (anchorRoot && 'host' in anchorRoot ? anchorRoot as ShadowRoot : undefined) : undefined;
  usePanelSettings('settings:'+id,label,settings ? show : null);

  function close() {
    show(null);
    if (!tip) anchor?.focus({preventScroll:true});
  }
  function keyboard(event:KeyboardEvent) {
    if (event.key==='Escape' && anchor) {
      event.stopPropagation();
      event.preventDefault();
      close();
      return;
    }
    if (kind!=='overflow' || !popup.current || !['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    if ((event.target as Element).matches('input,select,textarea')) return;
    const buttons=Array.from(popup.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    if (!buttons.length) return;
    const current=buttons.indexOf(event.target as HTMLButtonElement);
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:current+(event.key==='ArrowDown'?1:-1);
    event.preventDefault();
    event.stopPropagation();
    buttons[(next+buttons.length)%buttons.length].focus();
  }

  useLayoutEffect(()=>{
    const panel=popup.current;
    if (!root?.host || !panel || !anchor) return;
    const host=root.host as HTMLElement;
    const position=()=>place(host,anchor,panel);
    position();
    const observer=typeof ResizeObserver==='function' ? new ResizeObserver(position) : undefined;
    for (const node of [host,anchor,panel]) observer?.observe(node);
    const outside=(event:Event)=>{
      const path=event.composedPath();
      if (path.includes(panel) || path.includes(anchor)) return;
      if (path.some(node=>(node as HTMLElement).dataset?.popupParents?.split(' ').includes(id))) return;
      show(null);
    };
    const owner=anchor.ownerDocument;
    owner.addEventListener('pointerdown',outside,true);
    owner.addEventListener('focusin',outside,true);
    root.addEventListener('focusin',outside,true);
    if (anchorRoot!==root && anchorRoot!==owner) anchorRoot?.addEventListener('focusin',outside,true);
    root.addEventListener('scroll',position,true);
    host.addEventListener('scroll',position);
    if (!tip) (panel.querySelector<HTMLElement>(controls) ?? panel).focus({preventScroll:true});
    return ()=>{
      observer?.disconnect();
      owner.removeEventListener('pointerdown',outside,true);
      owner.removeEventListener('focusin',outside,true);
      root.removeEventListener('focusin',outside,true);
      if (anchorRoot!==root && anchorRoot!==owner) anchorRoot?.removeEventListener('focusin',outside,true);
      root.removeEventListener('scroll',position,true);
      host.removeEventListener('scroll',position);
    };
  },[root,anchorRoot,anchor,tip,id]);

  if (tip) return <>
    <span data-eagle-ui="tooltip" style={style} tabIndex={0} aria-describedby={anchor?id:undefined}
      onPointerEnter={event=>show(event.currentTarget)} onPointerLeave={()=>show(null)}
      onFocus={event=>show(event.currentTarget)} onBlur={()=>show(null)} onKeyDown={keyboard}>
      {nodes}
    </span>
    {root?.host && createPortal(<div ref={popup} role="tooltip" className="eagle-popup tooltip" id={id}>
      {String(attrs.title ?? '')}
    </div>,root)}
  </>;

  return <>
    {!settings && <button type="button" data-eagle-ui="icon" aria-label={label} title={String(attrs.title ?? label)}
      aria-haspopup="dialog" aria-expanded={!!anchor} aria-controls={anchor?id:undefined}
      style={style} disabled={!!attrs.disabled}
      onClick={event=>show(anchor?null:event.currentTarget)}
      onKeyDown={event=>{
        if (event.key==='ArrowDown' && !anchor) { event.preventDefault(); show(event.currentTarget); }
        else keyboard(event);
      }}>
      {compact ? <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m3 4 4 4-4 4m6-8 4 4-4 4"/>
      </svg> : <Glyph icon="more"/>}
    </button>}
    {root?.host && createPortal(<div className={'eagle-popup '+kind+(compact?' topbar-overflow':'')} tabIndex={-1}
      id={id} role="dialog" aria-label={label} ref={popup} data-popup-parents={parents} onKeyDown={keyboard}
      onClick={event=>{
        const target=event.target as Element;
        if (!settings && event.currentTarget.contains(target) && target.closest('button:not(:disabled):not([aria-haspopup])')) close();
      }}>
      {settings && <header>{label}
        <button type="button" data-eagle-ui="icon" aria-label="Fechar" onClick={close}><Glyph icon="close"/></button>
      </header>}
      <PopupParents.Provider value={parents+' '+id}>{nodes}</PopupParents.Provider>
    </div>,root)}
  </>;
}
