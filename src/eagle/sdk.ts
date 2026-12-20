import { createQuoteSession } from './quoteSession.ts';
import type { QuoteChannel } from './quoteSpec.ts';
import type { UniverseSelection } from './universes.ts';
import { createMarket, type MarketData } from './market.ts';
import { integrationMethods, methods, version } from './contract.ts';
import { createIntegrations } from './integrations.ts';
import type { LinkData } from './connection.ts';
import { describe, discover, resolveField, type DiscoveryOptions } from './registry.ts';
import { createHistory, chartMarket, demandMarketData } from './history.ts';
import type { HistoryDemand } from './historyDemand.ts';
import { createStudies, listTemplates } from './studies.ts';
import { CRYPTO_PAIRS, historySymbolFor } from '../chart/historyUniverse.ts';
import { HISTORY_ALIASES } from '../chart/historyCatalog.ts';
import { intradayMinutes, isIntradayTimeframe } from '../chart/intraday.ts';
import { periodKey } from '../builder/pineMarket.ts';

export type SDKData = MarketData & {
  source?:'csv'|'local'; link?:LinkData;
  /** Membership before on-demand history was attached to the local panel. */
  originalSymbols?:readonly string[];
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
export function originalSymbols(data:SDKData) {
  if (data.universe) return data.universe.map(member=>member.symbol);
  const symbols=new Set<string>();
  const period=periodKey(data.period);
  for (const feed of [data,...(data.feeds??[])]) {
    if (feed.symbol && feed.bars.length && periodKey(feed.period)===period) symbols.add(feed.symbol);
  }
  return [...symbols];
}
function session(data:SDKData, shared?:ReturnType<typeof sdkMarket>, request?:(demand:HistoryDemand)=>void, channel?:QuoteChannel) {
  if (request && !data.originalSymbols) data={...data,originalSymbols:originalSymbols(data)};
  const prices=request ? demandMarketData(data) : data;
  const market=shared && prices===data ? shared : sdkMarket(prices);
  const feeds=chartMarket(prices);
  const studies=createStudies(data.bars,feeds);
  const {symbols,resetFrames,cachedHistory,demandGet,...history}=createHistory(data,feeds,request);
  const batch=createQuoteSession(prices,market,channel,request ? demandGet : undefined);
  const integrations=createIntegrations(data,market,studies,channel ? batch : undefined);
  const api=Object.freeze({
    ...integrations.api,
    ...history,
    pine:studies.pine,
    templates:listTemplates,
    get:((symbol:string, fields:string|readonly string[])=>{
      const point=batch.point(symbol,fields);
      if (point!==undefined) return point;
      const value=market.get(symbol,fields);
      if (request) demandGet(symbol,fields);
      return value;
    }) as typeof market.get,
    quotes:batch.quotes,
    query:batch.query,
    scan:batch.scan,
    universeInfo:batch.universeInfo,
    universe:(params?:{period:string}|UniverseSelection)=>params===undefined ? market.universe()
      : typeof params==='string' || Array.isArray(params) ? batch.universeInfo(params).symbols : symbols(params as {period:string}),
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
  return {api,chart:studies.chart,integrations,resetFrames,cachedHistory,batch};
}

export type EagleSDK = ReturnType<typeof createEagle>;

const arity:Record<keyof typeof methods,[number,number]>={
  quotes:[1,2], universeInfo:[1,1], universe:[0,1], context:[0,0], templates:[0,0], get:[2,2], query:[1,1], scan:[1,1],
  describe:[1,1], list:[0,2], search:[1,2], pine:[1,1], stages:[0,2],
  history:[0,2], security:[2,3], securityLowerTF:[2,3],
};

const appTickers=new Map([...HISTORY_ALIASES,...CRYPTO_PAIRS].map(([ticker,symbol])=>[symbol,ticker]));
function demandArguments(data:SDKData) {
  // Preserve exact names supplied by the host. Translate only catalogued aliases.
  const listed=new Set([data.symbol]);
  for (const feed of data.feeds??[]) listed.add(feed.symbol);
  for (const row of data.universe??[]) listed.add(row.symbol);
  function ticker(value:string) {
    if (value.length>60 || !value.trim()) throw Error('Símbolo inválido.');
    if (listed.has(value)) return value;
    const stored=historySymbolFor(value.trim().toUpperCase());
    if (!stored) return value;
    const app=appTickers.get(stored)??stored;
    return listed.has(stored) && !listed.has(app) ? stored : app;
  }
  const period=(value:unknown)=>isIntradayTimeframe(value) ? String(intradayMinutes(value)) :
    typeof value==='string' && /^[1-9]\d{0,3}m$/.test(value) ? value.slice(0,-1) : value;
  return (key:string,args:unknown[])=>{
    if (key!=='history' && key!=='security' && key!=='securityLowerTF' && key!=='get') return;
    if (typeof args[0]==='string' && args[0]!=='') args[0]=ticker(args[0]);
    if (key==='history') {
      if (args[0]==='') args[0]=undefined;
      const options=args[1];
      if (options && typeof options==='object' && 'period' in options) options.period=period(options.period);
    } else if (key!=='get') args[1]=period(args[1]);
  };
}

// O código do usuário só envia argumentos JSON. A lista de operações é fechada
// e o orçamento de chamadas é renovado pelo host, nunca pelo script.
export function createSDKBridge(data:SDKData, shared?:ReturnType<typeof sdkMarket>, request?:(demand:HistoryDemand)=>void, channel?:QuoteChannel) {
  const discover=data.source==='csv' ? undefined : request;
  const normalize=discover && demandArguments(data);
  const {api:sdk,chart,integrations,resetFrames,cachedHistory,batch}=session(data,shared,discover,data.source==='csv' ? undefined : channel);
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
    refreshQuotes:batch.refresh,
    begin:integrations.begin, end:integrations.end, update(link:LinkData) { integrations.update(link); batch.update(link); },
    reset() { calls=0; remaining=1000000; resetFrames(); },
    request(input:string):string {
      try {
        if (++calls>256 || remaining<=0) throw Error('Limite do SDK por execução. Agrupe os campos com eagle.query.');
        if (input.length>16384 && !(input.length<=128000 && /^\["(?:scan|query|quotes|universe|universeInfo)",/.test(input)) && !(input.startsWith('["pine",') && input.length<=200010)) throw Error('Consulta do SDK acima de 16.384 caracteres.');
        const message:unknown=JSON.parse(input);
        if (!Array.isArray(message) || typeof message[0]!=='string' ||
          (!Object.hasOwn(methods,message[0]) && !Object.hasOwn(integrationMethods,message[0]))) {
          throw Error('Operação desconhecida no SDK.');
        }
        const [name,...args]=message;
        normalize?.(name,args);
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
        if (name==='history' || name==='stages' || (!channel && args[0]?.universe===undefined && (name==='scan' || name==='query'))) {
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
