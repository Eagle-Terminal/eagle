import type { UniverseDirectory } from './universes.ts';

// A 5,000-member universe is paged in the worker. Only calculated values cross
// the network, never the source candles or third-party API credentials.
export const QUOTE_BATCH_SIZE=100;
export const MAX_QUOTE_FIELDS=32;
export const MAX_QUOTE_SYMBOLS=5_000;
export const MAX_QUOTE_VALUES=120_000;
export type QuoteDemand={symbols:string[]; fields:string[]; directory:boolean};
export type QuoteRow={symbol:string; asOf:string; values:Record<string,number|string|null>};
export type QuoteData={rows:QuoteRow[]; directory?:UniverseDirectory};
export const profileFields=new Set(['sector','industry','sp500','nasdaq100','dowJones','russell2000']);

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

// Account for the union sent over the wire, including queries in different
// branches of a script. Failed reservations must leave the previous set intact.
export function quoteBudget() {
  const members=new Set<string>(), columns=new Set<string>();
  let directory=false;
  return {
    add(d:QuoteDemand) {
      const fields=new Set(d.symbols.length ? [...columns,...d.fields] : columns);
      const added=d.symbols.filter(s=>!members.has(s));
      const count=members.size+added.length;
      if (count>MAX_QUOTE_SYMBOLS || fields.size>MAX_QUOTE_FIELDS || fields.size*count>MAX_QUOTE_VALUES) {
        throw Error('Limite por painel de 5.000 ativos, 32 campos de mercado ou 120.000 valores. Reduza a seleção.');
      }
      const grew=added.length>0 || columns.size<fields.size || (!directory && d.directory);
      directory ||= d.directory;
      for (const s of added) members.add(s);
      for (const f of fields) columns.add(f);
      return grew;
    },
    current():QuoteDemand|undefined {
      if (!directory && !members.size) return;
      return {symbols:[...members].sort(),fields:members.size ? [...columns].sort() : [],directory};
    },
    clear() { members.clear(); columns.clear(); directory=false; },
  };
}
