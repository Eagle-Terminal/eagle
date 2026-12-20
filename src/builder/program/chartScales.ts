import type { ChartOptions } from './chartOptions.ts';
import type { ChartSeries, ChartSpec } from './chartSpec.ts';

export type Range = [number,number];
export type ChartGutters = {left:number;right:number};
// Frações da janela total. Os limites de tempo e de preço sobrevivem ao resize.
// A escala horizontal de exposição é independente e permanece centrada em zero.
export type Zoom = { time:Range; price:Range; exposure:number };
export const whole:Zoom={time:[0,1],price:[0,1],exposure:1};
export const clamp=(n:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,n));
export const interpolate=([a,b]:Range,t:number)=>a+(b-a)*t;

export function focus(range:Range, anchor:number, factor:number):Range {
  const size=clamp((range[1]-range[0])*factor,1/256,1);
  const a=clamp(interpolate(range,anchor)-anchor*size,0,1-size);
  return [a,a+size];
}

function stepFor(raw:number) {
  const base=10**Math.floor(Math.log10(raw))||Number.MIN_VALUE;
  return ([1,2,2.5,5,10].find(n=>n*base>=raw) ?? 10)*base;
}

function ticks([min,max]:Range,step:number) {
  if (!(step>0) || !Number.isFinite(step)) return [min];
  const start=Math.ceil(min/step-1e-10);
  const count=Math.floor(max/step+1e-10)-start+1;
  // Um teto independente do domínio também protege intervalos subnormais.
  return Array.from({length:Math.min(count,128)},(_,i)=>Number(((start+i)*step).toPrecision(14)));
}

function numericTicks(domain:Range, count:number,integer=false) {
  const step=Math.max(integer?1:0,stepFor((domain[1]-domain[0])/count));
  return ticks(domain,step);
}

const decimal=(n:number,digits:number)=>String(Number(n.toFixed(digits))).replace('.',',').replace(/^-/, '−');
export const decimalFixed=(n:number,digits:number)=>n.toFixed(digits).replace('.',',').replace(/^-/, '−');
const units:[number,string][]=[[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'k']];
export function compact(n:number,unit='') {
  if (!n) return '0';
  const multiplier=unit==='M'?1e6:unit==='B'?1e9:1;
  const amount=n*multiplier;
  const suffix=multiplier===1 && unit?' '+unit:'';
  for (const [cutoff,name] of units) {
    if (Math.abs(amount)>=cutoff) return decimal(amount/cutoff,2)+name+suffix;
  }
  return valueText(amount)+suffix;
}

export function valueText(value:number,spacing?:number) {
  if (value===0) return '0';
  const exponent=Math.floor(Math.log10(Math.abs(value)));
  const digits=spacing?Math.max(0,1-Math.floor(Math.log10(spacing))):Math.max(2,5-exponent);
  if (exponent< -4 || exponent>=10) {
    return value.toExponential(spacing?clamp(exponent+digits,2,12):4).replace('.',',');
  }
  return decimal(value,Math.min(14,digits));
}

const two=(n:number)=>String(n).padStart(2,'0');
export function timeText(value:number, format:ChartSpec['timeFormat'],span:number,detail=false,daily=false) {
  if (format==='number' || format==='index') return valueText(value);
  const d=new Date(Math.round(format==='minutes'?value*60000:value));
  if (!Number.isFinite(d.getTime())) return valueText(value);
  const day=two(d.getUTCDate())+'/'+two(d.getUTCMonth()+1);
  const clock=two(d.getUTCHours())+':'+two(d.getUTCMinutes());
  if (format==='unix' && daily) return day+'/'+d.getUTCFullYear();
  if (format==='unix' && span>=86400000) {
    const date=span>=31536000000||detail?day+'/'+d.getUTCFullYear():day;
    return detail?date+' '+clock:date;
  }
  return span<(format==='minutes'?10:600000) || (detail && d.getUTCSeconds()) ? clock+':'+two(d.getUTCSeconds()) : clock;
}

const seconds=[1,2,5,10,15,30,60,120,300,600,900,1800,3600,7200,10800,21600,43200,86400,172800,604800,1209600,2592000,7776000,15552000,31536000];
function timeTicks(domain:Range,count:number,format:ChartSpec['timeFormat']) {
  if (format==='number' || format==='index') return numericTicks(domain,count,format==='index');
  const unit=format==='unix'?1000:1/60;
  const span=domain[1]-domain[0];
  const target=Math.max(span/count,format==='unix'&&span>=86400000?86400000:0);
  const step=seconds.find(s=>s*unit>=target);
  return ticks(domain,step?step*unit:stepFor(target));
}

