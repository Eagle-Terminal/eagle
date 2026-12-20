import type { PanelSize } from './runtime.ts';
import { maxChartAreas } from './eagleUI.ts';

function equal(a:PanelSize, b:PanelSize) {
  return a.width===b.width && a.height===b.height && a.areas?.length===b.areas?.length &&
    !a.areas?.some((v,i)=>v.width!==b.areas?.[i]?.width || v.height!==b.areas?.[i]?.height);
}

// O painel nativo tem um retângulo definido pelo Eagle. Nos painéis de fluxo
// livre a altura é consequência do próprio conteúdo, não uma restrição de layout.
export function panelSizing(host:HTMLElement, native:boolean, send:(size:PanelSize)=>void) {
  let nodes:HTMLElement[]=[];
  const boxes=new WeakMap<Element,{width:number;height:number}>();
  function read():PanelSize {
    const width=host.clientWidth;
    if (!native) return {width};
    const height=host.clientHeight;
    if (!nodes.length) return {width,height};
    const areas:{width:number;height:number}[]=[];
    for (const node of nodes) {
      const index=Number(node.dataset.eagleChart);
      if (Number.isInteger(index) && index>=0 && index<maxChartAreas) {
        areas[index]=boxes.get(node) ?? {width:node.clientWidth,height:node.clientHeight};
      }
    }
    return {width,height,areas};
  }

  const initial=read();
  let last=initial;
  function measure() {
    const size=read();
    if (equal(size,last)) return;
    last=size;
    send(size);
  }
  const observer=typeof ResizeObserver==='function' ? new ResizeObserver(entries=>{
    // O contentRect desconta inclusive o padding definido pelo autor da área.
    for (const {target,contentRect} of entries) if (target!==host) {
      boxes.set(target,{width:Math.round(contentRect.width),height:Math.round(contentRect.height)});
    }
    measure();
  }) : undefined;
  observer?.observe(host);
  return {
    initial,
    // React mantém os nós em interações normais. Só trocamos as observações
    // se houver uma área nova, removida ou substituída pelo programa.
    sync() {
      if (!native || !host.shadowRoot) return;
      const next=Array.from(host.shadowRoot.querySelectorAll<HTMLElement>('[data-eagle-chart]'));
      if (nodes.length===next.length && nodes.every((node,i)=>node===next[i])) return;
      for (const node of nodes) if (!next.includes(node)) observer?.unobserve(node);
      for (const node of next) if (!nodes.includes(node)) observer?.observe(node);
      nodes=next;
      measure();
    },
    close() { observer?.disconnect(); }
  };
}
