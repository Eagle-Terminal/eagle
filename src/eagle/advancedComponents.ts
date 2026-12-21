import type { Entry } from './contract.ts';
import { list, numberOrNull, numeric, precision, record, text, widgetColor } from './widgetValues.ts';

const catalog = {
  table: {
    name: 'Tabela interativa', args: 'title, rows, columns',
    description: 'Busca e ordenação de até 2.000 objetos e 20 colunas. Use uma chave ou {key,label?,digits?,suffix?,signed?,hidden?,type?,width?,frozen?,min?,max?,color?,rules?}. type aceita text, badge, progress (min e max) ou sparkline (até 120 amostras). Exemplo de rules: [{op:"gte",value:70,color:theme.positive}]. Opções pageSize (1 a 50), sort, order (asc ou desc), groupBy, resizable, details (chaves expansíveis), rowKey, onSelect(e) com e.index original, multiSelect com onSelectionChange(e) e e.indices, menu [{id,label}] com onAction(e) e e.action.',
    example: 'ui.table("Ativos", eagle.query({fields:["symbol","sector","price","changePct","rsi14"]}), [{key:"symbol",frozen:true},"sector","price",{key:"changePct",label:"Variação",signed:true,suffix:"%"},{key:"rsi14",type:"progress",rules:[{op:"gte",value:70,color:theme.positive}]}], {sort:"changePct",order:"desc",pageSize:10,resizable:true})',
  },
  treemap: {
    name: 'Mapa de mercado', args: 'title, items',
    description: 'Até 250 blocos {label,size,value?,group?}. A área é proporcional a size positivo e a cor varia com o sinal e a intensidade de value. Opções suffix e onSelect(e) com e.index e e.value igual ao rótulo.',
    example: 'ui.treemap("Valor de mercado", eagle.query({fields:["symbol","marketCap","changePct"],filters:{marketCap:{gt:0}},limit:100}).map(r=>({label:r.symbol,size:r.marketCap,value:r.changePct})), {suffix:"%"})',
  },
  matrix: {
    name: 'Mapa de calor matricial', args: 'title, values',
    description: 'Matriz retangular de até 32 × 32 números ou null. Opções rows e columns com listas de rótulos, maxAbs para fixar a escala simétrica, suffix e onSelect(e) com e.index da linha e e.column da coluna.',
    example: 'ui.matrix("Relação", [[1,0.42],[0.42,1]], {rows:["A","B"],columns:["A","B"],maxAbs:1})',
  },
  calendar: {
    name: 'Calendário de eventos', args: 'title, entries',
    description: 'Até 500 eventos {date,label,detail?,color?}. Use datas AAAA-MM-DD. As opções month (AAAA-MM) e onSelect(e) definem o mês inicial e a ação ao selecionar um evento. e.value contém a data e e.index a posição original.',
    example: 'ui.calendar("Resultados", eagle.query({fields:["symbol","nextEarningsDate"]}).filter(r=>r.nextEarningsDate).map(r=>({label:r.symbol,date:r.nextEarningsDate})))',
  },
  plot: {
    name: 'Gráfico multissérie', args: 'title, series',
    description: 'Combine até oito séries {label,values,color?,type?,axis?}. Até 300 pontos numéricos ou null por série, alinhados por índice. type aceita line, area ou columns. axis aceita left ou right. Opções labels e onSelect(e) com e.index da posição.',
    example: 'ui.plot("Médias", [{label:"SMA 9",values:ta.sma(9).slice(-60)},{label:"EMA 21",values:ta.ema(21).slice(-60),color:theme.info}])',
  },
  tabs: {
    name: 'Abas de navegação', args: 'title, items',
    description: 'Lista de 1 a 16 textos distintos. Use options.value com o rótulo selecionado e options.onChange(e) para atualizar state. e.index informa a posição e e.value o rótulo.',
    example: 'ui.tabs("Período", ["1D","1S","1M"], {value:state.periodo ?? "1D",onChange:e=>state.periodo=e.value})',
  },
  form: {
    name: 'Formulário de parâmetros', args: 'title, fields',
    description: 'Até 24 campos {key,label?,type?,value?,min?,max?,step?,items?}. type aceita text, number, range, checkbox, date ou select. Use items no select. options.columns (1 a 4) define a grade. onChange(e) recebe e.key, e.value em texto e e.checked para checkbox.',
    example: 'ui.form("Filtros", [{key:"min",label:"Preço mínimo",type:"number",min:0,value:state.min ?? 5},{key:"ativo",label:"Em alta",type:"checkbox",value:state.ativo ?? false}], {onChange:e=>state[e.key]=e.checked ?? e.value})',
  },
};
type Kind=keyof typeof catalog;
export const advancedComponents:readonly Entry[]=Object.entries(catalog).map(([kind,info])=>({
  id:'ui.'+kind, name:info.name, aliases:[kind], category:'Painel visual',kind:'component',status:'available',type:'JSX',
  signature:'ui.'+kind+'('+info.args+', options?)', example:info.example, description:info.description,
}));
export const isAdvanced=(kind:unknown):kind is Kind=>typeof kind==='string' && Object.hasOwn(catalog,kind);

