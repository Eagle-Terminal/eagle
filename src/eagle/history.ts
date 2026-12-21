import { planBatchMetrics } from './batchMetrics.ts';
import { snapshotFields } from './extensions.ts';
import { marketFieldName } from './market.ts';
import { resolveField } from './registry.ts';
import { INTRADAY_TIMEFRAMES, intradayMinutes } from '../chart/intraday.ts';
import { minutes, periodKey, resolveFrame, validTimes, type Frame, type Market } from '../builder/pineMarket.ts';
import type { Bar } from '../builder/series.ts';
import { weeklyUniverse } from '../builder/program/universe.ts';
import { DEFAULT_STAGE_PARAMS, replay, type StageParams } from '../stage/stage.ts';
import type { SDKData } from './sdk.ts';
import { calculateTechnical } from './technicals.ts';
import { technicals } from './technicalContract.ts';
import { historyFields } from './contract.ts';
import { confirmedEnd, MAX_HISTORY_DEMANDS, MAX_HISTORY_LOOKBACK, reserveHistory, type HistoryDemand } from './historyDemand.ts';

type HistoryOptions = {period?:string; limit?:number;fields?:readonly (typeof historyFields)[number][]};
type Selection = string | {ta:string; args?:readonly (number|string|boolean)[]; output?:number};
const nativeMinutes=new Set<number>(INTRADAY_TIMEFRAMES.map(intradayMinutes));
const sources=['open','high','low','close','volume','price','hl2','hlc3','ohlc4','openTime','closeTime'];

function options(value:unknown,keys:string[],hint='') {
  if (!value || Array.isArray(value) || typeof value!=='object') {
    throw Error('Informe as opções em um objeto. Opções aceitas — '+keys.join(', ')+'.'+hint);
  }
  const invalidKey=Object.keys(value).find(k=>!keys.includes(k));
  if (invalidKey!==undefined) throw Error('Opção inválida “'+invalidKey.slice(0,60)+'”. Opções aceitas — '+keys.join(', ')+'.'+hint);
}
function checkSymbol(value:string) {
  if (typeof value!=='string' || value.length>60) throw Error('Símbolo inválido.');
}
function checkPeriod(period:string) {
  if (typeof period!=='string' || period.length>6) throw Error('Intervalo inválido.');
  return minutes(period);
}

function selectSeries(bars:readonly Bar[],field:Selection) {
  if (typeof field==='string') {
    if (!sources.includes(field)) throw Error('Use OHLCV, hl2, hlc3, ohlc4, openTime, closeTime ou {ta, args, output}.');
    return bars.map(b=>{
      if (field==='price') return b.close;
      if (field==='hl2') return (b.high+b.low)/2;
      if (field==='hlc3') return (b.high+b.low+b.close)/3;
      if (field==='ohlc4') return (b.open+b.high+b.low+b.close)/4;
      return b[field as 'open'|'openTime'] ?? null;
    });
  }
  options(field,['ta','args','output']);
  const {ta,args=[],output=0}=field;
  if (typeof ta!=='string' || !technicals.some(t=>t.id==='ta.'+ta) || !Array.isArray(args) ||
      args.length>6 || args.some(arg=>!['number','string','boolean'].includes(typeof arg)) ||
      !Number.isInteger(output) || output<0 || output>2) throw Error('Série técnica inválida. Use por exemplo {ta:"ema", args:[20]}.');
  const result=calculateTechnical(bars,ta,args);
  if (Array.isArray(result[0])) {
    if (output>=result.length) throw Error('A série '+ta+' tem saídas de 0 a '+(result.length-1)+'.');
    return (result as (number|null)[][])[output];
  }
  if (output) throw Error('Esta série tem apenas a saída 0.');
  return result as (number|null)[];
}

// A mesma seleção de feeds alimenta o Pine e as consultas do SDK.
export function chartMarket(data:SDKData):Market {
  const {symbol,period,bars,liveThrough}=data;
  const feeds=(data.feeds ?? []).filter(feed=>feed.symbol && feed.bars.length &&
    (feed.symbol!==symbol || feed.period!==period || feed.bars!==bars));
  if (symbol && bars.length) feeds.unshift({symbol,period,bars});
  return {symbol,period,feeds,liveThrough};
}

