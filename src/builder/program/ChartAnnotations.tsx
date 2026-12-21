import {useId,type ReactNode} from 'react';
import {clamp,type ChartLayout} from './chartScales.ts';
import type {ChartAnnotation,ChartDash,ChartSeries,ChartSpec} from './chartSpec.ts';
import type {ChartOptions} from './chartOptions.ts';

type Props={
  layer:'back'|'front';
  model:ChartSpec;
  a:ChartLayout;
  series:(ChartSeries & {ink:string})[];
  options:ChartOptions;
  moving?:MovingReference;
};
export type MovingReference={id:string;axis:'price'|'time'|'gamma';value:number};
type Band=Extract<ChartAnnotation,{kind:'region'}>;
type Point={x:number;y:number};
type Box=Point & {width:number;height:number};
type Callout=Point & {type:'label'|'price'|'vertical'|'region';text:string;color:string;opacity:number};

export function dashArray(dash?:ChartDash) {
  return dash==='dashed'?'6 4':dash==='dotted'?'1 3':undefined;
}

// Todas as coordenadas do autor pertencem à escala de dados. A região
// intersecta o trecho visível, inclusive se só um extremo for positivo em log.
function bandBox(item:Band,a:ChartLayout,log:boolean):Box|undefined {
  const horizontal=item.time??item.gamma;
  const project=item.time?a.time:a.gamma;
  const x=horizontal?Math.max(a.left,project(horizontal[0])):a.left;
  const right=horizontal?Math.min(a.right,project(horizontal[1])):a.right;
  if (log && item.price && item.price[1]<=0) return;
  const y=item.price?Math.max(a.top,a.price(item.price[1])):a.top;
  const bottom=item.price && !(log && item.price[0]<=0) ? Math.min(a.bottom,a.price(item.price[0])) : a.bottom;
  if (right>x && bottom>y) return {x,y,width:right-x,height:bottom-y};
}

function overlaps(b:Box,r:Box) {
  return b.x<r.x+r.width+2 && r.x<b.x+b.width+2 && b.y<r.y+r.height+2 && r.y<b.y+b.height+2;
}

// Dê prioridade a observações pontuais. Uma etiqueta nunca empurra a
// outra para um preço falso. Se não couber perto da âncora, fica só a marca.
function placeLabels(entries:Callout[],a:ChartLayout) {
  const height=a.font+6;
  if (a.height<height+2 || a.width<24) return null;
  const used:Box[]=[];
  const priority={label:0,price:1,vertical:1,region:2};
  return entries.sort((u,v)=>priority[u.type]-priority[v.type]).map(({x,y,type,text,color,opacity},index)=>{
    const chars=Array.from(text);
    const max=Math.floor((a.width-12)/(a.font*.57));
    if (max<2 && chars.length>max) return null;
    const caption=chars.length>max?chars.slice(0,max-1).join('')+'…':text;
    const width=Math.ceil(Math.min(chars.length,max)*a.font*.57)+10;
    const candidates=type==='label'
      ? [[x+5,y-height-4],[x-width-5,y-height-4],[x+5,y+4],[x-width-5,y+4]]
      : type==='price'
      ? [[a.left+3,y-height-2],[a.right-width-3,y-height-2],[a.left+3,y+2],[a.right-width-3,y+2]]
      : type==='vertical'
      ? [[x+3,a.top+3],[x-width-3,a.top+3],[x+3,a.bottom-height-3],[x-width-3,a.bottom-height-3]]
      : [[x-width/2,y-height/2]];
    for (const [left,top] of candidates) {
      const box={
        x:clamp(left,a.left+1,a.right-width-1),y:clamp(top,a.top+1,a.bottom-height-1),width,height,
      };
      if (used.some(other=>overlaps(box,other))) continue;
      if (type==='label' && overlaps(box,{x:x-1,y:y-1,width:2,height:2})) continue;
      used.push(box);
      return <g key={index} data-chart-label={type} opacity={opacity} aria-label={text}>
        <rect {...box} rx={2.5} fill="var(--eagle-background)" fillOpacity={.95}
          stroke={color} strokeOpacity={.55} strokeWidth={.8}/>
        <text x={box.x+5} y={box.y+height/2} dominantBaseline="central" fontSize={a.font}
          textLength={width-10} lengthAdjust="spacingAndGlyphs" fill={color}>{caption}</text>
      </g>;
    }
    return null;
  });
}