export type Cell=string|number|boolean|null;
export type TableCell=Cell|{series:(number|null)[];last:number|null};
export type CellRule={op:'eq'|'ne'|'gt'|'gte'|'lt'|'lte';value:Cell;color:string};
export type Column={
  key:string;label:string;digits:number;suffix:string;signed:boolean;hidden:boolean;
  type:'text'|'badge'|'progress'|'sparkline';min:number;max:number;color?:string;
  width?:number;frozen:boolean;rules:CellRule[];
};
export type Tile={label:string;group:string;size:number;value:number|null};
export type PlotLine={label:string;type:'area'|'columns'|'line';axis:'left'|'right';color?:string;values:(number|null)[]};
export type Control={
  key:string;label:string;type:'text'|'number'|'range'|'checkbox'|'select'|'date';value:string|boolean;
  min?:number;max?:number;step?:number;items?:string[];
};
export type AdvancedWidget={advanced:true;title:string;color?:string;digits:number;action?:number} & (
  | {kind:'table';columns:Column[];cells:TableCell[][];sort:number;descending:boolean;group:number;pageSize:number;
    primary:number;resizable:boolean;multiSelect:boolean;selectionAction?:number;details:number[];
    menu:{id:string;label:string}[];menuAction?:number}
  | {kind:'treemap';items:Tile[];suffix:string}
  | {kind:'matrix';cells:(number|null)[][];rows:string[];columns:string[];maxAbs:number;suffix:string}
  | {kind:'calendar';month?:string;entries:{date:string;label:string;color?:string;detail?:string}[]}
  | {kind:'plot';series:PlotLine[];labels:string[]}
  | {kind:'tabs';items:string[];selected:string}
  | {kind:'form';fields:Control[];columns:number}
);
export type Model<K extends Kind>=Extract<AdvancedWidget,{kind:K}>;

function checkKeys(object:Record<string,unknown>,allowed:string[]) {
  for (const key of Object.keys(object)) if (!allowed.includes(key)) throw Error('Opção sem suporte: '+key+'.');
}
function integer(value:unknown,min:number,max:number) {
  const n=numeric(value);
  if (!Number.isSafeInteger(n) || n<min || n>max) throw Error('Use inteiro entre '+min+' e '+max+'.');
  return n;
}
function bool(value:unknown) {
  if (typeof value!=='boolean') throw Error('Use true ou false.');
  return value;
}
function choice<T extends string>(value:unknown,keys:readonly T[]):T {
  if (typeof value==='string' && keys.includes(value as T)) return value as T;
  throw Error('Escolha uma opção de '+keys.join(', ')+'.');
}
function id(value:unknown) {
  const key=text(value);
  if (['__proto__','prototype','constructor'].includes(key)) throw Error('Chave reservada.');
  return key;
}
function distinct(keys:string[]) {
  if (!keys.length || keys.length!==new Set(keys).size) throw Error('Use uma lista não vazia com chaves distintas.');
  return keys;
}
function labels(value:unknown,n:number) {
  if (value===undefined) return Array.from({length:n},(_,i)=>String(i+1));
  const result=Array.from(list(value,n),v=>text(v));
  if (result.length!==n) throw Error('Informe um rótulo por posição.');
  return result;
}
function iso(value:unknown) {
  const date=text(value,10);
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date) throw Error('Use data válida em AAAA-MM-DD.');
  return date;
}
const suffix=(value:unknown)=>value===undefined || value==='' ? '' : text(value,12);

