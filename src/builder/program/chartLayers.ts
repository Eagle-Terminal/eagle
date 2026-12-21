import {numeric, precision, record, text} from '../../eagle/widgetValues.ts';
import {chartColor} from './chartOptions.ts';
import type {ChartSeries} from './chartSpec.ts';

export type ChartDash = 'solid'|'dashed'|'dotted';
type Axis = 'time'|'gamma';
type Shape = 'line'|'rect'|'circle'|'polygon'|'path'|'text';
type Marker = 'circle'|'diamond'|'square'|'triangle'|'triangleDown'|'cross';
export type SeriesStyle = {
  axis?:Axis;
  zIndex?:number;
  dimOpacity?:number;
  colors?:(string|null)[];
  outline?:string;
  outlineWidth?:number;
  shape?:Marker;
  fill?:string;
  size?:number;
  radius?:number;
  animation?:number;
};

export type ChartDrawing = {
  axis:Axis;
  shape:Shape;
  points:[number,number][];
  zIndex:number;
  color:string;
  width:number;
  opacity:number;
  radius?:number;
  fill?:string|string[];
  dash?:ChartDash;
  text?:string;
  fontSize?:number;
};
type Caption = number|string;
type TooltipRow = {
  label:string;
  series?:string;
  value?:Caption;
  values?:(Caption|null)[];
  color?:string;
  precision?:number;
  suffix?:string;
};
export type ChartTooltip = {title?:string;showTime:boolean;rows:TooltipRow[]};

export function expectKeys(attrs:Record<string,unknown>, keys:string[], tag:string) {
  for (const key of Object.keys(attrs)) {
    if (key!=='key' && !keys.includes(key)) throw Error('Atributo desconhecido em Eagle.'+tag+' · '+key.slice(0,48));
  }
}

export function flag(value:unknown, key:string) {
  if (typeof value!=='boolean') throw Error('Use true ou false em '+key+'.');
  return value;
}

export function dash(value:unknown):ChartDash {
  if (value==='solid' || value==='dashed' || value==='dotted') return value;
  throw Error('Use solid, dashed ou dotted em dash.');
}

function bounded(value:unknown,key:string,min:number,max:number) {
  const n=numeric(value);
  if (n<min || n>max) throw Error('Use '+key+' entre '+min+' e '+max+'.');
  return n;
}
export const opacity=(value:unknown)=>bounded(value,'opacity',0,1);
export const width=(value:unknown,max=6)=>bounded(value,'width',.5,max);
const depth=(value:unknown)=>bounded(value,'zIndex',-1000,1000);
const fill=(value:unknown)=>value==='transparent'||value==='none' ? 'none' : chartColor(value);

export function axis(value:unknown):Axis {
  if (value==='time'||value==='gamma') return value;
  throw Error('Use time ou gamma em axis.');
}

export function seriesStyle(tag:string,a:Record<string,unknown>,length:number,order?:number[]):SeriesStyle {
  const extra=tag==='Markers' ? ['axis','size','shape','fill'] : tag==='LineSeries' ? ['dash','lastPrice'] : ['radius'];
  const colors=tag==='HorizontalHistogram' ? ['positiveColor','negativeColor'] : ['color'];
  expectKeys(a,['id','name','label','data','visible','opacity','width','zIndex','dimOpacity',
    'colors','outline','outlineWidth','animation',...colors,...extra],tag);
  const out:SeriesStyle={};
  if (a.axis!==undefined) out.axis=axis(a.axis);
  if (a.zIndex!==undefined) out.zIndex=depth(a.zIndex);
  if (a.dimOpacity!==undefined) out.dimOpacity=opacity(a.dimOpacity);
  if (a.outline!==undefined) out.outline=chartColor(a.outline);
  if (a.outlineWidth!==undefined) out.outlineWidth=bounded(a.outlineWidth,'outlineWidth',.25,8);
  if (a.fill!==undefined) out.fill=fill(a.fill);
  if (a.size!==undefined) out.size=bounded(a.size,'size',1,32);
  if (a.radius!==undefined) out.radius=bounded(a.radius,'radius',0,12);
  if (a.animation!==undefined) out.animation=bounded(a.animation,'animation',0,2000);
  if (a.shape!==undefined) {
    const s=a.shape;
    if (s!=='circle' && s!=='diamond' && s!=='square' && s!=='triangle' && s!=='triangleDown' && s!=='cross')
      throw Error('Use shape circle, diamond, square, triangle, triangleDown ou cross em Eagle.Markers.');
    out.shape=s;
  }
  if (a.colors!==undefined) {
    if (!Array.isArray(a.colors) || a.colors.length!==length) throw Error('Use uma cor ou null por ponto em colors.');
    const palette=a.colors.map(v=>v===null ? null : chartColor(v));
    if (new Set(palette).size>64) throw Error('Use até 64 cores distintas em colors por série.');
    out.colors=order?order.map(i=>palette[i]):palette;
  }
  return out;
}

