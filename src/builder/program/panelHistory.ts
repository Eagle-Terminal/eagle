import type { HistoryDemand } from '../../eagle/historyDemand.ts';
import type { Feed } from '../pineMarket.ts';

// An update lists the exact series still in use. Omit the bars of a series
// already held by this panel so a new symbol does not copy every other series.
export type HistoryUpdate = (Pick<Feed,'symbol'|'period'> & Partial<Pick<Feed,'bars'>>)[];

function sameSeries(a: Pick<Feed,'symbol'|'period'>, b: Pick<Feed,'symbol'|'period'>) {
  return a.symbol===b.symbol && a.period===b.period;
}

export function sameRequests(a: readonly HistoryDemand[], b: readonly HistoryDemand[]) {
  return a.length===b.length && a.every((r,i)=>sameSeries(r,b[i]) && r.limit===b[i].limit);
}

export function historyUpdate(previous: readonly Feed[], next: readonly Feed[]): HistoryUpdate | undefined {
  if (previous.length===next.length && next.every((f,i)=>sameSeries(f,previous[i]) && f.bars===previous[i].bars)) return;
  return next.map(f=>previous.some(p=>sameSeries(p,f) && p.bars===f.bars)
    ? {symbol:f.symbol,period:f.period} : f);
}

export function applyHistoryUpdate(previous: readonly Feed[], update: HistoryUpdate): Feed[] {
  return update.map(({symbol,period,bars})=>{
    if (bars) return {symbol,period,bars};
    const stored=previous.find(p=>sameSeries(p,{symbol,period}));
    if (!stored) throw Error('Série de histórico indisponível. Reinicie o painel.');
    return stored;
  });
}