function column(value:unknown,digits:number):Column {
  const obj=typeof value==='string' ? {key:value} : record(value);
  const type=choice(obj.type??'text',['text','badge','progress','sparkline']);
  checkKeys(obj,['key','label','digits','suffix','signed','hidden','width','frozen','type','color','rules',
    ...(type==='progress'?['min','max']:[])]);
  const key=id(obj.key);
  const min=numeric(obj.min??0),max=numeric(obj.max??100);
  if (min>=max) throw Error('Use min menor que max em progress.');
  const rules=Array.from(list(obj.rules??[],12),(entry):CellRule=>{
    const rule=record(entry);
    checkKeys(rule,['op','value','color']);
    const op=choice(rule.op,['eq','ne','gt','gte','lt','lte']);
    const value=op==='eq' || op==='ne' ? scalar(rule.value) : numeric(rule.value);
    const color=widgetColor(rule.color);
    if (!color) throw Error('Informe color em cada regra de ui.table.');
    return {op,value,color};
  });
  return {key,label:text(obj.label??key),digits:precision(obj.digits??digits),suffix:suffix(obj.suffix),
    signed:bool(obj.signed??false),hidden:bool(obj.hidden??false),type,min,max,color:widgetColor(obj.color),rules,
    width:obj.width===undefined?undefined:integer(obj.width,56,600),frozen:bool(obj.frozen??false)};
}
function scalar(value:unknown):Cell {
  if (typeof value==='boolean' || value==='') return value;
  return typeof value==='string'?text(value,256):numberOrNull(value);
}
function tableCell(row:Record<string,unknown>,{key,type}:Column):TableCell {
  if (!Object.hasOwn(row,key)) throw Error('Campo ausente em ui.table: '+key+'. Para dados ausentes use null.');
  const value=row[key];
  if (type==='progress') return numberOrNull(value);
  if (type!=='sparkline' || value===null) return scalar(value);
  const series=Array.from(list(value,120),numberOrNull);
  return {series,last:series.findLast(n=>n!==null)??null};
}

function control(value:unknown):Control {
  const field=record(value);
  const key=id(field.key),label=text(field.label??key);
  const type=choice(field.type??'text',['text','number','range','checkbox','date','select']);
  const numericField=type==='number' || type==='range';
  const allowed=['key','label','type','value'];
  if (numericField) allowed.push('min','max','step');
  if (type==='select') allowed.push('items');
  checkKeys(field,allowed);
  if (type==='checkbox') return {key,label,type,value:bool(field.value??false)};
  if (type==='select') {
    const items=distinct(Array.from(list(field.items,100),item=>text(item)));
    return {key,label,type,items,value:choice(field.value??items[0],items)};
  }
  if (numericField) {
    const min=field.min===undefined ? type==='range'?0:undefined : numeric(field.min);
    const max=field.max===undefined ? type==='range'?100:undefined : numeric(field.max);
    const step=field.step===undefined ? undefined : numeric(field.step);
    if ((step!==undefined && step<=0) || (min!==undefined && max!==undefined && min>=max)) throw Error('Revise min, max e step.');
    const current=field.value??(type==='range'?min:'');
    if (current!=='' || type==='range') {
      if (typeof current==='string' && !/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(current)) throw Error('Use value numérico.');
      numeric(typeof current==='string' ? Number(current) : current);
    }
    return {key,label,type,min,max,step,value:String(current)};
  }
  const current=field.value??'';
  if (typeof current!=='string' || current.length>256) throw Error('Use texto de até 256 caracteres.');
  return {key,label,type,value:type==='date' && current ? iso(current) : current};
}

