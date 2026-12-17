import { createHash } from 'node:crypto';
import { isCryptoSymbol, isHistorySymbol } from '../../../src/chart/historyUniverse.ts';
import { usRegularClose } from '../../../src/dashboard/marketSessions.ts';
import { closedCryptoDay, closedSession, seriesKey } from '../../historyPilot.mjs';

import { DAILY_QUERY_LIMIT, DAILY_WINDOW_LIMIT, DAILY_MAX_ROWS, dailyQueryParams } from './dailyParams.mjs';
export { DAILY_QUERY_LIMIT, DAILY_WINDOW_LIMIT, dailyQueryParams };
const DAY = 86400;
const day = time => new Date(time * 1000).toISOString().slice(0, 10);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const DAILY_QUERY_VERSION = 1;

// Read only the persisted range up to a fixed closed-session cutoff. Never start provider calls.
export function createDailyReadRepository(store) {
  return {
    read(symbol, end, bars) {
      const key = seriesKey(symbol, '1D');
      const revision = store.revision(key);
      const result = store.read(key, end, undefined, bars);
      return { ...result, revision, source: key };
    },
  };
}

export function createDailyQuery({ store, repository = store && createDailyReadRepository(store), now = Date.now, availableAfterMinutes, analytics }) {
  const calendar = new Map();
  let batches = 0, barsRead = 0;
  function regularClose(time) {
    if (!calendar.has(time)) {
      if (calendar.size >= 4096) calendar.delete(calendar.keys().next().value);
      calendar.set(time, usRegularClose(day(time)));
    }
    return calendar.get(time);
  }
  function cutoffs(at) {
    return { us: closedSession(at, availableAfterMinutes).date, crypto: closedCryptoDay(at).date };
  }
  async function query({ symbols, bars = 260, at = now(), metricIds = [] }) {
    if (!Array.isArray(symbols) || !symbols.length || symbols.length > DAILY_QUERY_LIMIT ||
      !symbols.every(isHistorySymbol) || !Number.isInteger(bars) || bars < 1 || bars > DAILY_WINDOW_LIMIT || symbols.length * bars > DAILY_MAX_ROWS ||
      !Array.isArray(metricIds) || metricIds.length > 64 || metricIds.some(id => typeof id !== 'string' || !/^(?:LAB-\d+|MS-\d{3})$/.test(id)) ||
      !Number.isSafeInteger(at) || at < Date.UTC(2026, 0, 2) || at > now() + 60_000) throw new RangeError('Invalid daily query');
    const cutoff = cutoffs(Math.min(at, now()));
    const members = [...new Set(symbols)].sort();
    async function read(symbol) {
      const market = isCryptoSymbol(symbol) ? 'crypto' : 'us';
      const date = cutoff[market];
      const target = Date.parse(date + 'T00:00:00Z') / 1000;
      const result = await repository?.read(symbol, target + DAY, bars);
      const source = result?.source ?? seriesKey(symbol, '1D');
      const missing = { symbol, market, asOf: date, source, state: 'missing', bars: [], version: null, depth: 0 };
      if (!result?.span || result.bars.at(-1)?.time !== target) return missing;
      const history = result.bars;
      const observed = new Set(history.map(b => b.time));
      // Calendar is authoritative only for supported years; outside them report unknown coverage rather than invent days.
      let gaps = 0, calendarUnknown = false;
      for (let time = history[0].time; time <= target; time += DAY) {
        const session = market === 'crypto' ? true : regularClose(time);
        if (session === undefined) calendarUnknown = true;
        else if (session !== null && !observed.has(time)) gaps++;
      }
      const state = gaps ? 'gapped' : history.length < bars ? 'short' : 'ready';
      return { symbol, market, asOf: date, source, revision: result.revision, state, calendarUnknown, gaps,
        depth: history.length, version: digest([source, result.revision, date, history]), bars: history };
    }
    const rows = await Promise.all(members.map(read));
    batches++; barsRead += rows.reduce((count, row) => count + row.depth, 0);
    if (metricIds.length && analytics) {
      const benchmark = members.includes('SPY') ? rows.find(r => r.symbol === 'SPY') : await read('SPY');
      for (const row of rows) {
        if (row.state === 'ready' || row.state === 'short') row.metrics = analytics.evaluate(row, benchmark, metricIds);
      }
    }
    return { schema: DAILY_QUERY_VERSION, at, cutoff, requested: members.length, rows,
      coverage: { ready: rows.filter(r => r.state === 'ready').length, short: rows.filter(r => r.state === 'short').length,
        missing: rows.filter(r => r.state === 'missing').length, gapped: rows.filter(r => r.state === 'gapped').length },
      version: digest([cutoff, rows.map(r => [r.symbol, r.version])]) };
  }
  return { query, cutoffs, available: !!repository, stats: () => ({ batches, barsRead, calendarDays: calendar.size }) };
}
export async function dailyQueryResponse(query, params) {
  const parsed = dailyQueryParams(params);
  const result = (status, data) => ({ status, body: JSON.stringify(data) });
  if (!parsed) return result(400, { error: 'Invalid daily query' });
  if (!query.available) return result(503, { error: 'Daily store unavailable' });
  try {
    const data = await query.query(parsed);
    if (params.get('format') === 'tuple') {
      data.format = 'tuple';
      for (const row of data.rows) row.bars = row.bars.map(b => [b.time, b.open, b.high, b.low, b.close, b.volume]);
    }
    return result(200, data);
  }
  catch (error) {
    if (error instanceof RangeError) return result(400, { error: 'Invalid daily query' });
    return result(503, { error: 'Daily query unavailable' });
  }
}