function withPast(base:readonly Bar[],extra:readonly Bar[]) {
  if (!base.length) return extra;
  if (base===extra || !extra.length || base.length>=50000) return base;
  validTimes(extra);
  const end=confirmedEnd(extra,base[0].openTime!-1);
  return end ? [...extra.slice(Math.max(0,end+base.length-50000),end),...base] : base;
}

// Uma série complementar só pode acrescentar passado ao gráfico. Preços em
// andamento continuam vindo da janela original. Os demais ativos respeitam o
// mesmo corte em get, history e security, mesmo em sessões de tamanhos distintos.
export function demandMarketData(data:SDKData):SDKData {
  if (!data.feeds?.length) return data;
  const cutoff=Math.min(data.bars.at(-1)?.closeTime??Infinity,(data.liveThrough??Infinity)-1);
  let bars=data.bars,incomplete=data.incomplete,changed=false;
  const feeds=new Map<string,Market['feeds'][number]>();
  for (const feed of data.feeds) {
    if (feed.bars.length>50000) throw Error('Limite de 50.000 barras por série.');
    const period=periodKey(feed.period);
    const same=feed.symbol===data.symbol && period===periodKey(data.period);
    if (same && feed.bars===data.bars) continue;
    let rows=feed.bars;
    if (rows.length && rows.at(-1)!.closeTime!>cutoff) {
      validTimes(rows);
      rows=rows.slice(0,confirmedEnd(rows,cutoff));
      changed=true;
    }
    if (same) {
      if (!bars.length && rows.length) incomplete=feed.incomplete;
      bars=withPast(bars,rows);
      continue;
    }
    const key=JSON.stringify([feed.symbol,period]);
    const current=feeds.get(key);
    if (current) {
      rows=withPast(current.bars,rows);
      feeds.set(key,{...(current.bars.length ? current : feed),bars:rows});
      changed=true;
      continue;
    }
    feeds.set(key,rows===feed.bars ? feed : {...feed,bars:rows});
  }
  return changed || bars!==data.bars ? {...data,bars,incomplete,feeds:[...feeds.values()]} : data;
}