const optionsByKind: Record<Kind,string[]>={
  table:['pageSize','sort','order','groupBy','digits','resizable','rowKey','multiSelect','onSelectionChange','details','menu','onAction'],
  treemap:['suffix','digits'], matrix:['rows','columns','maxAbs','suffix','digits'],
  calendar:['month'], plot:['labels','digits'], tabs:['value'], form:['columns'],
};

export function validateAdvanced(kind:Kind,args:unknown):AdvancedWidget {
  const arity=kind==='table'?3:2;
  if (!Array.isArray(args) || (args.length!==arity && args.length!==arity+1))
    throw Error('Use ui.'+kind+'('+catalog[kind].args+', options?).');
  const options=record(args.length===arity?{}:args[arity]);
  const callback=kind==='tabs' || kind==='form'?'onChange':'onSelect';
  checkKeys(options,['color',callback,...optionsByKind[kind]]);
  const action=options[callback]===undefined ? undefined : integer(options[callback],0,4999);
  const base={advanced:true as const,title:text(args[0]),color:widgetColor(options.color),digits:precision(options.digits??2),action};
  const source=args[1];
  switch (kind) {
    case 'table': {
      const columns=Array.from(list(args[2],20),x=>column(x,base.digits));
      const keys=distinct(columns.map(c=>c.key));
      if (columns.every(c=>c.hidden)) throw Error('Exiba ao menos uma coluna.');
      const index=(key:unknown)=>key===undefined ? -1 : keys.indexOf(choice(key,keys));
      const primary=options.rowKey===undefined?Math.max(0,keys.indexOf('symbol')):index(options.rowKey);
      const details=Array.from(list(options.details??[],20),id);
      if (details.length) distinct(details);
      const resizable=bool(options.resizable??false),multiSelect=bool(options.multiSelect??false);
      const selectionAction=options.onSelectionChange===undefined?undefined:integer(options.onSelectionChange,0,4999);
      if (!multiSelect && selectionAction!==undefined) throw Error('Ative multiSelect para usar onSelectionChange.');
      const menu=Array.from(list(options.menu??[],12),entry=>{
        const item=record(entry);
        checkKeys(item,['id','label']);
        return {id:id(item.id),label:text(item.label)};
      });
      if (menu.length) distinct(menu.map(item=>item.id));
      const menuAction=options.onAction===undefined?undefined:integer(options.onAction,0,4999);
      if (!!menu.length!==(menuAction!==undefined)) throw Error('Use menu e onAction juntos em ui.table.');
      const unique=options.rowKey!==undefined || multiSelect || details.length>0 || menu.length>0;
      const seen=new Set<string>();
      let samples=0;
      const cells=Array.from(list(source,2000),item=>{
        const row=record(item);
        const values=columns.map(column=>{
          const cell=tableCell(row,column);
          if (cell && typeof cell==='object' && (samples+=cell.series.length)>100000)
            throw Error('Use até 100.000 amostras de sparkline por tabela.');
          return cell;
        });
        if (unique) {
          const key=values[primary];
          if ((typeof key!=='number' && typeof key!=='string') || key==='' || seen.has(String(key)))
            throw Error('Use rowKey com texto ou número exclusivo por linha de ui.table.');
          seen.add(String(key));
        }
        return values;
      });
      return {...base,kind,columns,cells,primary,multiSelect,resizable,selectionAction,menu,menuAction,details:details.map(index),
        sort:index(options.sort),group:index(options.groupBy),
        descending:choice(options.order??'asc',['asc','desc'])==='desc',pageSize:integer(options.pageSize??15,1,50)};
    }
    case 'treemap': {
      const items=Array.from(list(source,250),item=>{
        const row=record(item);
        checkKeys(row,['label','size','value','group']);
        const size=numeric(row.size);
        if (size<=0) throw Error('Use size positivo em ui.treemap.');
        return {size,label:text(row.label),value:numberOrNull(row.value??null),group:row.group==null?'':text(row.group)};
      });
      return {...base,kind,items,suffix:suffix(options.suffix)};
    }
    case 'matrix': {
      const cells=Array.from(list(source,32),row=>Array.from(list(row,32),numberOrNull));
      const width=cells[0]?.length??0;
      if (cells.some(row=>!width || row.length!==width)) throw Error('Use uma matriz retangular.');
      const maxAbs=options.maxAbs===undefined ? Math.max(...cells.flat().map(n=>Math.abs(n??0)),0)||1 : numeric(options.maxAbs);
      if (maxAbs<=0) throw Error('Use maxAbs positivo.');
      return {...base,kind,cells,maxAbs,suffix:suffix(options.suffix),columns:labels(options.columns,width),rows:labels(options.rows,cells.length)};
    }
    case 'calendar': {
      const entries=Array.from(list(source,500),event=>{
        const obj=record(event);
        checkKeys(obj,['date','label','detail','color']);
        return {date:iso(obj.date),label:text(obj.label),detail:obj.detail==null?undefined:text(obj.detail,160),color:widgetColor(obj.color)};
      });
      const month=options.month===undefined ? entries.map(e=>e.date.slice(0,7)).sort()[0] : iso(text(options.month,7)+'-01').slice(0,7);
      return {...base,kind,entries,month};
    }
    case 'plot': {
      const series=Array.from(list(source,8),entry=>{
        const obj=record(entry);
        checkKeys(obj,['label','type','axis','color','values']);
        return {label:text(obj.label),type:choice(obj.type??'line',['line','columns','area']),axis:choice(obj.axis??'left',['left','right']),
          color:widgetColor(obj.color),values:Array.from(list(obj.values,300),numberOrNull)};
      });
      distinct(series.map(s=>s.label));
      const length=series[0].values.length;
      if (series.some(s=>s.values.length!==length)) throw Error('Use séries do mesmo tamanho.');
      return {...base,kind,series,labels:labels(options.labels,length)};
    }
    case 'tabs': {
      const items=distinct(Array.from(list(source,16),v=>text(v)));
      return {...base,kind,items,selected:choice(options.value??items[0],items)};
    }
    case 'form': {
      const fields=Array.from(list(source,24),control);
      distinct(fields.map(f=>f.key));
      return {...base,kind,fields,columns:integer(options.columns??2,1,4)};
    }
  }
}

export function advancedCost(data:AdvancedWidget) {
  // A tabela só monta a página visível. O gráfico agrupa os segmentos em paths SVG.
  switch (data.kind) {
    case 'table': {
      const perRow=data.columns.reduce((n,c)=>n+(c.type==='text'?3:c.type==='badge'?4:5),6)
        +(data.multiSelect?2:0)+(data.menu.length?3:0)+(data.details.length?5+data.details.length*3:0);
      return 60+data.menu.length*2+data.columns.length*(data.resizable?9:8)+Math.min(data.pageSize,data.cells.length)*perRow;
    }
    case 'matrix': return 40+data.rows.length*4+data.columns.length*2+data.rows.length*data.columns.length*4;
    case 'calendar': return 350+data.entries.length*5;
    case 'treemap': return 30+data.items.length*6;
    case 'plot': return 90+data.series.length*12;
    case 'form': return 10+data.fields.reduce((sum,f)=>sum+5+2*(f.items?.length??0),0);
    case 'tabs': return 12+data.items.length*3;
  }
}
