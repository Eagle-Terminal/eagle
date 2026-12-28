import { marketStatus } from '../dashboard/marketSessions.ts';
import type { ProbeId } from './catalog.ts';

// Minutes since a verified upstream observation. Never renewed by a cache hit.
export function checkMinutes(now: number): Record<ProbeId, number> {
  const market = marketStatus('us', new Date(now));
  return {
    stocks: market?.open === false ? 60 : 5, crypto: 5, news: 15, assets: 1440,
    fmp: 360, short: 360, sec: 360, fmpEarnings: 60, fmpEconomic: 60, fmpRatings: 60, close: 1440, dex: 15,
    cot: 720, fear: 30, aaii: 720, bea: 360, fed: 60, ecb: 60, auth: 5, storage: 5,
  };
}
