import type {ReactNode} from 'react';
import {dashArray} from './ChartAnnotations.tsx';
import type {ChartDrawing} from './chartLayers.ts';
import type {ChartOptions} from './chartOptions.ts';
import {clamp,type ChartLayout} from './chartScales.ts';
import type {ChartSeries} from './chartSpec.ts';

export type Series=ChartSeries & {ink:string;positive:string;negative:string;index:number;daily:boolean;swatch?:string};
export const seriesKey=(s:Series)=>s.id??'#'+s.index;
const coord=(v:number)=>Number(v.toFixed(2));
type Paths=Map<string,string>;

function add(paths:Paths,ink:string,segment:string) {
  paths.set(ink,(paths.get(ink)??'')+segment);
}

function customDrawing(d:ChartDrawing,a:ChartLayout,id:string,log:boolean) {
  if (!d.opacity || log && d.points.some(([,p])=>p<=0)) return null;
  const project=d.axis==='time'?a.time:a.gamma;
  const points=d.points.map(([t,p])=>[project(t),a.price(p)]);
  const [[x,y],[x2,y2]=[x,y]]=points;
  const gradient=Array.isArray(d.fill)?d.fill:undefined;
  const paint={
    fill:typeof d.fill==='string'?d.fill:gradient?'url(#'+id+')':'none',
    stroke:d.color,strokeWidth:d.width,strokeDasharray:dashArray(d.dash),
  };
  return <g key={id} data-drawing={d.shape} opacity={d.opacity} strokeLinejoin="round">
    {gradient && <defs><linearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
      {gradient.map((ink,i)=><stop key={i} offset={i/(gradient.length-1)} stopColor={ink}/>)}
    </linearGradient></defs>}
    {d.shape==='text'?<text x={x} y={y} fill={d.color} fontSize={d.fontSize??a.font}
      textAnchor="middle" dominantBaseline="central">{d.text}</text>:
    d.shape==='circle'?<circle cx={x} cy={y} r={d.radius??4} {...paint}/>:
    d.shape==='rect'?<rect x={Math.min(x,x2)} y={Math.min(y,y2)} width={Math.abs(x2-x)}
      height={Math.abs(y2-y)} rx={d.radius} {...paint}/>:
    d.shape==='line'?<line x1={x} x2={x2} y1={y} y2={y2} {...paint}/>:
    <path d={points.map(([u,v],i)=>(i?'L':'M')+coord(u)+' '+coord(v)).join('')+(d.shape==='polygon'?'Z':'')} {...paint}/>}
  </g>;
}

// Compartilhe caminhos por cor mesmo quando o autor alterna a cor de cada
// amostra. Só um segmento que continua na mesma cor pode usar L sem um novo M.
function line(s:Series,a:ChartLayout,o:ChartOptions,opacity?:number) {
  const paths:Paths=new Map();
  let last='',previous='';
  for (const [i,[t,v]] of s.points.entries()) {
    const p=coord(a.time(t))+' '+coord(a.price(v));
    const ink=s.colors?.[i]??s.ink;
    if (i===0 && s.points.length===1) add(paths,ink,'M'+p+'h.01');
    if (i>0) add(paths,ink,(i>1 && ink===previous?'':'M'+last)+'L'+p);
    last=p;
    previous=ink;
  }
  const width=s.width??o.lineWidth;
  const props={strokeDasharray:dashArray(s.dash),strokeWidth:width,strokeLinecap:'round',strokeLinejoin:'round'} as const;
  if (!s.outline && paths.size<=1) {
    const [ink,path]=paths.entries().next().value??[s.ink,''];
    return <path data-series="line" key={s.index} d={path} stroke={ink} opacity={opacity} {...props}/>;
  }
  return <g data-series="line" key={s.index} opacity={opacity} {...props}>
    {s.outline && <path d={[...paths.values()].join('')} stroke={s.outline} strokeWidth={width+2*(s.outlineWidth??1)}/>}
    {[...paths].map(([ink,path])=><path key={ink} d={path} stroke={ink}/>)}
  </g>;
}

