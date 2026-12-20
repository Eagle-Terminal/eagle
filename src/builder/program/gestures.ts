import type {PointerEvent} from 'react';
import type {Interaction} from './runtime.ts';

export const dragNames=['onDragStart','onDrag','onDragEnd'] as const;
type DragName=typeof dragNames[number];
type Pointer=PointerEvent<Element>;
type Origin={id:number;clientX:number;clientY:number;startX:number;startY:number};
// A captura pertence ao elemento real, mesmo entre duas revisões do programa.
// O autor recebe apenas coordenadas locais e a distância total em pixels.
const origins=new WeakMap<Element,Origin>();

export function attachGestures(props:Record<string,unknown>, emit:(name:DragName,event:Pointer,delta:Partial<Interaction>)=>void) {
  const handlers=dragNames.filter(name=>props[name]!=null);
  if (!handlers.length) return;
  for (const name of handlers) delete props[name];
  props.style={touchAction:'none',userSelect:'none',...props.style as object};
  function listen(name:string, callback:(e:Pointer)=>void) {
    const original=props[name] as ((event:Pointer)=>void)|undefined;
    props[name]=(event:Pointer)=>{callback(event); original?.(event);};
  }
  function report(name:DragName,e:Pointer,o:Origin,cancelled=false) {
    if (handlers.includes(name)) emit(name,e,{startX:o.startX,startY:o.startY,
      dx:e.clientX-o.clientX,dy:e.clientY-o.clientY,cancelled});
  }
  listen('onPointerDown',e=>{
    const target=e.currentTarget;
    if (origins.has(target) || e.button!==0 || e.isPrimary===false) return;
    const rect=target.getBoundingClientRect();
    const origin={id:e.pointerId,clientX:e.clientX,clientY:e.clientY,startX:e.clientX-rect.left,startY:e.clientY-rect.top};
    target.setPointerCapture?.(e.pointerId);
    origins.set(target,origin);
    report('onDragStart',e,origin);
  });
  listen('onPointerMove',e=>{
    const origin=origins.get(e.currentTarget);
    if (origin && origin.id===e.pointerId) report('onDrag',e,origin);
  });
  function end(e:Pointer,cancelled:boolean) {
    const target=e.currentTarget;
    const origin=origins.get(target);
    if (!origin || origin.id!==e.pointerId) return;
    origins.delete(target);
    if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId);
    report('onDragEnd',e,origin,cancelled);
  }
  listen('onPointerUp',e=>end(e,false));
  listen('onPointerCancel',e=>end(e,true));
  listen('onLostPointerCapture',e=>end(e,true));
}
