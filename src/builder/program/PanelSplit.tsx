import {useRef, useState, type ReactNode, type PointerEvent} from 'react';
import type {SplitOptions} from './splitSpec.ts';
import type {Interaction} from './runtime.ts';

export const splitCss=`
  .eagle-split {display:grid;min-width:0;min-height:0;flex:1 1 0%;width:100%;height:100%;overflow:hidden}
  .eagle-split-pane {display:flex;flex-direction:column;min-width:0;min-height:0;overflow:auto;scrollbar-width:thin}
  .eagle-split-handle {display:grid;place-items:center;touch-action:none;user-select:none;outline-offset:-1px}
  .eagle-split-handle::after {content:"";background:var(--eagle-border);width:1px;height:100%}
  .eagle-split-handle[aria-orientation=horizontal]::after {height:1px;width:100%}
  .eagle-split-handle:is(:focus-visible,:hover,[data-active])::after {background:var(--eagle-accent)}
`;

export function PanelSplit({options,nodes,send}:{options:SplitOptions;nodes:ReactNode[];send:(event:Interaction)=>void}) {
  const {direction,min,max,ratio,label,onResize}=options;
  const vertical=direction==='row';
  const origin=useRef<{id:number;offset:number;extent:number;initial:number}|null>(null);
  const [size,setSize]=useState(ratio);
  const [input,setInput]=useState(ratio);
  const [dragging,setDragging]=useState(false);
  if (input!==ratio && !dragging) {
    setInput(ratio);
    setSize(ratio);
  }
  const clamp=(n:number)=>Math.max(min,Math.min(max,n));
  const value=clamp(size);
  const tracks=`minmax(0,${value}fr) 7px minmax(0,${1-value}fr)`;
  const single='minmax(0,1fr)';
  function commit(n:number) {
    const next=clamp(n);
    setSize(next);
    if (onResize!=null) send({id:onResize,ratio:next});
  }
  function move(e:PointerEvent<HTMLDivElement>,commitChange=false) {
    const start=origin.current;
    if (!start || e.pointerId!==start.id) return;
    const next=clamp(start.initial+((vertical?e.clientX:e.clientY)-start.offset)/start.extent);
    if (commitChange) {
      origin.current=null;
      setDragging(false);
      commit(next);
    } else setSize(next);
  }
  function cancel(e:PointerEvent<HTMLDivElement>) {
    if (origin.current?.id!==e.pointerId) return;
    setSize(origin.current.initial);
    origin.current=null;
    setDragging(false);
  }
  return <div className="eagle-split" style={{gridTemplateColumns:vertical?tracks:single,gridTemplateRows:vertical?single:tracks}}>
    <div className="eagle-split-pane">{nodes[0]}</div>
    <div className="eagle-split-handle" role="separator" aria-label={label} tabIndex={0}
      aria-orientation={vertical?'vertical':'horizontal'} aria-valuemin={Math.round(100*min)}
      aria-valuemax={Math.round(100*max)} aria-valuenow={Math.round(100*value)}
      style={{cursor:vertical?'col-resize':'row-resize'}} data-active={dragging||undefined}
      onPointerDown={e=>{
        if (e.button!==0 || origin.current) return;
        const bounds=e.currentTarget.parentElement!.getBoundingClientRect();
        origin.current={id:e.pointerId,offset:vertical?e.clientX:e.clientY,initial:value,
          extent:Math.max(1,(vertical?bounds.width:bounds.height)-7)};
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)}
      onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={e=>{
        if (dragging) return;
        const step=e.shiftKey ? .1 : .02;
        if (e.key===(vertical?'ArrowRight':'ArrowDown')) commit(value+step);
        else if (e.key===(vertical?'ArrowLeft':'ArrowUp')) commit(value-step);
        else if (e.key==='Home') commit(min);
        else if (e.key==='End') commit(max);
        else return;
        e.preventDefault();
      }}/>
    <div className="eagle-split-pane">{nodes[1]}</div>
  </div>;
}
