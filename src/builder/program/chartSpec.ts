import { numeric, record, text } from '../../eagle/widgetValues.ts';
import { chartColor, chartDefaults, chartKeys, parseChartOptions, type ChartOptions, type OptionKey } from './chartOptions.ts';
import {parseChartSync, type ChartSync} from './chartSyncSpec.ts';
import {chartTooltip, dash, drawing, expectKeys, flag, opacity, seriesStyle, width,
  type ChartDash, type ChartDrawing, type ChartTooltip, type SeriesStyle} from './chartLayers.ts';
export type {ChartDash} from './chartLayers.ts';

const chartEvents=['onCrosshairMove','onPointClick','onPointDoubleClick','onPointContextMenu',
  'onRangeSelect','onReferenceMove','onZoomChange','onSeriesToggle'] as const;
export type ChartEvent=typeof chartEvents[number];
export type ChartEventData={
  chartId:string;
  active?:boolean;
  time?:number;
  price?:number;
  cursorPrice?:number;
  cursorTime?:number;
  x?:number;
  y?:number;
  points?:{id:string;name:string;kind:ChartSeries['kind'];value:number;time?:number;strike?:number}[];
  seriesId?:string;
  referenceId?:string;
  referenceValue?:number;
  referenceAxis?:'price'|'time'|'gamma';
  visible?:boolean;
  timeRange?:Pair;
  priceRange?:Pair;
  exposure?:number;
  reset?:boolean;
};

type Pair = [number, number];
type Stroke = {width:number; dash:ChartDash};
export type LastPrice = Stroke & {label:boolean; line:boolean; color?:string; precision?:number};
type Paint = {color:string; opacity:number};
export type ChartAnnotation = Paint & (
  | (Stroke & {kind:'line'; axis:'price'|'time'|'gamma'; value:number; label?:string; id?:string; draggable?:boolean})
  | {kind:'region'; price?:Pair; time?:Pair; gamma?:Pair; label?:string}
  | {kind:'label'; price:number; axis:'time'|'gamma'; value:number; text:string}
);

export type ChartSeries = SeriesStyle & {
  kind:'line'|'histogram'|'markers';
  id?:string;
  name:string;
  points:Pair[];
  visible?:boolean;
  opacity?:number;
  dash?:ChartDash;
  lastPrice?:LastPrice;
  color?:string;
  positiveColor?:string;
  negativeColor?:string;
  width?:number;
};
export type ChartSpec = {
  id:string;
  sync?:ChartSync;
  legendHighlight?:boolean;
  handlers?:Partial<Record<ChartEvent,number>>;
  title?:string;
  options:Partial<ChartOptions>;
  editable:OptionKey[];
  series:ChartSeries[];
  annotations?:ChartAnnotation[];
  drawings?:ChartDrawing[];
  tooltip?:ChartTooltip;
  priceRange?:Pair;
  timeRange?:Pair;
  gammaLimit?:number;
  timeFormat:'minutes'|'unix'|'number'|'index';
  gammaUnit:string;
};

const seriesKinds = {
  LineSeries:'line', HorizontalHistogram:'histogram', Markers:'markers',
} as const;
const switches = {
  Grid:'grid', Crosshair:'crosshair', Tooltip:'tooltip', Legend:'legend',
} as const;
const annotationTags=['ReferenceLine','Region','ChartLabel'];
const layers = [...Object.keys(seriesKinds),...Object.keys(switches),'PriceAxis','TimeAxis','GammaAxis','Drawing','ChartTooltip',...annotationTags];

// As funções ficam na VM. Só eventos declarados no gráfico recebem um ID por
// revisão, inclusive para JSX definido fora de Panel e reutilizado em vários frames.
export const chartComponentsBridge = `
  const chartEvents=${JSON.stringify(chartEvents)};
  const chartComponents = Object.freeze(Object.fromEntries(
    ${JSON.stringify(['Chart',...layers])}.map(name=>[name,({children,...props})=>{
      for (const key of Object.keys(props)) {
        if (name==="Chart" && chartEvents.includes(key)) {
          if (props[key]!=null && typeof props[key]!=="function") throw Error("Use uma função em Eagle.Chart · "+key);
          continue;
        }
        if (typeof props[key]==="function") throw Error("Eagle."+name+" não recebe funções em "+key+".");
      }
      if (name==="Chart") return {toJSON(){
        const attrs={...props};
        for (const key of chartEvents) {
          if (typeof attrs[key]==="function") attrs[key]=actions.push(attrs[key])-1;
          else delete attrs[key];
        }
        return {tag:"eagle-plot",attrs,children};
      }};
      if (children.length) throw Error("Use Eagle."+name+" sem filhos.");
      // O restante das colunas OHLCV pode ultrapassar o limite de 1 MB
      // com 5.000 candles. Só repasse os campos usados para a linha.
      if (name==="LineSeries" && Array.isArray(props.data) && props.data[0]?.close!==undefined) {
        const dated=props.data[0].openTime!==undefined;
        props.data=props.data.map((bar,i)=>{
          if (!bar || bar.close===undefined || (bar.openTime!==undefined)!==dated) {
            throw Error("Candles incompatíveis em Eagle.LineSeries · ponto "+(i+1));
          }
          return {openTime:bar.openTime,close:bar.close};
        });
      }
      return {tag:"eagle-layer",attrs:props,kind:name};
    }])
  ));
`;