function bars(s:Series,a:ChartLayout,shift:number,thickness:number,opacity?:number) {
  const paths:Paths=new Map([[s.negative,''],[s.positive,'']]);
  const rounded=!!s.radius;
  for (const [i,[value,price]] of s.points.entries()) {
    const y=a.price(price)+shift;
    if(y<a.top-thickness || y>a.bottom+thickness || !value) continue;
    const start=coord(a.zero),end=coord(a.gamma(value));
    const ink=s.colors?.[i]??(value>0?s.positive:s.negative);
    if (!rounded) {
      add(paths,ink,'M'+start+' '+coord(y)+'H'+end);
      continue;
    }
    const l=Math.min(start,end),r=Math.max(start,end),t=coord(y-thickness/2),b=coord(y+thickness/2);
    const radius=Math.min(s.radius!,thickness/2,(r-l)/2);
    const x1=coord(l+radius),x2=coord(r-radius),y1=coord(t+radius),y2=coord(b-radius);
    add(paths,ink,'M'+x1+' '+t+'H'+x2+'Q'+r+' '+t+' '+r+' '+y1+'V'+y2+'Q'+r+' '+b+' '+x2+' '+b+
      'H'+x1+'Q'+l+' '+b+' '+l+' '+y2+'V'+y1+'Q'+l+' '+t+' '+x1+' '+t+'Z');
  }
  const outline=s.outlineWidth??1;
  return <g key={s.index} strokeWidth={thickness} data-series="histogram" opacity={opacity}>
    {!rounded && s.outline && <path d={[...paths.values()].join('')} stroke={s.outline} strokeWidth={thickness+outline*2}/>}
    {[...paths].map(([ink,path])=>path && (rounded?
      <path key={ink} d={path} fill={ink} stroke={s.outline} strokeWidth={outline}/>:
      <path key={ink} d={path} stroke={ink}/>))}
  </g>;
}

function symbol(x:number,y:number,r:number,shape:Series['shape']) {
  const l=coord(x-r),right=coord(x+r),t=coord(y-r),b=coord(y+r);
  switch (shape) {
    case 'diamond':return 'M'+x+' '+t+'L'+right+' '+y+'L'+x+' '+b+'L'+l+' '+y+'Z';
    case 'square':return 'M'+l+' '+t+'H'+right+'V'+b+'H'+l+'Z';
    case 'triangle':return 'M'+x+' '+t+'L'+right+' '+b+'H'+l+'Z';
    case 'triangleDown':return 'M'+x+' '+b+'L'+right+' '+t+'H'+l+'Z';
    case 'cross':return 'M'+l+' '+y+'H'+right+'M'+x+' '+t+'V'+b;
    default:return 'M'+l+' '+y+'a'+r+' '+r+' 0 1 0 '+2*r+' 0a'+r+' '+r+' 0 1 0 -'+2*r+' 0Z';
  }
}

function markers(s:Series,a:ChartLayout,opacity?:number) {
  const project=s.axis==='time'?a.time:a.gamma;
  const size=s.size??s.width??4;
  if (!s.colors && !s.outline && !s.fill && (!s.shape || s.shape==='circle')) {
    const path=s.points.map(([v,p])=>'M'+coord(project(v))+' '+coord(a.price(p))+'h.01').join('');
    return <path data-series="markers" key={s.index} d={path} stroke={s.ink} opacity={opacity}
      strokeWidth={size} strokeLinecap="round"/>;
  }
  const paths:Paths=new Map();
  for (const [i,[t,p]] of s.points.entries()) {
    const x=coord(project(t)),y=coord(a.price(p));
    if (x<a.left-size || x>a.right+size || y<a.top-size || y>a.bottom+size) continue;
    add(paths,s.colors?.[i]??s.ink,symbol(x,y,size/2,s.shape));
  }
  return <g key={s.index} data-series="markers" opacity={opacity} strokeLinejoin="round" strokeWidth={s.outlineWidth??1}>
    {[...paths].map(([ink,d])=><path key={ink} d={d} fill={s.fill??ink}
      stroke={s.outline??(s.fill||s.shape==='cross'?ink:'none')}/>)}
  </g>;
}

const depth={histogram:0,line:1,markers:2};
export function traces(series:Series[],a:ChartLayout,o:ChartOptions,drawings:ChartDrawing[]=[],id:string,emphasis?:string) {
  const layers:{z:number;node:ReactNode}[]=[];
  const hist=series.filter(s=>s.kind==='histogram');
  const levels=[...new Set(hist.flatMap(s=>s.points.map(p=>a.price(p[1]))))].sort((a,b)=>a-b);
  let spacing=22;
  for(let i=1;i<levels.length;i++) spacing=Math.min(spacing,levels[i]-levels[i-1]);
  const lane=spacing*.75/Math.max(1,hist.length);
  for (const s of series) {
    const opacity=emphasis && seriesKey(s)!==emphasis ? (s.dimOpacity??.18)*(s.opacity??1) : s.opacity;
    const node=s.kind==='line'?line(s,a,o,opacity):s.kind==='markers'?markers(s,a,opacity):
      bars(s,a,(hist.indexOf(s)-(hist.length-1)/2)*lane,s.width??clamp(lane*.9,1,13),opacity);
    layers.push({z:s.zIndex??depth[s.kind],node:!s.animation?node:
      <g key={s.index} className="eagle-plot-fade" style={{animationDuration:s.animation+'ms'}}>{node}</g>});
  }
  for (const [i,d] of drawings.entries()) {
    layers.push({z:d.zIndex,node:customDrawing(d,a,id+'-draw-'+i,o.scale==='log')});
  }
  return layers.sort((p,q)=>p.z-q.z).map(l=>l.node);
}
