import {createContext, isValidElement, useContext, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {NativePopover, PopupSurface} from './NativePopover.tsx';

export const PanelTopbar=createContext<{target:HTMLDivElement|null}|null>(null);
export const ProgramSurface=createContext<ShadowRoot|null>(null);

const chrome=`
  :host {
    display:block;position:relative;max-width:100%;height:100%;overflow:hidden;
    color:var(--eagle-text);font:11px/1.2 var(--eagle-font);font-variant-numeric:tabular-nums;color-scheme:dark
  }
  [data-eagle-ui=topbar] {position:relative}
  .entry {display:inline-flex;align-items:center}
  .entry[inert] {visibility:hidden;pointer-events:none}
  .more {position:absolute;inset:0 0 0 auto;display:flex;align-items:center}
  .more [data-eagle-ui=icon] {width:20px;height:19px;padding:0}
  :focus-visible {outline-offset:-1px}
`;

type Props={nodes:ReactNode[];css:string};

function usefulInMenu(node:ReactNode) {
  const kind=isValidElement<Record<string,unknown>>(node) && node.props['data-eagle-ui'];
  return kind!=='divider' && kind!=='spacer';
}

function TopbarRow({nodes,css}:Props) {
  const box=useRef<HTMLDivElement>(null);
  const row=useRef<HTMLDivElement>(null);
  const [shadow,setShadow]=useState<ShadowRoot>();
  const [cut,setCut]=useState(Infinity);
  useLayoutEffect(()=>{
    const host=box.current!;
    setShadow(host.shadowRoot ?? host.attachShadow({mode:'open'}));
  },[]);
  useLayoutEffect(()=>{
    if (!shadow || !row.current) return;
    const host=box.current!;
    const bar=row.current;
    // Os itens ocultos continuam mensuráveis. Assim a decisão de recolher
    // controles não depende do próprio menu nem precisa passar pelo worker.
    function measure() {
      const room=host.clientWidth;
      if (!room || bar.offsetWidth<=room) {setCut(Infinity);return;}
      let fit=0;
      for (const child of bar.children) {
        const item=child as HTMLElement;
        if (item.offsetLeft+item.offsetWidth>room-24) break;
        fit++;
      }
      while (fit && bar.children[fit-1].firstElementChild?.matches('[data-eagle-ui=divider],[data-eagle-ui=spacer]')) fit--;
      setCut(fit);
    }
    measure();
    const observer=typeof ResizeObserver==='function' ? new ResizeObserver(measure) : undefined;
    observer?.observe(host);
    observer?.observe(bar);
    return ()=>observer?.disconnect();
  },[shadow,nodes]);

  const extra=nodes.slice(cut).filter(usefulInMenu);
  return <div ref={box} className="sdk-topbar-view" role="group" aria-label="Controles do painel">
    {shadow && createPortal(<>
      <style>{css+chrome}</style>
      <div ref={row} data-eagle-ui="topbar">
        {nodes.map((node,i)=><span className="entry" key={i} inert={i>=cut}>{node}</span>)}
      </div>
      {extra.length>0 && <span className="more">
        <NativePopover compact kind="overflow" attrs={{'aria-label':'Mais controles do painel'}} nodes={extra}/>
      </span>}
    </>,shadow)}
  </div>;
}

export function ProgramTopbar({nodes,css}:Props) {
  const slot=useContext(PanelTopbar);
  const body=useContext(ProgramSurface);
  if (!nodes.length) return null;
  if (!slot) return <div data-eagle-ui="toolbar">{nodes}</div>;
  if (!slot.target || !body) return null;
  return createPortal(<PopupSurface.Provider value={body}>
    <TopbarRow nodes={nodes} css={css}/>
  </PopupSurface.Provider>,slot.target);
}