function range(value:unknown, label:string):Pair {
  if (!Array.isArray(value) || value.length!==2) throw Error('Use [mínimo, máximo] em '+label+'.');
  const [a,b]=value.map(numeric);
  if (a>=b) throw Error('O mínimo deve ser menor que o máximo em '+label+'.');
  return [a,b];
}

function limit(value:unknown) {
  const n=numeric(value);
  if (n<=0) throw Error('O limite de exposição deve ser positivo.');
  return n;
}

function format(value:unknown) {
  if (value==='index' || value==='minutes' || value==='unix' || value==='number') return value;
  throw Error('Use index, minutes, unix ou number no eixo de tempo.');
}

function unit(value:unknown) {
  return value==='' ? '' : text(value,12);
}

function editableKeys(editable:unknown):OptionKey[] {
  if (editable===undefined || editable===true) return [...chartKeys];
  if (editable===false) return [];
  if (!Array.isArray(editable) || editable.length>chartKeys.length ||
      editable.some(k=>typeof k!=='string' || !Object.hasOwn(chartDefaults,k)) ||
      new Set(editable).size!==editable.length) {
    throw Error('Em editable, use true, false ou uma lista de configurações válidas sem repetições.');
  }
  return [...editable];
}

// Todas as séries chegam ao desenho como [x, y]. A linha usa o tempo em x.
// As demais usam a exposição em x e o preço de exercício em y.
function point(value:unknown, index:number, line:boolean):Pair {
  if (line && typeof value==='number') return [index,numeric(value)];
  if (Array.isArray(value) && value.length===2) {
    const [a,b]=value.map(numeric);
    return line ? [a,b] : [b,a];
  }
  const p=record(value);
  if (line && 'close' in p) {
    expectKeys(p,['close','openTime'],'LineSeries');
    return [p.openTime===undefined ? index : numeric(p.openTime),numeric(p.close)];
  }
  if (Object.keys(p).length===2) {
    if ('x' in p && 'y' in p) return [numeric(p.x),numeric(p.y)];
    if (line && 'time' in p && 'value' in p) return [numeric(p.time),numeric(p.value)];
    if (line && 'minute' in p && 'price' in p) return [numeric(p.minute),numeric(p.price)];
    if (!line && 'strike' in p && ('value' in p || 'gex' in p)) {
      return [numeric(p.value ?? p.gex),numeric(p.strike)];
    }
  }
  throw Error(line ? 'Use um número ou [tempo, preço].' : 'Use [strike, exposição].');
}

function lastPrice(value:unknown):LastPrice {
  const a=value===true ? {} : record(value);
  expectKeys(a,['label','line','color','width','dash','precision'],'LineSeries.lastPrice');
  const result:LastPrice={
    label:a.label===undefined || flag(a.label,'lastPrice.label'),
    line:a.line===undefined || flag(a.line,'lastPrice.line'),
    width:a.width===undefined ? 1 : width(a.width),
    dash:a.dash===undefined ? 'dotted' : dash(a.dash),
  };
  if (a.color!==undefined) result.color=chartColor(a.color);
  if (a.precision!==undefined) {
    const n=numeric(a.precision);
    if (!Number.isInteger(n) || n<0 || n>8) throw Error('Use precision inteira de 0 a 8 em lastPrice.');
    result.precision=n;
  }
  return result;
}