function priceTicks(domain:Range,count:number,log:boolean) {
  if (!log || domain[1]/domain[0]<10) return numericTicks(domain,count);
  const values:number[]=[];
  const low=Math.floor(Math.log10(domain[0])), high=Math.ceil(Math.log10(domain[1]));
  const factors=count>=3*(high-low)?[1,2,5]:count>=2*(high-low)?[1,5]:[1];
  for(let i=low;i<=high;i+=Math.max(1,Math.ceil((high-low)/count))) {
    for(const factor of factors) {
      const n=factor*10**i;
      if (n>=domain[0] && n<=domain[1]) values.push(n);
    }
  }
  return values;
}

function domainFor(values:number[],specified:Range|undefined,window:Range,log=false,padding=0,flatPadding?:number):Range {
  const low=specified?.[0] ?? (values.length?Math.min(...values):0);
  const high=specified?.[1] ?? (values.length?Math.max(...values):1);
  const a=log?Math.log(low):low, b=log?Math.log(high):high;
  const pad=a===b?(flatPadding??(log?0.02:Math.abs(a)*0.02||1)):specified?0:padding*(b-a);
  const bounds:Range=[log?Math.max(Math.log(Number.MIN_VALUE),a-pad):a-pad,b+pad];
  const start=interpolate(bounds,window[0]),end=interpolate(bounds,window[1]);
  return start<end?[start,end]:bounds;
}

const labelSize=(text:string,font:number)=>Math.ceil(text.length*font*0.59+6);

function xLabels(values:number[],project:(n:number)=>number,format:(n:number)=>string,left:number,right:number,font:number) {
  const result:{x:number;text:string}[]=[];
  let edge=left-1;
  for (const n of values) {
    const text=format(n);
    const half=labelSize(text,font)/2;
    const x=clamp(project(n),left+half,right-half);
    if (x-half<edge || x+half>right || result.at(-1)?.text===text) continue;
    result.push({x,text});
    edge=x+half+4;
  }
  return result;
}

