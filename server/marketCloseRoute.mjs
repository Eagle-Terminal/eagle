import { HISTORY_SEARCH, historySymbolFor, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { easternCalendarDate } from '../src/dashboard/calendarDates.ts';

const tickers = new Map(HISTORY_SEARCH.flatMap(({ ticker, alias }) =>
  isCryptoSymbol(historySymbolFor(ticker)) ? [] : [[alias ?? ticker, ticker]]));
const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });

function settledDate(now) {
  const [h, m] = hour.format(now).split(':').map(Number);
  const date = new Date(easternCalendarDate(now) + 'T00:00:00Z');
  if (h * 60 + m < 20 * 60 + 30) date.setUTCDate(date.getUTCDate() - 1);
  return date;
}

function normalizeSession(rows, date) {
  const bars = new Map();
  for (const row of rows) {
    const ticker = tickers.get(row.T);
    if (!ticker || ![row.o, row.h, row.l, row.c].every(value => Number.isFinite(value) && value > 0) ||
      !Number.isFinite(row.v) || row.v < 0 || row.h < Math.max(row.o, row.c) || row.l > Math.min(row.o, row.c)) continue;
    bars.set(ticker, { date, open: row.o, high: row.h, low: row.l, close: row.c, volume: row.v });
  }
  return bars;
}

export function createMarketCloseRoute({ key = process.env.MASSIVE_API_KEY, fetch = globalThis.fetch, now = () => new Date() } = {}) {
  let saved;
  let pending;
  let retryAfter = 0;
  async function load() {
    const sessions = [];
    const cursor = settledDate(now());
    const newestAllowed = cursor.toISOString().slice(0, 10);
    let queries = 0;
    for (let days = 0; days < 10 && sessions.length < 2 && queries < 5; days++, cursor.setUTCDate(cursor.getUTCDate() - 1)) {
      if (cursor.getUTCDay() % 6 === 0) continue;
      const date = cursor.toISOString().slice(0, 10);
      queries++;
      const response = await fetch('https://api.massive.com/v2/aggs/grouped/locale/us/market/stocks/' + date + '?adjusted=true&include_otc=false', {
        headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(8_000), redirect: 'error',
      });
      if (!response.ok) throw new Error('Massive market close HTTP ' + response.status);
      const result = await response.json();
      if (result.resultsCount === 0) continue;
      if (!Array.isArray(result.results)) throw new Error('Invalid Massive market data');
      const bars = normalizeSession(result.results, date);
      if (bars.size > 0) sessions.push({ date, bars });
    }
    if (sessions.length !== 2) throw new Error('Incomplete market closes');
    const [current, previous] = sessions;
    return {
      newestAllowed,
      date: current.date,
      previous: previous.date,
      source: 'Massive',
      universe: 'Eagle US',
      total: tickers.size,
      bars: Object.fromEntries([...current.bars].map(([ticker, bar]) => {
        const prior = previous.bars.get(ticker);
        return [ticker, prior ? [prior, bar] : [bar]];
      })),
    };
  }
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': status === 200 && !req.eaglePrivate ? 'public, max-age=120' : 'no-store',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    if (!key) return reply(503, { error: 'Massive market close unavailable' });
    const day = settledDate(now()).toISOString().slice(0, 10);
    if (saved?.newestAllowed === day) return reply(200, saved);
    if (Date.now() < retryAfter && !saved) res.setHeader?.('X-Eagle-Source-Status', 'failed');
    if (Date.now() < retryAfter) return saved ? reply(200, { ...saved, stale: true }) : reply(502, { error: 'Market close unavailable' });
    pending ??= load().then(body => saved = body).catch(error => {
      retryAfter = Date.now() + 120_000;
      throw error;
    }).finally(() => { pending = undefined; });
    try {
      const fresh = await pending;
      res.setHeader?.('X-Eagle-Source-Status','fresh');
      return reply(200, fresh);
    } catch {
      if (!saved) res.setHeader?.('X-Eagle-Source-Status', 'failed');
      return saved ? reply(200, { ...saved, stale: true }) : reply(502, { error: 'Market close unavailable' });
    }
  };
}