export function drawing(a:Record<string,unknown>):ChartDrawing {
  const {shape:s,points}=a;
  if (s!=='line' && s!=='rect' && s!=='circle' && s!=='polygon' && s!=='path' && s!=='text')
    throw Error('Use shape line, rect, circle, polygon, path ou text em Eagle.Drawing.');
  const attrs=s==='text'?['text','fontSize']:s==='line'?['dash']:
    s==='path'||s==='polygon'?['dash','fill']:['dash','fill','radius'];
  expectKeys(a,['axis','shape','points','color','width','opacity','zIndex',...attrs],'Drawing');
  const min=s==='text'||s==='circle'?1:s==='polygon'?3:2;
  const max=s==='path'||s==='polygon'?2048:min;
  if (!Array.isArray(points) || points.length<min || points.length>max)
    throw Error('Em Eagle.Drawing · '+s+' use '+(min===max?min:min+' a '+max)+' ponto(s) [x, preço].');
  const item:ChartDrawing={
    shape:s,axis:a.axis===undefined?'time':axis(a.axis),
    zIndex:a.zIndex===undefined?3:depth(a.zIndex),
    color:chartColor(a.color===undefined?'accent':a.color),
    opacity:a.opacity===undefined?1:opacity(a.opacity),
    width:a.width===undefined?1:width(a.width,16),
    points:points.map(p=>{
      if (!Array.isArray(p)||p.length!==2) throw Error('Use pares [x, preço] em points de Eagle.Drawing.');
      return [numeric(p[0]),numeric(p[1])];
    }),
  };
  if (s==='text') item.text=text(a.text,120);
  if (a.fontSize!==undefined) item.fontSize=bounded(a.fontSize,'fontSize',7,48);
  if (a.dash!==undefined) item.dash=dash(a.dash);
  if (a.radius!==undefined) item.radius=bounded(a.radius,'radius',0,128);
  if (a.fill!==undefined) {
    if (Array.isArray(a.fill)) {
      if (a.fill.length<2 || a.fill.length>8) throw Error('Use de 2 a 8 cores no gradiente de fill.');
      item.fill=a.fill.map(chartColor);
    } else item.fill=fill(a.fill);
  }
  return item;
}

const caption=(v:unknown)=>typeof v==='number'?numeric(v):text(v,120);
export function chartTooltip(a:Record<string,unknown>,series:ChartSeries[],order:Map<ChartSeries,number[]>):ChartTooltip {
  expectKeys(a,['title','showTime','rows'],'ChartTooltip');
  if (!Array.isArray(a.rows) || !a.rows.length || a.rows.length>16)
    throw Error('Use 1 a 16 linhas em rows de Eagle.ChartTooltip.');
  let entries=0;
  return {
    title:a.title===undefined?undefined:text(a.title,80),
    showTime:a.showTime===undefined || flag(a.showTime,'showTime'),
    rows:a.rows.map(raw=>{
      const r=record(raw);
      expectKeys(r,['label','series','value','values','color','precision','suffix'],'ChartTooltip.rows');
      const s=r.series!==undefined?series.find(x=>x.id===r.series):undefined;
      if (r.series!==undefined && !s) throw Error('Informe um id de série existente em Eagle.ChartTooltip.');
      const row:TooltipRow={label:text(r.label??s?.name)};
      if (s) {
        row.series=s.id;
        if (r.value!==undefined) throw Error('Use values para definir valores por ponto da série.');
        if (r.values!==undefined) {
          if (!Array.isArray(r.values) || r.values.length!==s.points.length)
            throw Error('Use em values um valor por ponto da série em Eagle.ChartTooltip.');
          entries+=r.values.length;
          if (entries>20000) throw Error('Use até 20.000 valores adicionais em Eagle.ChartTooltip.');
          const values=r.values.map(v=>v===null?null:caption(v));
          const indices=order.get(s);
          row.values=indices?indices.map(i=>values[i]):values;
        }
      } else {
        if (r.values!==undefined || r.value===undefined) throw Error('Use series ou value em Eagle.ChartTooltip.');
        row.value=caption(r.value);
      }
      if (r.color!==undefined) row.color=chartColor(r.color);
      if (r.precision!==undefined) row.precision=precision(r.precision);
      if (r.suffix!==undefined) row.suffix=text(r.suffix,16);
      return row;
    }),
  };
}
