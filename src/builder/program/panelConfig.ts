const fields = ['symbol','interval','expiration'] as const;
export type PanelControl = typeof fields[number];
export type ControlValues = Partial<Record<PanelControl,string>>;
export type PanelConfig = {
  native:boolean;
  controls:PanelControl[];
  options:Partial<Record<PanelControl,string[]>>;
  needsChart:boolean;
  readsSelection:boolean;
  errors:{offset:number;token:string;message:string}[];
};

// Um modelo pode listar todas as props sem usar nenhuma série. Campos como
// controls.symbol ou config.period não são o ativo e o período do gráfico.
function readsFeed(source:string, requireBars=false) {
  const args=/\bfunction\s+Panel\s*\(\s*(?:\{([^{}]*)\}\s*,?\s*)?\)/.exec(source);
  const params=args?.[1] ?? '';
  if (!args || /\.\.\.|\b(?:symbol|period|bars|universe|ta|eagle|ui)\s*:/.test(params)) return true;
  const body=source.replace(args[0],' ')
    .replace(/\b(?:ui\s*\.\s*(?!chart\b)\w+|eagle\s*\.\s*(?:dashboard|filters|storage|templates|describe|list|search)\b)/g,' ')
    .replace(/(?<!\.)\.\s*(?:symbol|period|bars|universe)\b/g,' ');
  if (/\b(?:eagle|ta|ui)\b/.test(body)) return true;
  // A symbol and a period are also valid arguments before any bars arrive.
  const inputs=requireBars ? ['bars','universe'] : ['bars','symbol','period','universe'];
  return inputs.some(name=>{
    const ref=new RegExp('\\b'+name+'\\b');
    return ref.test(params) && ref.test(body);
  });
}

// Somente comentários no cabeçalho são diretivas. Strings contendo exemplos
// de código e comentários no meio de uma função não configuram o painel.
export function panelConfig(code:string):PanelConfig {
  const options:PanelConfig['options']={};
  const errors:PanelConfig['errors']=[];
  const seen=new Set<string>();
  let controls:PanelControl[]|undefined;
  for (const match of code.matchAll(/^[^\r\n]+/gm)) {
    const line=match[0].trim();
    if (!line) continue;
    if (!line.startsWith('//')) break;
    const directive=/^\/\/@(layout|controls|symbol|interval|expiration)\b(.*)$/.exec(line);
    if (!directive) continue;
    const [,key,rest]=directive;
    const token='//@'+key;
    const offset=match.index+match[0].indexOf(token);
    const error=(message:string)=>errors.push({offset,token,message});
    if (seen.has(key)) {
      error('Use uma única declaração de '+token+'.');
      continue;
    }
    seen.add(key);
    const raw=rest.trim();
    if (key==='layout') {
      if (raw!=='native') error('Use //@layout native.');
      continue;
    }
    const values=raw.split(',').map(value=>value.trim());
    if (key==='controls') {
      if (raw==='none') controls=[];
      else if (values.every((value):value is PanelControl=>fields.some(field=>field===value))
        && new Set(values).size===values.length) controls=values;
      else error('Use //@controls none ou uma lista sem repetições de symbol, interval e expiration, separada por vírgulas.');
      continue;
    }
    if (values.length>32 || values.some(v=>!v || v.length>40 || /\p{Cc}/u.test(v)) || new Set(values).size!==values.length) {
      error('Informe até 32 opções distintas de 1 a 40 caracteres separadas por vírgulas em '+token+'.');
      continue;
    }
    options[key as PanelControl]=values;
  }

  const source=code.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g,match=>match[0]==='/' ? ' ' : '""');
  const usesFeed=readsFeed(source);
  // A standalone history reader can start before a dashboard ticker exists.
  // This is only a hint for mounting the chart. The SDK discovers the actual
  // symbols and intervals at runtime, even for calls made inside a loop.
  const withoutQueries=source.replace(/\beagle\s*\.\s*(?:history|get|quotes|universeInfo)\b/g,' ')
    .replace(/\beagle\s*\.\s*universe\s*(?=\(\s*["\w$\[])/g,' ')
    .replace(/\beagle\s*\.\s*(?:scan|query)\s*(?=\(\s*\{[^)]*?\buniverse\s*[:,}])/g,' ')
    .replace(/\beagle\s*\.\s*screener\s*\.\s*run\s*(?=\([^)]*,)/g,' ');
  // Sending or subscribing to an event does not require the linked chart's bars.
  const standalone=withoutQueries.replace(/\buniverse\s*:/g,' ').replace(/\beagle\s*\.\s*(?:watchlists|context|events)\b/g,' ');
  const needsChart=usesFeed && (standalone===source || readsFeed(standalone,true));
  const native=seen.size>0 || /<Eagle\.(?:Panel|Chart|ChartArea|ScrollArea)\b/.test(source);
  controls ??= fields.filter(key=>options[key] || (usesFeed && key!=='expiration'));
  if (controls.includes('expiration')) options.expiration ??= ['0DTE','1DTE','7DTE','30DTE'];
  const readsSelection=/\beagle\s*\.\s*(?:get|scan|query)\b/.test(source) && /\bsymbol\b/.test(source);
  return {native,controls,options,needsChart,readsSelection,errors};
}

// Uma opção personalizada é um parâmetro do autor. Ela nunca substitui a
// identificação da série real usada por bars, ta e eagle.history.
export function controlValues(config:PanelConfig,selection:ControlValues,symbol:string,interval:string):ControlValues {
  const values:ControlValues={};
  for (const key of fields) {
    const options=config.options[key];
    if (options) {
      const current=selection[key];
      values[key]=current && options.includes(current) ? current : options[0];
    } else if (config.controls.includes(key)) {
      values[key]=key==='symbol' ? symbol : interval;
    }
  }
  return values;
}