function annotation(tag:string,a:Record<string,unknown>):ChartAnnotation {
  const paint={
    color:chartColor(a.color===undefined ? 'accent' : a.color),
    opacity:a.opacity===undefined ? (tag==='Region'?0.12:1) : opacity(a.opacity),
  };
  if (tag==='ChartLabel') {
    expectKeys(a,['price','time','gamma','text','color','opacity'],tag);
    if ((a.time===undefined)===(a.gamma===undefined)) throw Error('Informe time ou gamma em Eagle.ChartLabel.');
    return {...paint,kind:'label',text:text(a.text),price:numeric(a.price),
      axis:a.time!==undefined ? 'time' : 'gamma',value:numeric(a.time ?? a.gamma)};
  }
  const label=a.label===undefined ? undefined : text(a.label);
  if (tag==='Region') {
    expectKeys(a,['price','time','gamma','label','color','opacity'],tag);
    if (a.time!==undefined && a.gamma!==undefined) throw Error('Escolha time ou gamma em Eagle.Region.');
    if (a.time===undefined && a.gamma===undefined && a.price===undefined)
      throw Error('Informe price, time ou gamma em Eagle.Region.');
    return {...paint,kind:'region',label,price:a.price===undefined?undefined:range(a.price,'price'),
      time:a.time===undefined?undefined:range(a.time,'time'),gamma:a.gamma===undefined?undefined:range(a.gamma,'gamma')};
  }
  expectKeys(a,['id','draggable','axis','value','label','color','width','opacity','dash'],tag);
  const axis=a.axis===undefined?'price':a.axis;
  if (axis!=='price' && axis!=='time' && axis!=='gamma') throw Error('Use price, time ou gamma em axis de Eagle.ReferenceLine.');
  const draggable=a.draggable!==undefined && flag(a.draggable,'draggable');
  if ((draggable || a.id!==undefined) && (typeof a.id!=='string' || !/^[\w-]{1,48}$/.test(a.id) || Object.hasOwn(Object.prototype,a.id)))
    throw Error('Informe um id em Eagle.ReferenceLine com até 48 letras ASCII, números, hífens ou sublinhados.');
  return {...paint,kind:'line',id:a.id as string|undefined,draggable,label,axis,value:numeric(a.value),width:a.width===undefined ? 1 : width(a.width),
    dash:a.dash===undefined ? 'dashed' : dash(a.dash)};
}

const seriesNames={line:'Preço',histogram:'Exposição',markers:'Marcadores'};
function readSeries(tag:keyof typeof seriesKinds, attrs:Record<string,unknown>, series:ChartSeries[],
  order:Map<ChartSeries,number[]>):ChartSeries {
  const kind=seriesKinds[tag];
  const timed=kind==='line' || kind==='markers' && attrs.axis==='time';
  const {data}=attrs;
  if (!Array.isArray(data) || data.length>5000) throw Error('Use data com até 5.000 pontos em Eagle.'+tag+'.');
  const n=1+series.filter(s=>s.kind===kind).length;
  const name=text(attrs.name ?? attrs.label ?? seriesNames[kind]+(n===1?'':' '+n),80);
  const points=data.map((p,i)=>{
    try { return point(p,i,timed); }
    catch(e) { throw Error('Eagle.'+tag+' · '+name+' · ponto '+(i+1)+' · '+(e as Error).message); }
  });
  // A mesma permutação ordena tempo, cores e colunas extras da dica.
  const indices=timed && points.some(([time],i)=>i>0 && time<points[i-1][0])
    ? points.map((_,i)=>i).sort((a,b)=>points[a][0]-points[b][0]) : undefined;
  const result:ChartSeries={kind,name,points:indices?indices.map(i=>points[i]):points,
    ...seriesStyle(tag,attrs,data.length,indices)};
  if (indices) order.set(result,indices);
  if (attrs.id!==undefined) {
    const id=attrs.id;
    if (typeof id!=='string' || !/^[\w-]{1,48}$/.test(id) || Object.hasOwn(Object.prototype,id))
      throw Error('Em id de Eagle.'+tag+' use até 48 letras ASCII, números, hífens ou sublinhados.');
    if (series.some(s=>s.id===id)) throw Error('Use um id diferente por série · '+id);
    result.id=id;
  }
  if (attrs.visible!==undefined) result.visible=flag(attrs.visible,'visible');
  if (attrs.opacity!==undefined) result.opacity=opacity(attrs.opacity);
  if (attrs.dash!==undefined) result.dash=dash(attrs.dash);
  if (attrs.lastPrice!==undefined && attrs.lastPrice!==false) result.lastPrice=lastPrice(attrs.lastPrice);
  if (attrs.color!==undefined) result.color=chartColor(attrs.color);
  if (attrs.positiveColor!==undefined) result.positiveColor=chartColor(attrs.positiveColor);
  if (attrs.negativeColor!==undefined) result.negativeColor=chartColor(attrs.negativeColor);
  if (attrs.width!==undefined) result.width=width(attrs.width,kind==='histogram'?24:6);
  return result;
}