export function referenceAt(model:ChartSpec,a:ChartLayout,x:number,y:number):MovingReference|undefined {
  let distance=Infinity,nearest:MovingReference|undefined;
  for (const item of model.annotations??[]) {
    if (item.kind!=='line' || !item.id || !item.draggable || !item.opacity) continue;
    const {id,axis,value}=item;
    if (axis==='time' && !a.hasTime && !model.timeRange || axis==='gamma' && !a.hasGamma && !model.gammaLimit) continue;
    const vertical=axis!=='price';
    const pos=a[axis](value);
    if (vertical?!(pos>=a.left && pos<=a.right):!(pos>=a.top && pos<=a.bottom)) continue;
    const d=Math.abs(pos-(vertical?a.left+x*a.width:a.top+y*a.height));
    if (d<=distance && d<=5+item.width/2) {
      nearest={id,axis,value};
      distance=d;
    }
  }
  return nearest;
}

export function ChartAnnotations({layer,a,model,series,options,moving}:Props) {
  const clip=useId();
  if (!model.annotations?.length && !a.lastPrices.length) return null;
  const log=options.scale==='log', back=layer==='back';
  const lines:ReactNode[]=[],badges:ReactNode[]=[],labels:Callout[]=[];
  const onPrice=(price:number)=>log && price<=0 ? NaN : a.price(price);
  const onX=(axis:'time'|'gamma',v:number)=>axis==='time'?a.time(v):a.gamma(v);
  for (const [i,item] of (model.annotations??[]).entries()) {
    const {color,opacity}=item;
    if (!opacity) continue;
    const axis=item.kind==='region'?(item.time?'time':item.gamma?'gamma':'price'):item.axis;
    if (axis==='time' && !a.hasTime && !model.timeRange || axis==='gamma' && !a.hasGamma && !model.gammaLimit) continue;
    if (item.kind==='region') {
      const box=bandBox(item,a,log);
      if (!box) continue;
      if (back) lines.push(<rect key={i} data-annotation="region" {...box} fill={color} opacity={opacity}/>);
      else if (item.label) labels.push({type:'region',text:item.label,color,opacity:1,
        x:box.x+box.width/2,y:box.y+box.height/2});
    } else if (!back && item.kind==='line') {
      const active=moving && item.id===moving.id;
      const value=active?moving.value:item.value;
      const x=item.axis==='price'?a.left:onX(item.axis,value);
      const y=item.axis==='price'?onPrice(value):a.top;
      if (!(x>=a.left && x<=a.right && y>=a.top && y<=a.bottom)) continue;
      lines.push(<line key={i} data-annotation="reference" data-reference-axis={item.axis} data-reference-id={item.id}
        x1={x} y1={y} x2={item.axis==='price'?a.right:x} y2={item.axis==='price'?y:a.bottom}
        opacity={opacity} stroke={color} strokeWidth={item.width+(active?1:0)} strokeDasharray={dashArray(item.dash)}/>);
      if (item.label) labels.push({type:item.axis==='price'?'price':'vertical',x,y,text:item.label,color,opacity});
    } else if (!back && item.kind==='label') {
      const x=onX(item.axis,item.value),y=onPrice(item.price);
      if (!(x>=a.left && x<=a.right && y>=a.top && y<=a.bottom)) continue;
      lines.push(<circle key={i} data-annotation="point" cx={x} cy={y} r={2.5} opacity={opacity}
        stroke="var(--eagle-background)" strokeWidth={.75} fill={color}/>);
      labels.push({type:'label',x,y,text:item.text,color,opacity});
    }
  }
  if (back) return lines.length ? <g pointerEvents="none">{lines}</g> : null;

  for (const {seriesIndex,y,text} of a.lastPrices) {
    const s=series[seriesIndex], mark=s.lastPrice!;
    const ink=mark.color??s.colors?.at(-1)??s.ink;
    if (mark.line) lines.push(<line key={'last'+seriesIndex} data-annotation="last-line"
      x1={a.left} x2={a.right} y1={y} y2={y} stroke={ink} opacity={(s.opacity??1)*.8}
      strokeWidth={mark.width} strokeDasharray={dashArray(mark.dash)}/>);
    if (!text) continue;
    const width=a.axisPadding-2,height=a.font+5;
    for (const side of ['left','right'] as const) {
      if (!(side==='left'?a.leftAxis:a.rightAxis)) continue;
      const x=side==='left'?a.left-a.axisPadding+1:a.right+1;
      badges.push(<g data-annotation="last-price" data-side={side} key={side+seriesIndex} opacity={s.opacity}>
        <rect x={x} y={y-height/2} width={width} height={height} rx={2} fill="var(--eagle-surface)"
          stroke={ink} strokeWidth={.8}/>
        <text x={x+width/2} y={y} textAnchor="middle" dominantBaseline="central"
          fontSize={a.font} fontWeight={600} fill={ink}>{text}</text>
      </g>);
    }
  }
  if (!lines.length && !labels.length && !badges.length) return null;
  return <g pointerEvents="none">
    <defs><clipPath id={clip}><rect x={a.left} y={a.top} width={a.width} height={a.height}/></clipPath></defs>
    <g clipPath={'url(#'+clip+')'}>{lines}{placeLabels(labels,a)}</g>
    {badges}
  </g>;
}
