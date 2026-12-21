import { HISTORY_INITIAL_BARS } from '../chart/historyUniverse.ts';

// Daily recursive catalog metrics use the same seed window in the Screener
// and in the SDK. Independent of a chart's visible range or cache size.
export const METRIC_DAILY_BARS = 1_600;

// Only project a Watchlist SMA if the native daily history can supply the
// same window. No arbitrary formulas or unbounded periods cross the API.
export function simpleWindow(field: string) {
  const period = Number(/^(?:SMA|MA|sma)([1-9]\d{0,3})$/.exec(field)?.[1]);
  return period <= HISTORY_INITIAL_BARS['1D'] ? period : undefined;
}
