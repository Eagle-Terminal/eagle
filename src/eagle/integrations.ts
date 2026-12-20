import type { createMarket, Query } from './market.ts';
import type { createQuoteSession, UniverseQuery } from './quoteSession.ts';
import type { createStudies } from './studies.ts';
import { applyEffect, checkKey, emptyLink, type AlertRule, type LinkData, type PanelEffect, type Scalar, type Selection } from './connection.ts';
import type { integrationMethods } from './integrationContract.ts';

const arity:Record<keyof typeof integrationMethods,[number,number]>={
  'dashboard.getPanels':[0,0],'dashboard.isLinked':[0,0],
  'chart.setSymbol':[1,1],'chart.setPeriod':[1,1],
  'storage.load':[1,2],'storage.save':[2,2],'storage.remove':[1,1],
  'filters.get':[1,2],'filters.set':[2,2],
  'indicators.list':[0,0],'indicators.run':[1,1],
  'alerts.list':[0,0],'alerts.create':[1,1],
  'watchlists.list':[0,0],'watchlists.get':[1,1],'screener.run':[1,2],
};
const screeners:Record<string,Query>={
  Momentum:{fields:['symbol','price','changePct','rsi14'],filters:{changePct:{gt:0},rsi14:{gte:50}},sort:'rsi14',order:'desc'},
  Alta:{fields:['symbol','price','changePct'],filters:{changePct:{gt:0}},sort:'changePct',order:'desc'},
  Queda:{fields:['symbol','price','changePct'],filters:{changePct:{lt:0}},sort:'changePct'},
};
const load=(obj:Record<string,unknown>,key:string,fallback:unknown=null)=>
  Object.hasOwn(obj,checkKey(key)) ? obj[key] : fallback;

export function createIntegrations(data:Selection & {link?:LinkData; originalSymbols?:readonly string[]},market:ReturnType<typeof createMarket>,studies:ReturnType<typeof createStudies>, batch?:ReturnType<typeof createQuoteSession>) {
  let link=data.link ?? emptyLink(data.symbol ? [{symbol:data.symbol,period:data.period}] : []);
  let current={symbol:data.symbol,period:data.period};
  let effects:PanelEffect[]=[];
  let accepting=false;
  function change(e:PanelEffect) {
    if (!accepting) throw Error('Use essa ação em um evento do painel, como onClick.');
    if (effects.length>=16) throw Error('Limite de 16 alterações por evento.');
    const next=applyEffect(link,e);
    if (e.type==='chart') current=e.selection;
    link=next;
    effects.push(e);
    return true;
  }
  function members(name:string) {
    if (typeof name!=='string' || name.length>80) throw Error('Nome de lista inválido.');
    if (!link.watchlists.some(list=>list.name===name)) return [];
    if (batch) return batch.universeInfo('watchlist:'+name).symbols;
    return link.watchlists.find(list=>list.name===name)?.symbols ?? [];
  }
  function favorites(name:string) {
    if (name==='Todos') return data.originalSymbols ? [...data.originalSymbols] : market.universe();
    const listed=members(name);
    if (batch) return [...listed];
    const universe=new Set(market.universe());
    return listed.filter(s=>universe.has(s));
  }
  const api={
    dashboard:{getPanels:()=>link.panels.map(p=>({...p})),isLinked:()=>link.linked},
    chart:{
      setSymbol:(symbol:string)=>change({type:'chart',selection:{...current,symbol}}),
      setPeriod:(period:string)=>change({type:'chart',selection:{...current,period}}),
    },
    storage:{
      load:(key:string,fallback?:unknown)=>load(link.storage,key,fallback),
      save:(key:string,value:unknown)=>change({type:'save',key,value}),
      remove:(key:string)=>change({type:'remove',key}),
    },
    filters:{
      get:(key:string,fallback?:Scalar)=>load(link.filters,key,fallback),
      set:(key:string,value:Scalar|null)=>change({type:'filter',key,value}),
    },
    watchlists:{
      list:()=>['Todos',...link.watchlists.map(list=>list.name)],
      get:favorites,
    },
    screener:{
      run(nameOrQuery:string|UniverseQuery,watchlist?:string) {
        const query=typeof nameOrQuery==='string' ? (Object.hasOwn(screeners,nameOrQuery) ? screeners[nameOrQuery] : null) : nameOrQuery;
        if (!query || Array.isArray(query) || typeof query!=='object') throw Error('Use Momentum, Alta, Queda ou um objeto de eagle.query.');
        if (batch) {
          if (watchlist===undefined || watchlist==='Todos') {
            // A detail read must not expand the default Screener universe.
            if (query.universe===undefined && data.originalSymbols) return market.queryList(query as Query,data.originalSymbols);
            return batch.query(query);
          }
          const symbols=members(watchlist);
          if (!symbols.length) return [];
          if (query.universe===undefined) return batch.query({...query,universe:symbols});
          const {universe,...params}=query;
          const allowed=new Set(symbols);
          const filtered=batch.universeInfo(universe).symbols.filter(s=>allowed.has(s));
          // A named universe still needs its daily directory after the
          // intersection, even if it leaves only the current chart ticker.
          return typeof universe==='string' ? batch.quotes(filtered,{limit:500,...params}).rows :
            batch.query({...params,universe:filtered});
        }
        if (watchlist===undefined || watchlist==='Todos') return market.query(query as Query);
        return market.queryList(query as Query,members(watchlist));
      },
    },
    indicators:{
      list:()=>link.indicators.map(i=>i.name),
      run(name:string) {
        const study=link.indicators.find(i=>i.name===name);
        if (!study) throw Error('Indicador ausente. Vincule-o ao dashboard ou consulte eagle.indicators.list().');
        return studies.pine(study.code);
      },
    },
    alerts:{
      list:()=>link.alerts.map(a=>({...a})),
      create:(rule:AlertRule)=>change({type:'alert',rule}),
    },
  };
  return {
    api,
    update(next:LinkData) { link=next; },
    begin() { effects=[]; accepting=true; },
    end() { accepting=false; return effects; },
    call(name:keyof typeof integrationMethods,args:unknown[]) {
      const [min,max]=arity[name];
      if (args.length<min || args.length>max) throw Error('Número de argumentos inválido em eagle.'+name+'.');
      const [space,key]=name.split('.');
      const group=api[space as keyof typeof api];
      return Reflect.apply(Reflect.get(group,key),undefined,args);
    },
  };
}
