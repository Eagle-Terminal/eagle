export type ChartOptions = {
  priceAxis:'left'|'right'|'both'|'none';
  timeAxis:'top'|'bottom'|'none';
  gammaAxis:'top'|'bottom'|'none';
  scale:'linear'|'log';
  grid:boolean;
  crosshair:boolean;
  tooltip:boolean;
  legend:boolean;
  zoom:boolean;
  watermark:boolean;
  lineWidth:number;
  fontSize:number;
  lineColor:string;
  positiveColor:string;
  negativeColor:string;
};
export type OptionKey=keyof ChartOptions;
export type ChartPreferences=Partial<ChartOptions>;
export type PanelCharts=Record<string,ChartPreferences>;

export const chartDefaults:Readonly<ChartOptions>=Object.freeze({
  priceAxis:'right', timeAxis:'bottom', gammaAxis:'top', scale:'linear',
  grid:true, crosshair:true, tooltip:true, legend:true, zoom:true, watermark:false,
  lineWidth:1.75, fontSize:11, lineColor:'var(--eagle-text)',
  positiveColor:'var(--eagle-positive)', negativeColor:'var(--eagle-negative)',
});
export const chartKeys=Object.keys(chartDefaults) as OptionKey[];
export const chartPositions={
  priceAxis:{left:'Left',right:'Right',both:'Both sides',none:'Hidden'},
  timeAxis:{top:'Top',bottom:'Bottom',none:'Hidden'},
  gammaAxis:{top:'Top',bottom:'Bottom',none:'Hidden'},
  scale:{linear:'Linear',log:'Logarithmic'},
};
export const chartPalette={
  text:'Text',accent:'Accent',info:'Info',positive:'Positive',negative:'Negative',
  warning:'Warning',muted:'Muted',border:'Border',background:'Background',surface:'Surface',
};

export function chartColor(value:unknown):string {
  if (typeof value==='string') {
    if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) return value;
    const token=/^var\(--eagle-([a-z]+)\)$/.exec(value)?.[1] ?? value;
    if (Object.hasOwn(chartPalette,token)) return 'var(--eagle-'+token+')';
  }
  throw Error('Cor de gráfico inválida. Use uma cor do tema, #RGB ou #RRGGBB.');
}

export function parseChartOptions(value:unknown):ChartPreferences {
  if (value==null || typeof value!=='object' || Array.isArray(value)) throw Error('Use um objeto em settings de Eagle.Chart.');
  const result:ChartPreferences={};
  for (const [k,v] of Object.entries(value)) {
    if (!Object.hasOwn(chartDefaults,k)) throw Error('Configuração de gráfico desconhecida · '+k.slice(0,48));
    const key=k as OptionKey;
    if (key==='lineColor'||key==='positiveColor'||key==='negativeColor') {
      result[key]=chartColor(v);
      continue;
    }
    const valid=key==='lineWidth' ? typeof v==='number' && v>=0.5 && v<=6 :
      key==='fontSize' ? Number.isInteger(v) && v>=9 && v<=18 :
      Object.hasOwn(chartPositions,key) ? typeof v==='string' && Object.hasOwn(chartPositions[key as keyof typeof chartPositions],v) :
      typeof v==='boolean';
    if (!valid) throw Error('Valor de gráfico inválido · '+key);
    Object.assign(result,{[key]:v});
  }
  return result;
}

export function resolveChartOptions(global:ChartPreferences,author:ChartPreferences,
  editable:readonly OptionKey[],local:ChartPreferences):ChartOptions {
  const resolved={...chartDefaults,...global,...author};
  for (const key of editable) if (Object.hasOwn(local,key)) Object.assign(resolved,{[key]:local[key]});
  return resolved;
}

// Dados de versões anteriores ou corrompidos não invalidam a sessão do dashboard.
export function readPanelCharts(input:unknown):PanelCharts {
  const result:PanelCharts={};
  if (!input || typeof input!=='object' || Array.isArray(input)) return result;
  for (const [id,settings] of Object.entries(input).slice(0,32)) {
    if (!/^[\w-]{1,48}$/.test(id) || Object.hasOwn(Object.prototype,id)) continue;
    try { result[id]=parseChartOptions(settings); } catch { /* Ignora só este gráfico. */ }
  }
  return result;
}
