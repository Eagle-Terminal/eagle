import { isHistorySymbol } from '../../../src/chart/historyUniverse.ts';

export const DAILY_QUERY_LIMIT = 64;
export const DAILY_WINDOW_LIMIT = 1600;
export const DAILY_MAX_ROWS = 20_000;

export function dailyQueryParams(params) {
  const symbols = (params.get('symbols') ?? '').split(',').filter(Boolean);
  const bars = Number(params.get('bars') ?? 260);
  const at = Number(params.get('at'));
  const metricIds = (params.get('metrics') ?? '').split(',').filter(Boolean);
  if (!symbols.length || symbols.length > DAILY_QUERY_LIMIT || symbols.some(s => !isHistorySymbol(s)) ||
    !Number.isInteger(bars) || bars < 1 || bars > DAILY_WINDOW_LIMIT || symbols.length * bars > DAILY_MAX_ROWS || !Number.isSafeInteger(at) ||
    metricIds.length > 64 || metricIds.some(id => !/^(?:LAB-\d+|MS-\d{3})$/.test(id))) return undefined;
  return { symbols, bars, at, metricIds: [...new Set(metricIds)].sort() };
}
