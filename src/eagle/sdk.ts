import { createMarket, type MarketData } from './market.ts';
import { integrationMethods, methods, version } from './contract.ts';
import { createIntegrations } from './integrations.ts';
import type { LinkData } from './connection.ts';
import { describe, discover, resolveField, type DiscoveryOptions } from './registry.ts';
import { createHistory, chartMarket } from './history.ts';
import { createStudies, listTemplates } from './studies.ts';

export type SDKData = MarketData & {
  source?:'csv'|'local'; link?:LinkData;
  /** Exclusive end of session coverage in UTC milliseconds, as in Pine's market. */
  liveThrough?:number;
};

// Uma sessão e seu cache pertencem a uma única fotografia dos dados de um painel.
export function createEagle(data:SDKData) {
  return session(data).api;
}

// Somente preços, indicadores calculados e o cadastro fazem parte do cache comum.
// Preferências, código, orçamento de chamadas e resultados Pine são por painel.
export function sdkMarket(data:Omit<SDKData,'link'>) {
  return createMarket(data,resolveField);
}
function session(data:SDKData, market=sdkMarket(data)) {
  const feeds=chartMarket(data);
  const studies=createStudies(data.bars,feeds);
  const integrations=createIntegrations(data,market,studies);
  const {symbols,resetFrames,cachedHistory,...history}=createHistory(data,feeds);
  const api=Object.freeze({
    ...integrations.api,
    ...history,
    pine:studies.pine,
    templates:listTemplates,
    get:market.get,
    query:market.query,
    scan:market.scan,
    universe:(params?:{period:string})=>params===undefined ? market.universe() : symbols(params),
    context:()=>({
      version, source:data.source ?? 'local',
      period:data.universe ? 'W' : data.period, weekly:data.universe!==undefined,
    }),
    describe(id:string) {
      if (typeof id!=='string' || id.length>256 || !id.trim()) throw Error('Informe um ID do Registry.');
      return describe(id);
    },
    search:(text:string, options?:DiscoveryOptions)=>discover('search',text,options),
    list:(category='', options?:DiscoveryOptions)=>discover('list',category,options),
  } satisfies Record<keyof typeof methods,unknown>);
  return {api,chart:studies.chart,integrations,resetFrames,cachedHistory};
}

export type EagleSDK = ReturnType<typeof createEagle>;

const arity:Record<keyof typeof methods,[number,number]>={
  universe:[0,1], context:[0,0], templates:[0,0], get:[2,2], query:[1,1], scan:[1,1],
  describe:[1,1], list:[0,2], search:[1,2], pine:[1,1], stages:[0,2],
  history:[0,2], security:[2,3], securityLowerTF:[2,3],
};

// O código do usuário só envia argumentos JSON. A lista de operações é fechada
// e o orçamento de chamadas é renovado pelo host, nunca pelo script.
export function createSDKBridge(data:SDKData, shared?:ReturnType<typeof sdkMarket>) {
  const {api:sdk,chart,integrations,resetFrames,cachedHistory}=session(data,shared);
  let calls=0, remaining=0;
  // Séries imutáveis nesta instância. Cada chamada recebe uma cópia no QuickJS,
  // inclusive em um acerto de cache, e consome o mesmo orçamento de saída.
  const series=new Map<string,string>();
  const seriesLimit=524288;
  let retained=0;
  function charge(output:string) {
    remaining-=output.length;
    if (remaining<0) throw Error('Resposta do SDK muito grande. Reduza o limite ou a lista de campos.');
    return output;
  }
  return {
    chart,
    begin:integrations.begin, end:integrations.end, update:integrations.update,
    reset() { calls=0; remaining=1000000; resetFrames(); },
    request(input:string):string {
      try {
        if (++calls>256 || remaining<=0) throw Error('Limite do SDK por execução. Agrupe os campos com eagle.query.');
        if (input.length>16384 && !(input.startsWith('["pine",') && input.length<=200010)) throw Error('Consulta do SDK acima de 16.384 caracteres.');
        const message:unknown=JSON.parse(input);
        if (!Array.isArray(message) || typeof message[0]!=='string' ||
          (!Object.hasOwn(methods,message[0]) && !Object.hasOwn(integrationMethods,message[0]))) {
          throw Error('Operação desconhecida no SDK.');
        }
        const [name,...args]=message;
        const cached=series.get(input);
        if (cached!==undefined) {
          if (name==='history') cachedHistory(args[0],args[1]);
          return charge(cached);
        }
        let result:unknown;
        if (Object.hasOwn(integrationMethods,name)) result=integrations.call(name as keyof typeof integrationMethods,args);
        else {
          const key=name as keyof typeof methods;
          const [min,max]=arity[key];
          if (args.length<min || args.length>max) throw Error('Use '+methods[key].signature+'.');
          result=Reflect.apply(sdk[key],undefined,args);
        }
        const output=charge(JSON.stringify({result}));
        if (name==='history' || name==='stages' || name==='scan' || name==='query') {
          const size=input.length+output.length;
          if (series.size<96 && size+retained<=seriesLimit) {
            series.set(input,output);
            retained+=size;
          }
        }
        return output;
      } catch (error) {
        return JSON.stringify({error:error instanceof Error ? error.message.slice(0,500) : 'Falha ao consultar o SDK.'});
      }
    },
  };
}
