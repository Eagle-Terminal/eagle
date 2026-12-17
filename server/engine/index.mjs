import { HISTORY_SYMBOLS, isCryptoSymbol, isHistorySymbol } from '../../src/chart/historyUniverse.ts';
import { closedCryptoDay, closedSession, createHistoryPilot } from '../historyPilot.mjs';
import { createDailyRepository } from './marketData/historyAdapter.mjs';
import { createDailySync } from './marketData/dailySync.mjs';
import { createDailyQuery } from './marketData/dailyQuery.mjs';
import { createAnalytics } from './analytics/index.mjs';

// Include 420 sessions for long moving averages in addition to the usual 260-session dashboard.
// An IPO can legitimately have fewer sessions. The chart may extend history beyond this window.
export function dailyCalendar(symbols = HISTORY_SYMBOLS, availableAfterMinutes) {
  const groups = { us: [], crypto: [] };
  for (const symbol of new Set(symbols)) {
    if (!isHistorySymbol(symbol)) throw new Error('Unsupported daily symbol');
    groups[isCryptoSymbol(symbol) ? 'crypto' : 'us'].push(symbol);
  }
  return at => Object.entries(groups).filter(([, list]) => list.length).map(([market, list]) => {
    const { date, nextChange } = market === 'us' ? closedSession(at, availableAfterMinutes) : closedCryptoDay(at);
    const target = Date.parse(date + 'T00:00:00Z') / 1000;
    const days = market === 'us' ? 650 : 435;
    return { market, symbols: list, date, nextChange, target, floor: target - (days - 1) * 86400 };
  });
}

// Single composition root for the long-lived process. The HTTP layer owns the store lifetime.
export function createEagleEngine({ dailySync = false, symbols, ...historyOptions }) {
  const { store, now, log, availableAfterMinutes } = historyOptions;
  if (dailySync && !store) throw new Error('Daily sync requires EAGLE_HISTORY_DB');
  const history = createHistoryPilot(historyOptions);
  const daily = dailySync ? createDailySync({
    calendar: dailyCalendar(symbols, availableAfterMinutes),
    source: history.daily.bars,
    repository: createDailyRepository(store, history.daily),
    now, log,
  }) : undefined;
  const analytics = createAnalytics();
  const query = createDailyQuery({ store, now, availableAfterMinutes, analytics });
  return {
    marketData: { history, daily, query }, analytics,
    start() { daily?.start(); },
    async stop() { await daily?.stop(); history.close(); },
  };
}
