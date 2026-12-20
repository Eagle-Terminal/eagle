import { periodKey } from '../builder/pineMarket.ts';
import { exchangeInstant } from '../chart/barAggregation.ts';
import { CRYPTO_PAIRS, historySymbolFor } from '../chart/historyUniverse.ts';
import { sessionLimits } from '../chart/intraday.ts';
import { batchTable, planBatchMetrics, resolveBatchField, type BatchRow } from './batchMetrics.ts';
import type { createHistory } from './history.ts';
import { snapshotFields } from './extensions.ts';
import type { LinkData } from './connection.ts';
import { marketFieldName, marketRowScanner, type createMarket, type Query } from './market.ts';
import { resolveField } from './registry.ts';
import { MAX_QUOTE_SYMBOLS, profileFields, type QuoteChannel } from './quoteSpec.ts';
import type { SDKData } from './sdk.ts';
import { needsUniverseDirectory, resolveUniverse, type UniverseSelection } from './universes.ts';

type Options=Omit<Query,'universe'>;
export type UniverseQuery=Options & {universe?:UniverseSelection};
const defaultFields=['symbol','price','changePct','volume'];
const emptyTable=batchTable([]);

// A quote is a completed session, even on an intraday chart. Do not mix
// today's close with a panel whose last bar still precedes that close.
function quotesAt(data:SDKData, channel?:QuoteChannel) {
  const cutoff=Math.min(data.bars.at(-1)?.closeTime??Infinity,(data.liveThrough??Infinity)-1);
  const closes=new Map<string,number>();
  const rows=new Map<string,BatchRow>();
  const dates=new Map<string,string>();
  for (const {symbol,asOf,values} of channel?.data?.rows??[]) {
    if (Number.isFinite(cutoff)) {
      const continuous=CRYPTO_PAIRS.has(symbol);
      const key=(continuous?'utc':'ny')+asOf;
      let end=closes.get(key);
      if (end===undefined) {
        const day=Date.parse(asOf)/1000;
        end=continuous ? day+86400 : exchangeInstant(day+(sessionLimits(day,'regular')?.end??960)*60);
        closes.set(key,end);
      }
      if (!(end*1000-1<=cutoff)) continue;
    }
    rows.set(symbol,values);
    dates.set(symbol,asOf);
  }
  return {rows,dates};
}

