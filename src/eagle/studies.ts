import { compile, MAX_CODE } from '../builder/script.ts';
import { type Bar, createSeriesCalculator, metricTitle } from '../builder/series.ts';
import { PineDraw } from '../builder/pineDraw.ts';
import { runPine, type PineResult } from '../builder/pineRuntime.ts';
import type { Market } from '../builder/pineMarket.ts';

// Preserve a API de descoberta sem expor scripts privados ao worker.
export function listTemplates(): {id:string;name:string;type:'panel'|'indicator';description:string}[] {
  return [];
}

function study(code:string,bars:readonly Bar[],market:Market) {
  const compiled=compile(code);
  const program=compiled.program;
  if (!program) throw Error('Pine · '+compiled.error);
  const title=program.title ?? 'Estudo';
  const outputs=program.type==='indicator' ? (program.plots ?? [{metric:program.metric}]) :
    program.blocks.map(block=>({metric:block,title:block.label}));
  const calculate=createSeriesCalculator(bars);
  const result:PineResult=program.plan ? runPine(program.plan,bars,market) : {
    series:outputs.map(p=>[...calculate(p.metric)]), colors:[], draw:new PineDraw(), plotColors:[], fills:[],
  };
  const labels=outputs.map(o=>o.title || metricTitle(o.metric));
  const plots=outputs.map(o=>{
    // O gráfico recebe as séries já avaliadas. Nenhum plano Pine cruza para o React.
    const {metric,...style}=o;
    return {...style,metric:metric.method==='formula' ? {method:'value' as const,source:'close' as const,period:1} : metric};
  });
  const design=program.type==='indicator' && plots.length ? {
    type:'indicator' as const, style:'line' as const,
    overlay:program.overlay ?? (program.metric.method!=='formula' && program.metric.method!=='change' && program.metric.source!=='volume'),
    metric:plots[0].metric, plots,
  } : undefined;
  const {draw,series,components}=result;
  return {design,result,output:{
    title,type:program.type,labels,series,latest:series.map(values=>values.at(-1) ?? null),
    components:components ?? [],alertCount:draw.alertCount,alerts:draw.alerts,markers:draw.markers,
  }};
}

export function createStudies(bars:readonly Bar[],market:Market) {
  const cache=new Map<string,ReturnType<typeof study>>();
  let attempts=0;
  function read(code:string) {
    if (typeof code!=='string' || !code.trim() || code.length>MAX_CODE) throw Error('Informe um script Pine de até 100.000 caracteres.');
    let value=cache.get(code);
    if (!value) {
      if (++attempts>8) throw Error('Limite de 8 estudos Pine distintos por instância. Reutilize os resultados.');
      value=study(code,bars,market);
      cache.set(code,value);
    }
    return value;
  }
  return {
    pine:(code:string)=>read(code).output,
    chart(args:unknown) {
      if (!Array.isArray(args) || args.length>3) throw Error('Use ui.chart(título, código Pine, barras).');
      const [title,code='plot(close)',days=63]=args;
      if (typeof title!=='string' || !title.trim() || title.length>120 || !Number.isInteger(days) || days<2 || days>200) {
        throw Error('O gráfico exige título de até 120 caracteres e de 2 a 200 barras.');
      }
      const {design,result}=read(code);
      if (!design) throw Error('ui.chart exige um indicador Pine com plot.');
      return {title,design,result,history:bars,days:Math.min(bars.length,days)};
    },
  };
}

export type SDKChartData = ReturnType<ReturnType<typeof createStudies>['chart']>;