export function chartLayout(model:ChartSpec,series:ChartSeries[],o:ChartOptions,w:number,h:number,zoom:Zoom,gutters?:ChartGutters) {
  const prices:number[]=[],times:number[]=[],exposures:number[]=[];
  for(const s of series) for(const [x,y] of s.points) {
    prices.push(y);
    if(s.kind==='line'||s.axis==='time') times.push(x);
    else exposures.push(Math.abs(x));
  }
  // Desenhos também funcionam sem séries. Em uma sobreposição, cada escala
  // já alimentada por dados preserva seu domínio para evitar saltos no zoom.
  const autoPrice=!prices.length,autoTime=!times.length,autoGamma=!exposures.length;
  for (const d of model.drawings??[]) {
    if (o.scale==='log' && d.points.some(([,p])=>p<=0)) continue;
    for (const [x,y] of d.points) {
      if (autoPrice) prices.push(y);
      if (d.axis==='time' && autoTime) times.push(x);
      if (d.axis==='gamma' && autoGamma) exposures.push(Math.abs(x));
    }
  }
  if (!prices.length) return {error:'Sem dados para exibir.'} as const;
  const log=o.scale==='log';
  if(log && (prices.some(p=>p<=0) || (model.priceRange && model.priceRange[0]<=0)))
    return {error:'A escala logarítmica exige preços positivos.'} as const;

  const font=o.fontSize;
  const row=font+8;
  const hasTime=times.length>0, hasGamma=exposures.length>0;
  const reserveTag=o.priceAxis!=='none' && series.some(s=>s.lastPrice?.label && s.points.length && s.opacity!==0);
  const edge=Math.ceil(Math.max(font*.6,reserveTag?(font+6)/2:0));
  let top=edge, bottom=h-edge;
  function reserve(side:'top'|'bottom'|'none',active:boolean) {
    if (!active || side==='none' || bottom-top<row+26) return undefined;
    if(side==='top') {top+=row; return top-row/2-2;}
    bottom-=row;return bottom+row/2+2;
  }
  const timeY=reserve(o.timeAxis,hasTime);
  const gammaY=reserve(o.gammaAxis,hasGamma);
  const height=Math.max(1,bottom-top);
  const domain=domainFor(prices,model.priceRange,zoom.price,log,0.055);
  const timeDomain=domainFor(times,model.timeRange,zoom.time,false,0,model.timeFormat==='unix'?60000:1);
  if (domain[1]<=domain[0] || timeDomain[1]<=timeDomain[0]) return {error:'Intervalo insuficiente para desenhar o gráfico.'} as const;
  const inverse=(v:number)=>log?Math.exp(v):v;
  const priceAt=(v:number)=>inverse(interpolate(domain,1-v));
  const price=(v:number)=>bottom-height*clamp(((log?Math.log(v):v)-domain[0])/(domain[1]-domain[0]),-1e4,1e4);
  const priceRange:Range=[priceAt(1),priceAt(0)];
  const count=Math.max(1,Math.floor(height/(font+18)));
  const values=priceTicks(priceRange,count,log);
  if (!values.length) values.push(priceAt(.5));
  const labels:{y:number;text:string}[]=[];
  let padding=0;
  for(const v of values) {
    const y=price(v);
    if (labels.length && labels.at(-1)!.y-y<font+5) continue;
    const text=valueText(v,log?undefined:(priceRange[1]-priceRange[0])/count);
    if(labels.at(-1)?.text===text) continue;
    labels.push({text,y});
    padding=Math.max(padding,labelSize(text,font)+5);
  }
  // A etiqueta mantém o preço exato em y. Quando duas cotações coincidem,
  // a ordem das séries define a prioridade. A grade não perde seus níveis.
  const lastPrices:{seriesIndex:number;y:number;text?:string}[]=[];
  series.forEach((s,seriesIndex)=>{
    const point=s.points.at(-1), mark=s.lastPrice;
    if (!point || !mark || s.opacity===0 || s.kind!=='line') return;
    const value=point[1], y=price(value);
    if (y<top || y>bottom) return;
    const item:{seriesIndex:number;y:number;text?:string}={seriesIndex,y};
    if (mark.label && o.priceAxis!=='none' && height>=font+6 &&
        !lastPrices.some(p=>p.text && Math.abs(y-p.y)<font+7)) {
      const text=mark.precision===undefined ? valueText(value) : decimalFixed(value,mark.precision);
      const room=labelSize(text,font)+6;
      if (w>room+45) {
        padding=Math.max(padding,room);
        item.text=text;
      }
    }
    lastPrices.push(item);
  });
  const axisLabels=lastPrices.length ? labels.filter(l=>!lastPrices.some(p=>p.text && Math.abs(l.y-p.y)<font+5)) : labels;
  const both=o.priceAxis==='both';
  const leftAxis=(o.priceAxis==='left'||both) && w>(both?2:1)*padding+45;
  const rightAxis=(o.priceAxis==='right'||both) && w>padding+45;
  // Calcule as necessidades do próprio eixo antes de compartilhar o espaço.
  // Assim a maior legenda pode sumir ou encolher sem deixar uma margem fixa.
  const naturalGutters={left:leftAxis?padding:8,right:rightAxis?padding:8};
  const sharedLeft=Math.max(naturalGutters.left,gutters?.left ?? 0);
  const sharedRight=Math.max(naturalGutters.right,gutters?.right ?? 0);
  const fits=w>sharedLeft+sharedRight+45;
  const left=fits?sharedLeft:naturalGutters.left;
  const right=Math.max(left+1,w-(fits?sharedRight:naturalGutters.right));
  const width=right-left;
  const span=timeDomain[1]-timeDomain[0];
  const time=(n:number)=>left+width*clamp((n-timeDomain[0])/span,-1e4,1e4);
  const timeAt=(x:number)=>interpolate(timeDomain,x);
  const timeLabel=(v:number,detail=false,daily=false)=>timeText(v,model.timeFormat,span,detail,daily);
  const ticks=times.length===1 && !model.timeRange ? [times[0]] :
    hasTime?timeTicks(timeDomain,Math.max(1,Math.floor(width/(font*5.7))),model.timeFormat):[];
  if (hasTime && !ticks.length) ticks.push(timeAt(.5));
  const timeLabels=xLabels(ticks,time,v=>timeLabel(v),left,right,font);

  const extent=Math.max(0,...exposures);
  const limit=Math.max(Number.MIN_VALUE,(model.gammaLimit ?? (extent?stepFor(extent):1))*zoom.exposure);
  const zero=(left+right)/2;
  const gamma=(v:number)=>zero+(width/2)*clamp(v/limit,-1e4,1e4);
  const gammaAt=(x:number)=>(x*2-1)*limit;
  const exposureLabel=(v:number)=>compact(v,model.gammaUnit);
  const halfTicks=Math.max(1,Math.min(5,Math.floor(width/Math.max(115,labelSize(exposureLabel(-limit),font)*2.6))));
  const gammaTicks=hasGamma?numericTicks([-limit,limit],halfTicks*2):[];
  if(hasGamma && gammaTicks.length<3) gammaTicks.splice(0,gammaTicks.length,-limit,0,limit);
  const gammaLabels=xLabels(gammaTicks,gamma,exposureLabel,left,right,font);
  return {top,bottom,left,right,width,height,font,hasTime,hasGamma,price,priceAt,time,timeAt,
    axisLabels,lastPrices,axisPadding:padding,naturalGutters,
    priceLabels:labels,leftAxis,rightAxis,timeLabels,timeLabel,timeY,ticks,gammaY,gamma,gammaAt,zero,exposureLabel,gammaLabels,gammaTicks};
}

export type ChartLayout=Exclude<ReturnType<typeof chartLayout>,{error:string}>;