export function createHistory(data:SDKData, market:Market, request?:(demand:HistoryDemand)=>void) {
  const frames=new Map<string,Frame>();
  const windows=new Map<string,{bars:readonly Bar[];end:number}>();
  const used=new Map<string,HistoryDemand>();
  const series=new Map<string,readonly (number|null)[]>();
  const active=()=>data.universe?.[0]?.symbol ?? data.symbol;
  const historySymbol=()=>request && data.symbol ? data.symbol : active();
  const historyPeriod=()=>data.universe ? 'W' : data.period;
  const weekly=data.universe && new Map(data.universe.map(member=>[member.symbol,member]));
  const lookup=new Map<string,Map<string,Market['feeds'][number]>>();
  function symbols(params:{period:string}) {
    options(params,['period']);
    checkPeriod(params.period);
    const key=periodKey(params.period);
    if (data.universe && key==='W') return data.universe.map(m=>m.symbol);
    return [...new Set(market.feeds.filter(f=>periodKey(f.period)===key).map(f=>f.symbol))];
  }
  function exactFeed(symbol:string,period:string) {
    const key=periodKey(period);
    let rows=lookup.get(key);
    if (!rows) {
      rows=new Map();
      for (const feed of market.feeds) {
        if (periodKey(feed.period)===key && !rows.has(feed.symbol)) rows.set(feed.symbol,feed);
      }
      if (rows.size) lookup.set(key,rows);
    }
    return rows.get(symbol);
  }

  // Preserve custom intervals supported by Pine (e.g. 10 from 5 minutes)
  // even when the host only knows how to load its native chart timeframes.
  function derived(symbol:string,period:string) {
    if (!request || !data.bars.length || !/^\d+$/.test(period)) return false;
    const target=minutes(period);
    return !nativeMinutes.has(target) && market.feeds.some(feed=>{
      if (feed.symbol!==symbol) return false;
      const base=minutes(feed.period);
      return base<target && target%base===0;
    });
  }
  function demand(symbol:string,period:string,limit:number) {
    if (!symbol) return;
    const next={symbol,period:periodKey(period),limit};
    reserveHistory(used,next);
    if (!derived(symbol,period)) request?.(next);
  }
  function frameFor(symbol:string,period:string) {
    const key=JSON.stringify([symbol,periodKey(period)]);
    let frame=frames.get(key);
    if (!frame) {
      frame=resolveFrame(data.bars,market,symbol,period);
      if (frame) {
        if (frames.size>=MAX_HISTORY_DEMANDS) frames.delete(frames.keys().next().value!);
        frames.set(key,frame);
      }
    }
    return frame;
  }
  function historyWindow(symbol:string,period:string) {
    const key=JSON.stringify([symbol,periodKey(period)]);
    const cached=windows.get(key);
    if (cached) return cached;
    const exact=exactFeed(symbol,period);
    if (!exact) {
      if (request && !derived(symbol,period)) return;
      const frame=frameFor(symbol,period);
      return frame && {bars:frame.bars,end:(frame.confirmed.at(-1)??-1)+1};
    }
    // history só precisa do corte final. As três tabelas de alinhamento por barra
    // continuam reservadas a security e às resoluções que precisam de agregação.
    const bars=exact.bars;
    if (bars.length>50000) throw Error('Limite de 50.000 barras por série.');
    if (!windows.size) validTimes(data.bars);
    validTimes(bars);
    const cutoff=Math.min(data.bars.at(-1)?.closeTime??(request?Infinity:-Infinity),(data.liveThrough??Infinity)-1);
    const end=confirmedEnd(bars,cutoff);
    const result={bars,end};
    if (windows.size>=MAX_HISTORY_DEMANDS) windows.delete(windows.keys().next().value!);
    windows.set(key,result);
    return result;
  }
  function history(symbol=historySymbol(),params:HistoryOptions={}) {
    checkSymbol(symbol);
    options(params,['limit','period','fields'],'\nExemplo — eagle.history(symbol, { period: "D" }).');
    const {period,limit=200,fields}=params;
    const framePeriod=period ?? historyPeriod();
    if (fields!==undefined && (!Array.isArray(fields) || !fields.length || fields.length>historyFields.length ||
        fields.some(f=>!historyFields.includes(f)) || new Set(fields).size!==fields.length)) {
      throw Error('Escolha campos distintos de history entre '+historyFields.join(', ')+'.');
    }
    // Projete as colunas antes de serializar para não cobrar dados descartados pelo autor.
    const select=(rows:readonly (Partial<Bar> & {week?:string})[])=>rows.map(b=>fields
      ? Object.fromEntries(fields.map((key:typeof historyFields[number])=>{
          if (key==='date' && !b.week && b.openTime!=null) {
            const iso=new Date(b.openTime).toISOString();
            const frame=periodKey(framePeriod);
            return [key,frame==='D'||frame==='W'?iso.slice(0,10):iso];
          }
          return [key,b[key]??null];
        })) : {...b});
    if (!Number.isInteger(limit) || limit<1 || limit>MAX_HISTORY_LOOKBACK) throw Error('Use limit entre 1 e 5000.');
    if (period!==undefined) checkPeriod(period);
    if (request || !data.universe || periodKey(framePeriod)!=='W') demand(symbol,framePeriod,limit);
    if (data.universe && (!period || periodKey(period)==='W')) {
      const match=weekly?.get(symbol);
      if (match || !request) return select(match?.weeks.slice(-limit) ?? []);
    }
    if (!request && !data.bars.length) return [];
    if (symbol===data.symbol && periodKey(framePeriod)===periodKey(data.period)) {
      // The active candle remains visible in bars and get(), but history only
      // exposes completed candles and preserves the chart's original labels.
      const bars=request ? exactFeed(symbol,framePeriod)?.bars ?? data.bars : data.bars;
      let end=bars.length;
      if (data.liveThrough!==undefined) {
        while (end && bars[end-1].closeTime!>=data.liveThrough) end--;
      }
      return select(bars.slice(Math.max(0,end-limit),end));
    }
    const frame=historyWindow(symbol,framePeriod);
    if (!frame) return [];
    const rows=frame.bars.slice(Math.max(0,frame.end-limit),frame.end);
    return select(fields ? rows : rows.map(b=>({...b,date:new Date(b.openTime!).toISOString()})));
  }

  function aligned(symbol:string,period:string,field:Selection,lower:boolean) {
    if (symbol==='') symbol=data.symbol;
    checkSymbol(symbol);
    const interval=checkPeriod(period);
    const base=request ? minutes(data.period) : 0;
    if (request && lower && interval>=base) throw Error('securityLowerTF exige um intervalo menor que o do gráfico.');
    const limit=Math.min(MAX_HISTORY_LOOKBACK,Math.max(300,Math.ceil(data.bars.length*base/interval)));
    if (!data.bars.length || (request && !exactFeed(symbol,period) && !derived(symbol,period))) {
      selectSeries([],field);
      demand(symbol,period,limit);
      return [];
    }
    const frame=frameFor(symbol,period);
    if (!frame) throw Error('Ativo indisponível no gráfico — '+symbol+'.');
    if (lower && !frame.lower) throw Error('securityLowerTF exige um intervalo menor que o do gráfico.');
    const key=JSON.stringify([symbol,periodKey(period),field]);
    let values=series.get(key);
    if (!values) {
      if (series.size>=64) throw Error('Limite de 64 séries multi-intervalo por painel.');
      values=selectSeries(frame.bars,field);
      series.set(key,values);
    }
    demand(symbol,period,limit);
    if (!lower) return Array.from(frame.confirmed,i=>i<0 ? null : values[i]);
    return Array.from(frame.first,(start,i)=>start<0 ? [] : values.slice(start,frame.last[i]+1));
  }

  function stages(symbol=active(),params:Partial<StageParams> & {limit?:number}={}) {
    checkSymbol(symbol);
    options(params,[...Object.keys(DEFAULT_STAGE_PARAMS),'limit']);
    const {limit=260,...settings}=params;
    const cfg={...DEFAULT_STAGE_PARAMS,...settings};
    const valid=(n:number)=>Number.isInteger(n) && n>=1 && n<=260;
    if (!valid(limit)) throw Error('Use limit de 1 a 260 semanas.');
    if (!Array.isArray(cfg.averages) || ![1,2].includes(cfg.averages.length) || !cfg.averages.every(valid) ||
        (cfg.averages.length===2 && cfg.averages[0]>=cfg.averages[1]) || !valid(cfg.slopeWeeks) ||
        !valid(cfg.confirmCloses) || !valid(cfg.baseWeeks) || !Number.isFinite(cfg.flatBand) || cfg.flatBand<0) {
      throw Error('Use uma ou duas médias crescentes e janelas inteiras de 1 a 260 semanas. flatBand deve ser uma fração não negativa.');
    }
    let member=weekly?.get(symbol);
    if (!data.universe) {
      const feed=exactFeed(symbol,data.period);
      if (feed && ['D','W'].includes(periodKey(feed.period)) && feed.bars.every(b=>Number.isFinite(b.openTime) && Number.isFinite(b.closeTime))) {
        member=weeklyUniverse([feed],data.liveThrough)[0];
      }
    }
    return member ? replay(member.weeks,cfg).slice(-limit) : [];
  }
  return {
    history, stages, symbols,
    demandGet(symbol:string,fields:string|readonly string[]) {
      if (data.universe) return;
      const plan=planBatchMetrics(typeof fields==='string' ? [fields] : fields);
      const fallback=plan.unsupported.length && (data.snapshots?.[symbol] ||
        plan.unsupported.some(name=>!snapshotFields.has(resolveField(marketFieldName(name)))));
      const limit=fallback ? Math.max(plan.bars,300) : plan.bars;
      if (limit) demand(symbol,data.period,limit);
    },
    resetFrames:()=>used.clear(),
    cachedHistory(symbol=historySymbol(),params:HistoryOptions={}) {
      const period=params.period??historyPeriod();
      if (request || !data.universe || periodKey(period)!=='W') demand(symbol,period,params.limit??200);
    },
    security:(symbol:string,period:string,field:Selection='close')=>aligned(symbol,period,field,false),
    securityLowerTF:(symbol:string,period:string,field:Selection='close')=>aligned(symbol,period,field,true),
  };
}
