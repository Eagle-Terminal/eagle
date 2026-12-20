import type { Bar } from '../builder/series.ts';

export const MAX_HISTORY_DEMANDS=24;
export type HistoryDemand={symbol:string;period:string;limit:number};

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
