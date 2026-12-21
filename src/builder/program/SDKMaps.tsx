import { useMemo, useState } from 'react';
import type { WidgetProps } from './AdvancedWidget.tsx';
import { format } from './widgetFormat.ts';

function tint(value:number|null,scale:number) {
  if (value==null) return 'repeating-linear-gradient(45deg, transparent 0 3px, var(--eagle-border) 3px 4px)';
  if (!value) return 'var(--eagle-surface)';
  const color=value>0?'var(--eagle-positive)':'var(--eagle-negative)';
  return 'color-mix(in srgb,'+color+' '+(8+Math.min(1,Math.abs(value)/scale)*36)+'%,var(--eagle-background))';
}

export function Matrix({data,emit}:WidgetProps<'matrix'>) {
  const scale=format(data.maxAbs,data.digits,data.suffix);
  return <>
    <header>
      <strong>{data.title}</strong>
      <span style={{color:'var(--eagle-negative)'}}>−{scale}</span>
      <span className="sdk-gradient" />
      <span style={{color:'var(--eagle-positive)'}}>+{scale}</span>
    </header>
    {!data.cells.length ? <div className="panel-empty">Sem dados.</div> :
      <div className="panel-scroll">
        <table className="sdk-matrix" aria-label={data.title}>
          <thead><tr><th/>{data.columns.map((label,j)=><th key={j} scope="col">{label}</th>)}</tr></thead>
          <tbody>{data.cells.map((row,index)=><tr key={index}>
            <th scope="row">{data.rows[index]}</th>
            {row.map((n,column)=>{
              const label=format(n,data.digits,data.suffix);
              const title=data.rows[index]+' × '+data.columns[column]+' · '+label;
              return <td key={column} title={title} style={{background:tint(n,data.maxAbs)}}>
                {emit?<button type="button" aria-label={title} onClick={()=>emit({index,column,value:String(n??'')})}>{label}</button>:label}
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>}
  </>;
}

type Box={x:number;y:number;w:number;h:number};
type Weight={size:number};
// Subdivisão binária pelo lado mais longo, com os blocos mais pesados primeiro.
function partition<T extends Weight>(items:T[],box:Box,place:(item:T,area:Box)=>void) {
  const sorted=items.slice().sort((a,b)=>b.size-a.size);
  function divide(start:number,end:number,rect:Box) {
    if (end-start===1) return place(sorted[start],rect);
    let sum=0;
    for (let i=start;i<end;i++) sum+=sorted[i].size;
    let left=sorted[start].size,mid=start+1;
    while (mid<end-1 && Math.abs(sum/2-left-sorted[mid].size)<Math.abs(sum/2-left)) left+=sorted[mid++].size;
    const axis=rect.w*1.65>rect.h?'x':'y';
    const side=axis==='x'?'w':'h';
    const length=rect[side]*(left/sum);
    divide(start,mid,{...rect,[side]:length});
    divide(mid,end,{...rect,[axis]:rect[axis]+length,[side]:rect[side]-length});
  }
  if (items.length) divide(0,items.length,box);
}

export function treeLayout(items:readonly {size:number;group:string}[]):Box[] {
  const groups=new Map<string,{size:number;members:{size:number;index:number}[]}>();
  const layout:Box[]=[];
  items.forEach(({size,group},index)=>{
    const g=groups.get(group)??{size:0,members:[]};
    g.members.push({size,index});
    g.size+=size;
    groups.set(group,g);
  });
  partition([...groups.values()],{x:0,y:0,w:100,h:100},(group,box)=>{
    partition(group.members,box,({index},area)=>{layout[index]=area;});
  });
  return layout;
}

export function Treemap({data,emit}:WidgetProps<'treemap'>) {
  const [focus,setFocus]=useState(0);
  const layout=useMemo(()=>treeLayout(data.items),[data.items]);
  const scale=Math.max(...data.items.map(item=>Math.abs(item.value??0)))||1;
  const summary=(item:typeof data.items[number])=>
    [item.group,item.label,format(item.value,data.digits,data.suffix,true),'Peso '+format(item.size,data.digits)].filter(Boolean).join(' · ');
  const active=data.items[focus]??data.items[0];
  return <>
    <header><strong>{data.title}</strong>{active && <span>{summary(active)}</span>}</header>
    {!active ? <div className="panel-empty">Sem dados.</div> :
      <div className="sdk-treemap">
        {data.items.map((item,index)=>{
          const box=layout[index],title=summary(item);
          return <button type="button" key={index} aria-label={title} title={title} aria-pressed={index===focus}
            onFocus={()=>setFocus(index)} onPointerEnter={()=>setFocus(index)}
            onClick={()=>{setFocus(index);emit?.({index,value:item.label});}}
            style={{left:box.x+'%',top:box.y+'%',width:box.w+'%',height:box.h+'%',background:tint(item.value,scale)}}>
            {box.w>=9 && box.h>=8 && <b>{item.label}</b>}
            {box.w>=14 && box.h>=18 && <span>{format(item.value,data.digits,data.suffix,true)}</span>}
          </button>;
        })}
      </div>}
  </>;
}

const monthName=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
const weekdays=['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
export function Calendar({data,emit}:WidgetProps<'calendar'>) {
  const [month,setMonth]=useState(data.month);
  const [filter,setFilter]=useState('');
  const events=useMemo(()=>data.entries.map((entry,index)=>({...entry,index})).filter(e=>e.date.startsWith(month??''))
    .sort((a,b)=>a.date.localeCompare(b.date)),[data.entries,month]);
  if (!month) return <><header><strong>{data.title}</strong></header><div className="panel-empty">Nenhum evento.</div></>;
  const first=new Date(month+'-01T00:00:00Z');
  const blanks=(first.getUTCDay()+6)%7;
  const length=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const counts=new Map<string,number>();
  for (const e of events) counts.set(e.date,(counts.get(e.date)??0)+1);
  function move(delta:number) {
    const current=new Date(first);
    current.setUTCMonth(first.getUTCMonth()+delta);
    setFilter('');
    setMonth(current.toISOString().slice(0,7));
  }
  const visible=filter?events.filter(e=>e.date===filter):events;
  return <>
    <header>
      <strong>{data.title}</strong>
      <button type="button" aria-label="Mês anterior" disabled={month==='1000-01'} onClick={()=>move(-1)}>‹</button>
      <span aria-live="polite">{monthName.format(first)}</span>
      <button type="button" aria-label="Próximo mês" disabled={month==='9999-12'} onClick={()=>move(1)}>›</button>
    </header>
    <div className="sdk-calendar">
      {weekdays.map(d=><span key={d}>{d}</span>)}
      {Array.from({length},(_,i)=>{
        const date=month+'-'+String(i+1).padStart(2,'0'),n=counts.get(date);
        return <button type="button" key={date} style={i===0?{gridColumn:blanks+1}:undefined} disabled={!n}
          aria-label={date+' · '+(n===1?'1 evento':(n??0)+' eventos')} aria-pressed={date===filter} onClick={()=>setFilter(filter===date?'':date)}>
          {i+1}{n && <small>{n}</small>}
        </button>;
      })}
    </div>
    <footer><span>{visible.length===1?'1 evento':visible.length+' eventos'}</span>
      {filter && <button type="button" onClick={()=>setFilter('')}>Mês inteiro</button>}
    </footer>
    <div className="sdk-agenda panel-scroll">
      {visible.map(({index,label,date,detail,color})=>{
        const body=<><time dateTime={date}>{date.slice(8)}/{date.slice(5,7)}</time><strong>{label}</strong>{detail && <span>{detail}</span>}</>;
        const style={borderLeftColor:color??'var(--pro-accent)'};
        return emit ? <button type="button" key={index} style={style} onClick={()=>emit({index,key:label,value:date})}>{body}</button> :
          <div key={index} style={style}>{body}</div>;
      })}
    </div>
  </>;
}
