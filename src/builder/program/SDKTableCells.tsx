import { useRef, type PointerEvent } from 'react';
import type { Cell, CellRule, Column, TableCell } from '../../eagle/advancedComponents.ts';
import { format } from './widgetFormat.ts';

export const scalar=(cell:TableCell)=>cell && typeof cell==='object'?cell.last:cell;
export function cellText(cell:TableCell,column:Column) {
  const value=scalar(cell);
  if (value==null) return '—';
  if (typeof value==='number') return format(value,column.digits,column.suffix,column.signed);
  return typeof value==='string'?value:value?'Sim':'Não';
}

function matches(rule:CellRule,value:Cell) {
  if (rule.op==='eq') return value===rule.value;
  if (rule.op==='ne') return value!==rule.value;
  if (typeof value!=='number' || typeof rule.value!=='number') return false;
  switch (rule.op) {
    case 'gt': return value>rule.value;
    case 'gte': return value>=rule.value;
    case 'lt': return value<rule.value;
    case 'lte': return value<=rule.value;
  }
}

export function cellColor(cell:TableCell,column:Column) {
  const value=scalar(cell);
  const rule=column.rules.find(r=>matches(r,value));
  if (rule) return rule.color;
  if (column.color) return column.color;
  if (column.signed && typeof value==='number' && value!==0)
    return value>0?'var(--eagle-positive)':'var(--eagle-negative)';
  if (column.type!=='text' && value!==null) return 'var(--pro-accent)';
}

function Sparkline({values,label}:{values:(number|null)[];label:string}) {
  const present=values.filter(v=>v!==null);
  const low=Math.min(...present),high=Math.max(...present);
  let path='';
  values.forEach((v,i)=>{
    if (v===null) return;
    const x=values.length===1 ? 50 : i*96/(values.length-1)+2;
    const y=high===low?10:18-16*(v-low)/(high-low);
    path+=(values[i-1]==null?'M':'L')+x.toFixed(2)+' '+y.toFixed(2);
    // Pontos isolados também devem aparecer, sem unir saltos nos dados.
    if (values[i-1]==null && values[i+1]==null) path+='h0';
  });
  return <svg role="img" aria-label={label} viewBox="0 0 100 20" preserveAspectRatio="none" className="sdk-sparkline">
    <path d={path} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
  </svg>;
}

export function CellView({cell,column,label}:{cell:TableCell;column:Column;label:string}) {
  if (cell && typeof cell==='object' && cell.last!==null)
    return <Sparkline values={cell.series} label={column.label+' · '+label}/>;
  if (column.type==='progress' && typeof cell==='number') {
    const fill=Math.min(1,Math.max(0,(cell-column.min)/(column.max-column.min)));
    return <span className="sdk-progress"><i aria-hidden="true" style={{width:100*fill+'%'}}/>{label}</span>;
  }
  if (column.type==='badge' && cell!==null) return <span className="sdk-cell-badge">{label}</span>;
  return label;
}

export function ResizeHandle({column,width,resize}:{column:Column;width:number;resize:(n?:number)=>void}) {
  const drag=useRef<{id:number;start:number;width:number;zoom:number} | null>(null);
  function move(e:PointerEvent<HTMLSpanElement>) {
    const info=drag.current;
    if (info?.id===e.pointerId) resize(info.width+(e.clientX-info.start)/info.zoom);
  }
  return <span role="separator" aria-orientation="vertical" aria-label={'Largura de '+column.label} tabIndex={0}
    aria-valuenow={width} aria-valuemin={56} aria-valuemax={600}
    onPointerDown={e=>{
      if (e.button!==0) return;
      e.stopPropagation();
      const th=e.currentTarget.parentElement!;
      const zoom=th.getBoundingClientRect().width/th.offsetWidth || 1;
      drag.current={id:e.pointerId,start:e.clientX,width:th.offsetWidth||width,zoom};
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }}
    onPointerMove={move}
    onPointerCancel={()=>drag.current=null}
    onLostPointerCapture={()=>drag.current=null}
    onPointerUp={e=>{move(e);drag.current=null;}}
    onDoubleClick={()=>resize()}
    onKeyDown={e=>{
      if (!['ArrowLeft','ArrowRight','Home'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      resize(e.key==='Home'?undefined:width+(e.key==='ArrowRight'?8:-8));
    }}/>;
}
