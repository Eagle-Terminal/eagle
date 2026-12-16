import { newYorkInstant, addDays } from '../server/historyPilot.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

// Offline Alpaca stand-in. Page boundaries may split one ticker, or fall between two tickers.
const days = { us: [], crypto: [] };
for (let d = '2025-01-01'; d <= '2027-01-31'; d = addDays(d, 1)) {
  const utc = Date.parse(d + 'T00:00:00Z');
  days.crypto.push({ time: utc, date: d });
  const close = usRegularClose(d);
  if (close === undefined ? new Date(utc).getUTCDay() % 6 !== 0 : close !== null) {
    days.us.push({ time: newYorkInstant(d, 0), date: d });
  }
}

export function dailyBatches(options = {}) {
  const calls = [];
  async function fetch(url, { signal }) {
    const p = url.searchParams;
    calls.push(new URL(url));
    const offset = Number(p.get('page_token') ?? 0);
    const pageSize = Math.min(Number(p.get('limit')), options.pageSize ?? 10000);
    const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
    const symbols = p.get('symbols').split(',').sort();
    const market = url.pathname.includes('/crypto/') ? 'crypto' : 'us';
    const dates = days[market].filter(row => row.time >= start && row.time <= end);
    if (p.get('sort') === 'desc') dates.reverse();
    const custom = await options.before?.({ symbols, offset, signal });
    if (custom) return custom;
    const bars = {};
    let n = 0;
    for (const symbol of symbols) {
      for (const { time, date } of dates) {
        const bar = { t: new Date(time).toISOString(), o: 10, h: 12, l: 9, c: 11, v: 300 };
        if (options.include?.(symbol, date, bar) === false) continue;
        if (n >= offset && n < offset + pageSize) (bars[symbol] ??= []).push(bar);
        n++;
      }
    }
    const token = offset + pageSize < n ? String(offset + pageSize) : null;
    return { ok: true, json: async () => ({ bars, next_page_token: token }) };
  }
  return { calls, fetch };
}