export function createQuoteSession(data:SDKData, market:ReturnType<typeof createMarket>, channel?:QuoteChannel,
  demandGet?:ReturnType<typeof createHistory>['demandGet']) {
  let link=data.link;
  let {rows,dates}=quotesAt(data,channel);
  const loaded=market.universe();
  // A supplemental window can be shorter than a metric's lookback. Loading it
  // must not change which engine owns a daily quote, alias or classification.
  const local=new Set(data.originalSymbols ?? loaded);
  if (!data.bars.length && !data.feeds?.some(f=>f.symbol===data.symbol && f.bars.length)) local.delete(data.symbol);
  let directory=channel?.data?.directory;
  const end=Math.min(data.bars.at(-1)?.closeTime??Infinity,(data.liveThrough??Infinity)-1,Date.now());
  const asOf=new Date(end).toISOString().slice(0,10);
  const options=()=>({watchlists:link?.watchlists,companies:link?.companies,directory,
    snapshots:data.snapshots,asOf,members:data.universe,catalog:channel ? undefined : loaded});
  function universeInfo(selection:UniverseSelection) {
    if (Array.isArray(selection)) {
      if (selection.length>MAX_QUOTE_SYMBOLS || selection.some(s=>typeof s!=='string' || !s.trim() || s.length>60))
        throw Error('Use uma lista de até 5.000 símbolos válidos.');
    } else if (typeof selection!=='string' || !selection.trim() || selection.length>256) {
      throw Error('Informe um universo, lista ou setor.');
    }
    if (needsUniverseDirectory(selection)) channel?.request({symbols:[],fields:[],directory:true});
    const info=resolveUniverse(selection,options());
    if (info.reason && (!needsUniverseDirectory(selection) || directory)) channel?.notice?.(info.reason);
    return info;
  }
  function profile(symbol:string,field:string) {
    const key=field as keyof NonNullable<LinkData['companies']>[string];
    const snapshot=data.snapshots?.[symbol];
    const value=(snapshot && snapshot.asOf===(dates.get(symbol) ?? asOf) ? snapshot.values[field] : undefined)
      ?? link?.companies?.[symbol]?.[key] ?? directory?.[symbol]?.[key];
    return typeof value==='string' || typeof value==='number' ? value : null;
  }

  // Reuse a single projection and its sort across consecutive pages. Never
  // retain a growing set of results or share an author's filters with a peer.
  let last:ReturnType<typeof prepare>|undefined;
  function prepare(key:string, selection:UniverseSelection, query:Options, legacyList:boolean) {
    const info=universeInfo(selection);
    const plan=planBatchMetrics([...query.fields,...Object.keys(query.filters??{}),...(query.sort ? [query.sort] : [])]);
    if (!legacyList && plan.unsupported.length) throw Error('Campos indisponíveis em lote: '+plan.unsupported.join(', '));
    // Legacy lists may also ask for fields that have no daily batch reader.
    // Apply filters and sorting to one projection, preserving the quote source
    // of each supported field even in a mixed query.
    const extra=plan.unsupported.map(name=>resolveField(marketFieldName(name)));
    const factsOnly=extra.every(id=>snapshotFields.has(id));
    function requestHistory() {
      if (!extra.length || (factsOnly && !data.snapshots)) return;
      for (const symbol of info.symbols) if (!local.has(symbol) && (!factsOnly || data.snapshots?.[symbol])) demandGet?.(symbol,extra);
    }
    requestHistory();
    const fields=plan.fields.filter(f=>f!=='symbol' && !profileFields.has(f));
    const profiles=plan.fields.filter(f=>profileFields.has(f));
    const demand={symbols:fields.length ? info.symbols : [], fields,
      directory:plan.profile || needsUniverseDirectory(selection)};
    channel?.request(demand);
    const projected:BatchRow[]=[];
    const sessions=new Set<string>();
    for (const symbol of info.symbols) {
      const values=rows.get(symbol);
      if (fields.length && (!values || fields.some(f=>!Object.hasOwn(values,f)))) continue;
      const row:BatchRow={symbol,...values};
      for (const f of profiles) row[f]=profile(symbol,f);
      for (const f of extra) row[f]=market.get(symbol,f);
      projected.push(row);
      if (fields.length) sessions.add(dates.get(symbol)!);
    }
    const missing=info.symbols.length-projected.length;
    const coverage={requested:info.symbols.length,received:projected.length,missing,
      status:missing ? (projected.length ? 'partial' : 'unavailable') : info.status,
      reason:info.reason ?? (missing ? 'Daily quotes unavailable.' : undefined),
      classified:info.covered, catalog:info.total, sessions:[...sessions].sort()};
    const page=extra.length ? marketRowScanner(projected,resolveField) : batchTable(projected);
    return {key,demand,requestHistory,coverage,reason:info.reason,page};
  }
  function page(query:UniverseQuery, daily:boolean) {
    if (query?.universe===undefined) return market.scan(query as Query);
    const {universe,...params}=query;
    // An explicit selection in an already hydrated or weekly market keeps
    // using that market (including non-daily metrics and custom CSV tickers).
    if (!channel || (!daily && Array.isArray(universe) && (data.universe || universe.every(s=>local.has(s))))) {
      if (Array.isArray(universe) && universe.length<=500) return market.scan(query as Query);
      return market.scanList(params,universeInfo(universe).symbols);
    }
    // An explicit list in a legacy query follows the panel interval. Hydrate
    // missing tickers through the same bounded history path as get(). Never
    // switch to daily quotes because a script did not read the bars prop.
    const legacyList=!daily && Array.isArray(universe);
    if (legacyList) {
      market.scanList(params,[]); // Validate before scheduling any request.
      if (periodKey(data.period)!=='D') {
        const names=[...params.fields,...Object.keys(params.filters??{}),...(params.sort ? [params.sort] : [])];
        const {symbols}=universeInfo(universe);
        for (const symbol of symbols) if (!local.has(symbol)) demandGet?.(symbol,names);
        return market.scanList(params,symbols);
      }
    } else emptyTable(params);
    const key=JSON.stringify([legacyList,universe,params.fields,Object.keys(params.filters??{}),params.sort]);
    if (last?.key!==key) last=prepare(key,universe,params,legacyList);
    else {
      last.requestHistory();
      channel.request(last.demand);
      if (last.reason && (!last.demand.directory || directory)) channel.notice?.(last.reason);
    }
    return {...last.page(params),coverage:last.coverage};
  }
  const scan=(query:UniverseQuery)=>page(query,false);
  function quotes(universe:UniverseSelection, params:Partial<Options>={}) {
    if (!params || typeof params!=='object' || Array.isArray(params) || 'universe' in params) throw Error('Opções de cotação inválidas.');
    return page({fields:defaultFields,...params,universe},true);
  }
  function query(options:UniverseQuery) {
    if (options?.universe===undefined) return market.query(options as Query);
    return scan({limit:500,...options}).rows;
  }
  function point(symbol:string, names:string|readonly string[]) {
    if (!channel || data.universe || periodKey(data.period)!=='D' || local.has(symbol) || !historySymbolFor(symbol)) return;
    const keys=typeof names==='string' ? [names] : names;
    if (!Array.isArray(keys) || !keys.length || keys.length>64) return;
    const plan=planBatchMetrics(keys);
    // A profile/benchmark column cannot redirect a current quote to an
    // older history window. Only those extra fields use the local market.
    if (!plan.fields.length) return;
    const extra=plan.unsupported.length ? market.get(symbol,plan.unsupported) : undefined;
    if (extra) demandGet?.(symbol,plan.unsupported);
    const fields=plan.fields.filter(f=>f!=='symbol' && !profileFields.has(f));
    channel.request({symbols:fields.length ? [symbol] : [],fields,directory:plan.profile});
    const result:BatchRow={};
    for (const name of keys) {
      if (extra && Object.hasOwn(extra,name)) { result[name]=extra[name]; continue; }
      const f=resolveBatchField(name);
      result[name]=f==='symbol' ? symbol : profileFields.has(f) ? profile(symbol,f) : rows.get(symbol)?.[f]??null;
    }
    return typeof names==='string' ? result[names] : result;
  }
  function refresh() {
    ({rows,dates}=quotesAt(data,channel));
    directory=channel?.data?.directory;
    last=undefined;
  }
  return {scan,query,quotes,universeInfo,point,refresh,update(next:LinkData) { link=next; last=undefined; }};
}