// Uma cor ou espessura de série única também pode ser ajustada nas
// preferências. Em séries múltiplas os atributos individuais prevalecem.
function seriesDefaults({series,options}:ChartSpec) {
  const lines=series.filter(s=>s.kind==='line');
  if (lines.length===1) {
    const line=lines[0];
    if (line.color!==undefined) options.lineColor=line.color;
    if (line.width!==undefined) options.lineWidth=line.width;
    delete line.color;
    delete line.width;
  }
  const histograms=series.filter(s=>s.kind==='histogram');
  if (histograms.length===1) {
    const bars=histograms[0];
    if (bars.positiveColor!==undefined) options.positiveColor=bars.positiveColor;
    if (bars.negativeColor!==undefined) options.negativeColor=bars.negativeColor;
    delete bars.positiveColor;
    delete bars.negativeColor;
  }
}

export function validateChart(attrs:unknown,children:unknown,ordinal:number):ChartSpec {
  const {id:identifier,key,title,settings,editable,priceRange,timeRange,timeFormat,gammaLimit,gammaUnit,syncGroup,sync,legendHighlight,...direct}=record(attrs);
  const id=identifier===undefined ? (typeof key==='string' || typeof key==='number' ? String(key) : 'chart'+ordinal) : identifier;
  if (typeof id!=='string' || !/^[\w-]{1,48}$/.test(id) || Object.hasOwn(Object.prototype,id)) {
    throw Error('Em id de Eagle.Chart use até 48 letras ASCII, números, hífens ou sublinhados.');
  }
  if (!Array.isArray(children) || children.length>352) throw Error('Use até 32 elementos, 64 anotações e 256 desenhos em Eagle.Chart.');
  const handlers:NonNullable<ChartSpec['handlers']>={};
  for (const event of chartEvents) {
    if (!Object.hasOwn(direct,event)) continue;
    const handler=direct[event];
    if (typeof handler!=='number' || !Number.isSafeInteger(handler) || handler<0) throw Error('Ação de gráfico inválida · '+event);
    handlers[event]=handler;
    delete direct[event];
  }
  const options={...(settings===undefined ? {} : parseChartOptions(settings)),...parseChartOptions(direct)};
  const spec:ChartSpec={
    id, options, editable:editableKeys(editable), series:[],
    timeFormat:timeFormat===undefined ? 'index' : format(timeFormat),
    gammaUnit:gammaUnit===undefined ? '' : unit(gammaUnit),
  };
  const link=parseChartSync(syncGroup,sync);
  if (link) spec.sync=link;
  if (legendHighlight!==undefined) spec.legendHighlight=flag(legendHighlight,'legendHighlight');
  if (Object.keys(handlers).length) spec.handlers=handlers;
  if (title!==undefined) spec.title=text(title,100);
  if (priceRange!==undefined) spec.priceRange=range(priceRange,'priceRange');
  if (timeRange!==undefined) spec.timeRange=range(timeRange,'timeRange');
  if (gammaLimit!==undefined) spec.gammaLimit=limit(gammaLimit);
  let count=0, vertices=0, explicitTime=timeFormat!==undefined;
  const order=new Map<ChartSeries,number[]>();
  let tooltip:Record<string,unknown>|undefined;
  const seen=new Set<string>();
  const sides=new Set<ChartOptions['priceAxis']|undefined>();
  for (const child of children) {
    const layer=record(child);
    const tag=layer.kind;
    if (layer.tag!=='eagle-layer' || typeof tag!=='string' || !layers.includes(tag)) {
      throw Error('Use somente séries, eixos, anotações e controles de gráfico dentro de Eagle.Chart.');
    }
    expectKeys(layer,['tag','kind','attrs'],'Chart');
    const a=record(layer.attrs);
    if (tag==='Drawing') {
      const entries=spec.drawings??=[];
      if (entries.length>=256) throw Error('Use até 256 desenhos em Eagle.Chart.');
      const item=drawing(a);
      vertices+=item.points.length;
      if (vertices>5000) throw Error('Use até 5.000 vértices em Eagle.Drawing por gráfico.');
      entries.push(item);
      continue;
    }
    if (annotationTags.includes(tag)) {
      const entries=spec.annotations??=[];
      if (entries.length>=64) throw Error('Use até 64 anotações em Eagle.Chart.');
      const item=annotation(tag,a);
      if (item.kind==='line' && item.id) {
        if (entries.some(d=>d.kind==='line' && d.id===item.id)) throw Error('Use um id diferente por linha de referência.');
        if (item.draggable && handlers.onReferenceMove===undefined)
          throw Error('Defina onReferenceMove em Eagle.Chart para mover referências com draggable.');
      }
      entries.push(item);
      continue;
    }
    if (Object.hasOwn(seriesKinds,tag)) {
      if (spec.series.length>=16) throw Error('Use até 16 séries em Eagle.Chart.');
      const series=readSeries(tag as keyof typeof seriesKinds,a,spec.series,order);
      if (!explicitTime && (series.kind==='line' || series.axis==='time') && Array.isArray(a.data) && a.data[0]?.openTime!==undefined) {
        spec.timeFormat='unix';
      }
      count+=series.points.length;
      if (count>20000) throw Error('Use até 20.000 pontos por gráfico.');
      spec.series.push(series);
      continue;
    }
    if (seen.has(tag) && tag!=='PriceAxis') throw Error('Use apenas um Eagle.'+tag+' por gráfico.');
    seen.add(tag);
    if (tag==='ChartTooltip') {
      tooltip=a;
    } else if (tag==='PriceAxis') {
      expectKeys(a,['min','max','position','scale'],tag);
      if (a.min!==undefined || a.max!==undefined) spec.priceRange=range([a.min,a.max],tag);
      if (a.scale!==undefined) Object.assign(options,parseChartOptions({scale:a.scale}));
      const side=a.position===undefined ? undefined : parseChartOptions({priceAxis:a.position}).priceAxis;
      if (sides.size && !(sides.size===1 && ((side==='left' && sides.has('right')) ||
          (side==='right' && sides.has('left'))))) throw Error('Use um Eagle.PriceAxis para cada lado com position="left" e position="right".');
      sides.add(side);
      if (side!==undefined) options.priceAxis=sides.size===2 ? 'both' : side;
    } else if (tag==='TimeAxis') {
      expectKeys(a,['min','max','position','format'],tag);
      if (a.min!==undefined || a.max!==undefined) spec.timeRange=range([a.min,a.max],tag);
      if (a.format!==undefined) {
        spec.timeFormat=format(a.format);
        explicitTime=true;
      }
      if (a.position!==undefined) Object.assign(options,parseChartOptions({timeAxis:a.position}));
    } else if (tag==='GammaAxis') {
      expectKeys(a,['position','unit','limit'],tag);
      if (a.limit!==undefined) spec.gammaLimit=limit(a.limit);
      if (a.unit!==undefined) spec.gammaUnit=unit(a.unit);
      if (a.position!==undefined) Object.assign(options,parseChartOptions({gammaAxis:a.position}));
    } else {
      expectKeys(a,['visible'],tag);
      const option=switches[tag as keyof typeof switches];
      Object.assign(options,parseChartOptions({[option]:a.visible===undefined ? true : a.visible}));
    }
  }
  if (children.length-(spec.annotations?.length ?? 0)-(spec.drawings?.length ?? 0)>32)
    throw Error('Use até 32 elementos, 64 anotações e 256 desenhos em Eagle.Chart.');
  if (tooltip) spec.tooltip=chartTooltip(tooltip,spec.series,order);
  if (spec.timeFormat==='unix' && (spec.timeRange?.some(t=>Math.abs(t)>8.64e15) ||
      spec.annotations?.some(a=>a.kind==='region' ? a.time?.some(t=>Math.abs(t)>8.64e15) :
        a.axis==='time' && Math.abs(a.value)>8.64e15) ||
      spec.drawings?.some(d=>d.axis==='time' && d.points.some(([t])=>Math.abs(t)>8.64e15)) ||
      spec.series.some(s=>(s.kind==='line' || s.axis==='time') && s.points.some(([t])=>Math.abs(t)>8.64e15)))) {
    throw Error('Em unix, use data válida em milissegundos UTC.');
  }
  seriesDefaults(spec);
  return spec;
}

export function chartCost(spec:ChartSpec) {
  // Mesmo quando o SVG agrupa pontos, limite a leitura de barras e marcadores.
  return 100+(spec.annotations?.length ?? 0)*6+(spec.tooltip?.rows.length ?? 0)*4+
    (spec.drawings??[]).reduce((cost,d)=>cost+2+(Array.isArray(d.fill)?d.fill.length+1:0),0)+
    spec.series.reduce((cost,s)=>cost+4+(s.lastPrice?8:0)+(s.kind==='line' ? 1+new Set(s.colors).size : s.points.length),0);
}
