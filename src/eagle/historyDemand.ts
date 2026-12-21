import { minutes, periodKey } from '../builder/pineMarket.ts';
import type { Bar } from '../builder/series.ts';

// Output bytes and technical computations have independent limits. Different
// projections of one series share candles; a longer lookback adds only its delta.
export const MAX_HISTORY_DEMANDS=128;
export const MAX_HISTORY_BARS=120_000;
export const MAX_HISTORY_EXPANSIONS=12;
export const MAX_HISTORY_LOOKBACK=5_000;
export type HistoryDemand={symbol:string;period:string;limit:number};

/** Atomically reserve a window. An error must never leave a partial upgrade. */
export function reserveHistory(requests:Map<string,HistoryDemand>,{symbol,period,limit}:HistoryDemand):boolean {
  if (typeof symbol!=='string' || !symbol.trim() || symbol.length>60) throw Error('Símbolo inválido.');
  if (typeof period!=='string' || period.length>6) throw Error('Intervalo inválido.');
  minutes(period);
  if (!Number.isInteger(limit) || limit<1 || limit>MAX_HISTORY_LOOKBACK) throw Error('Use limit entre 1 e 5000.');
  period=periodKey(period);
  const key=JSON.stringify([symbol,period]);
  const prior=requests.get(key);
  if (prior && prior.limit>=limit) return false;
  if (!prior && requests.size>=MAX_HISTORY_DEMANDS) {
    throw Error('Limite de '+MAX_HISTORY_DEMANDS+' combinações de ativo e intervalo. Use eagle.scan para filtrar o universo.');
  }
  let bars=limit-(prior?.limit??0);
  for (const request of requests.values()) bars+=request.limit;
  if (bars>MAX_HISTORY_BARS) throw Error('Limite de 120.000 barras de histórico. Reduza limit ou a quantidade de séries.');
  requests.set(key,{symbol,period,limit});
  return true;
}

/** Exclusive end index of ordered bars that closed by the inclusive UTC cutoff. */
export function confirmedEnd(bars:readonly Bar[],cutoff:number) {
  let end=0,hi=bars.length;
  while (end<hi) {
    const mid=(end+hi)>>>1;
    if (bars[mid].closeTime!<=cutoff) end=mid+1;
    else hi=mid;
  }
  return end;
}
