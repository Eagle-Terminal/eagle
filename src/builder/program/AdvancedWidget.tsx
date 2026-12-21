import { useEffect, useState, type ChangeEvent } from 'react';
import type { AdvancedWidget, Control, Model } from '../../eagle/advancedComponents.ts';
import { Calendar, Matrix, Treemap } from './SDKMaps.tsx';
import { Plot } from './SDKPlot.tsx';
import { advancedCSS } from './advancedStyles.ts';
import { Table } from './SDKTable.tsx';

type Selection={index:number;column?:number;key?:string;value:string;checked?:boolean};
export type Emit=(selection:Selection)=>void;
export type AdvancedProps={data:AdvancedWidget;send?:(event:(Selection & {id:number;action?:string})|{id:number;indices:number[]})=>void};
export type WidgetProps<K extends AdvancedWidget['kind']>={data:Model<K>;emit?:Emit};

function Field({field,index,emit}:{field:Control;index:number;emit?:Emit}) {
  const {label,key,type,min,max,step,items}=field;
  const [value,setValue]=useState(field.value);
  useEffect(()=>setValue(field.value),[field.value]);
  function change(e:ChangeEvent<HTMLInputElement|HTMLSelectElement>) {
    const checked=type==='checkbox'?(e.currentTarget as HTMLInputElement).checked:undefined;
    const raw=checked===undefined?e.currentTarget.value:String(checked);
    setValue(checked??raw);
    emit?.({key,value:raw,index,checked});
  }
  const input={onChange:change,'aria-label':label};
  if (type==='checkbox') return <label className="sdk-toggle">
    <input {...input} type="checkbox" checked={value===true}/>{label}
  </label>;
  return <label>{label}{type==='range' && <output>{value}</output>}
    {type==='select' ? <select {...input} value={String(value)}>{items!.map(v=><option key={v}>{v}</option>)}</select>:
      <input {...input} value={String(value)} type={type} min={min} max={max} step={step??(type==='number'?'any':undefined)} maxLength={type==='text'?256:undefined}/>}
  </label>;
}
function Form({data,emit}:WidgetProps<'form'>) {
  return <><header><strong>{data.title}</strong></header>
    <div className="sdk-form" data-columns={data.columns} style={{gridTemplateColumns:'repeat('+data.columns+',minmax(0,1fr))'}}>
      {data.fields.map((field,index)=><Field key={field.key+':'+field.type} field={field} index={index} emit={emit}/>)}
    </div>
  </>;
}
function Tabs({data,emit}:WidgetProps<'tabs'>) {
  const [selected,setSelected]=useState(data.selected);
  useEffect(()=>setSelected(data.selected),[data.selected]);
  return <header role="group" aria-label={data.title}>
    <strong>{data.title}</strong>
    {data.items.map((item,index)=><button type="button" key={item} aria-pressed={selected===item}
      onClick={()=>{setSelected(item);emit?.({index,value:item});}}>{item}</button>)}
  </header>;
}

// Preserve a interação quando só os valores mudam. Reinicie se o esquema mudar.
function Body({data,send}:AdvancedProps) {
  const {action}=data;
  const emit:Emit|undefined=send && action!==undefined ? e=>send({...e,id:action}) : undefined;
  switch(data.kind) {
    case 'table': return <Table data={data} emit={emit} send={send}
      key={JSON.stringify([data.columns,data.sort,data.descending,data.group,data.pageSize,data.primary,data.multiSelect,data.details])}/>;
    case 'calendar': return <Calendar data={data} emit={emit} key={data.month}/>;
    case 'matrix': return <Matrix data={data} emit={emit}/>;
    case 'treemap': return <Treemap data={data} emit={emit}/>;
    case 'plot': return <Plot data={data} emit={emit} key={JSON.stringify(data.series.map(s=>s.label))}/>;
    case 'tabs': return <Tabs data={data} emit={emit} key={JSON.stringify(data.items)}/>;
    case 'form': return <Form data={data} emit={emit}/>;
  }
}
export default function Advanced({data,send}:AdvancedProps) {
  return <section className="sdk-pro" aria-label={data.title}>
    <style>{advancedCSS}</style><Body key={data.title} data={data} send={send}/>
  </section>;
}
