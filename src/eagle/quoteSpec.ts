import { CLASSIFICATION_LEVELS, type UniverseDirectory } from './universes.ts';

// A 5,000-member universe is paged in the worker. Only calculated values cross
// the network, never the source candles or third-party API credentials.
export const QUOTE_BATCH_SIZE=100;
export const MAX_QUOTE_FIELDS=32;
export const MAX_QUOTE_SYMBOLS=5_000;
export const MAX_QUOTE_VALUES=120_000;
type QuoteGroup={symbols:string[]; fields:string[]};
export type QuoteDemand=QuoteGroup & {directory:boolean; groups?:QuoteGroup[]};
export type QuoteRow={symbol:string; asOf:string; revision?:number; values:Record<string,number|string|null>};
export type QuoteData={rows:QuoteRow[]; directory?:UniverseDirectory};
export const profileFields=new Set<string>([...CLASSIFICATION_LEVELS,'sp500','nasdaq100','dowJones','russell2000']);

export function acceptsQuoteBatch(symbols:string[],fields:string[]) {
  return symbols.length>0 && symbols.length<=QUOTE_BATCH_SIZE && new Set(symbols).size===symbols.length &&
    fields.length>0 && fields.length<=MAX_QUOTE_FIELDS && new Set(fields).size===fields.length &&
    fields.every(f=>/^[a-zA-Z][a-zA-Z0-9_-]{0,40}$/.test(f) && f!=='symbol' && !profileFields.has(f));
}

export function quoteParams(params: URLSearchParams) {
  if (params.size!==3 || params.get('interval')!=='1D') return;
  const symbols=(params.get('symbols')??'').split(',');
  const fields=(params.get('fields')??'').split(',');
  if (acceptsQuoteBatch(symbols,fields)) return {symbols,fields};
}

export type QuoteChannel={data?:QuoteData; request:(query:QuoteDemand)=>void; notice?:(message:string)=>void};

// Reserve only the requested cells. A request for a long moving average on one
// ticker must not expand the history of every member of an unrelated ranking.
export function quoteBudget() {
  const members=new Map<string,readonly string[]>(), columns=new Set<string>();
  let directory=false, cells=0;
  let cached:QuoteDemand|undefined;
  return {
    add(d:QuoteDemand) {
      const fields=new Set(d.symbols.length ? [...columns,...d.fields] : columns);
      const updates=new Map<string,readonly string[]>();
      // Each existing projection only needs one union per request.
      const unions=new Map<readonly string[]|undefined,readonly string[]>();
      let count=members.size, total=cells;
      for (const symbol of d.symbols) {
        if (updates.has(symbol)) continue;
        const prior=members.get(symbol);
        let next=unions.get(prior);
        if (!next) {
          next=[...new Set([...(prior??[]),...d.fields])].sort();
          unions.set(prior,next);
        }
        if (prior?.length===next.length) continue;
        if (!prior) count++;
        total+=next.length-(prior?.length??0);
        updates.set(symbol,next);
      }
      if (count>MAX_QUOTE_SYMBOLS || fields.size>MAX_QUOTE_FIELDS || total>MAX_QUOTE_VALUES) {
        throw Error('Limite por painel de 5.000 ativos, 32 campos de mercado ou 120.000 valores. Reduza a seleção.');
      }
      if (!updates.size && (!d.directory || directory)) return false;
      for (const [symbol,projection] of updates) members.set(symbol,projection);
      for (const f of fields) columns.add(f);
      directory ||= d.directory;
      cells=total;
      cached=undefined;
      return true;
    },
    current():QuoteDemand|undefined {
      if (cached || (!directory && !members.size)) return cached;
      const symbols=[...members.keys()].sort(), fields=[...columns].sort();
      cached={symbols,fields,directory};
      if (cells!==symbols.length*fields.length) {
        const groups=new Map<string,QuoteGroup>();
        for (const symbol of symbols) {
          const projection=members.get(symbol)!;
          const key=projection.join(',');
          let group=groups.get(key);
          if (!group) groups.set(key,group={symbols:[],fields:[...projection]});
          group.symbols.push(symbol);
        }
        cached.groups=[...groups.values()];
      }
      return cached;
    },
    clear() { members.clear(); columns.clear(); cells=0; directory=false; cached=undefined; },
  };
}
