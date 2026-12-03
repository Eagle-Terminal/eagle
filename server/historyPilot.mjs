// Closed-session chart history for the Eagle pilot: AAPL and MSFT, 1D and 1h, from Alpaca SIP bars.
// Ported from the validated Vite middleware (vite.config.mjs). The batch for an interval is reused until
// a newer NYSE session has closed and Alpaca has had time to publish it.
import { exchangeChartTime } from './chartTime.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

export const SYMBOLS = ['AAPL', 'MSFT'];
export const INTERVALS = new Map([
  ['1D', { timeframe: '1Day', days: 550 }],
  ['1h', { timeframe: '1Hour', days: 30 }],
]);
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const HISTORY_LIMIT = 1000;
const MAX_PAGES = 6;
const POST_MARKET_MINUTES = 240; // Alpaca bars include the post-market, which ends four hours after the close.
const SIP_DELAY_MS = 16 * MINUTE; // Without a paid plan, SIP queries must end at least 15 minutes ago.

export const DEFAULTS = {
  availableAfterMinutes: 30, // Hypothesis: a session is final in Alpaca this long after the post-market ends.
  incompleteRetryMs: 15 * MINUTE,
  maxIncompleteAttempts: 3, // Loads of one session that may return an incomplete batch, the first included.
  failureRetryMs: 30_000,
  requestTimeoutMs: 15_000,
};

const newYorkClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** New York calendar date (YYYY-MM-DD) and minutes after midnight for an instant. */
export function newYork(ms) {
  const p = Object.fromEntries(newYorkClock.formatToParts(ms).map(part => [part.type, part.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);

/** UTC instant of a New York wall-clock time. */
export function newYorkInstant(date, minutes) {
  const wall = Date.parse(date + 'T00:00:00Z') + minutes * MINUTE;
  let instant = wall + 5 * 60 * MINUTE;
  for (let i = 0; i < 2; i++) {
    const seen = newYork(instant);
    instant += wall - (Date.parse(seen.date + 'T00:00:00Z') + seen.minutes * MINUTE);
  }
  return instant;
}

function calendar(date) {
  const close = usRegularClose(date);
  if (close === undefined) throw new Error('The NYSE calendar does not cover ' + date);
  return close;
}

/** When Alpaca is expected to hold the complete bars of a trading day. */
export function availableAt(date, availableAfterMinutes = DEFAULTS.availableAfterMinutes) {
  return newYorkInstant(date, calendar(date) + POST_MARKET_MINUTES + availableAfterMinutes);
}

/** The latest NYSE session whose bars are final, and when the next one is expected. */
export function closedSession(now, availableAfterMinutes = DEFAULTS.availableAfterMinutes) {
  const today = newYork(now).date;
  let date;
  for (let back = 0; back <= 14 && !date; back++) {
    const day = addDays(today, -back);
    if (calendar(day) !== null && availableAt(day, availableAfterMinutes) <= now) date = day;
  }
  if (!date) throw new Error('No closed session found before ' + today);
  for (let ahead = 1; ahead <= 14; ahead++) {
    const day = addDays(date, ahead);
    if (calendar(day) !== null) return { date, nextChange: availableAt(day, availableAfterMinutes) };
  }
  throw new Error('No trading day found after ' + date);
}

/**
 * Start of the newest bar a complete batch must hold for each symbol: the session's daily bar, or for 1h the last
 * post-market hour (19:00 ET, or 16:00 ET after an early close).
 */
export function expectedNewestBar(interval, session) {
  if (interval === '1D') return newYorkInstant(session, 0);
  return newYorkInstant(session, calendar(session) + POST_MARKET_MINUTES - 60);
}

async function loadBars({ interval, session, now, headers, fetch, timeoutMs, countRequest }) {
  const { timeframe, days } = INTERVALS.get(interval);
  const expectedNewest = expectedNewestBar(interval, session);
  const end = Math.min(newYorkInstant(addDays(session, 1), 0) - 1000, now - SIP_DELAY_MS);
  const url = new URL('https://data.alpaca.markets/v2/stocks/bars');
  url.search = new URLSearchParams({
    symbols: SYMBOLS.join(','), timeframe, feed: 'sip', adjustment: 'split', limit: String(HISTORY_LIMIT),
    start: new Date(end - days * DAY).toISOString(), end: new Date(end).toISOString(),
  });
  const grouped = Object.fromEntries(SYMBOLS.map(symbol => [symbol, []]));
  const signal = AbortSignal.timeout(timeoutMs);
  let remaining = HISTORY_LIMIT;
  let pages = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    countRequest();
    pages++;
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    if (!response.ok) throw new Error(`Alpaca HTTP ${response.status}`);
    const data = await response.json();
    for (const symbol of SYMBOLS) {
      const source = data.bars?.[symbol] ?? [];
      if (!Array.isArray(source) || source.length > remaining) throw new Error('Invalid chart history response');
      grouped[symbol].push(...source);
      remaining -= source.length;
    }
    if (!data.next_page_token) break;
    if (page === MAX_PAGES || !remaining || data.next_page_token === url.searchParams.get('page_token')) {
      throw new Error('History exceeded the pilot batch size');
    }
    url.searchParams.set('page_token', data.next_page_token);
  }
  let complete = true;
  const bars = Object.fromEntries(SYMBOLS.map(symbol => {
    const source = grouped[symbol];
    if (!source.length) throw new Error('Missing chart history');
    let previous = -Infinity;
    const series = source.map(({ t, o: open, h: high, l: low, c: close, v: volume }) => {
      const time = exchangeChartTime(Date.parse(t) / 1000);
      if (!(time > previous) || ![open, high, low, close, volume].every(Number.isFinite) ||
        low <= 0 || volume < 0 || low > Math.min(open, close) || high < Math.max(open, close)) {
        throw new Error('Invalid chart history');
      }
      previous = time;
      return { time, open, high, low, close, volume };
    });
    const newest = Date.parse(source.at(-1).t);
    if (newYork(newest).date > session) throw new Error('Chart history includes an unfinished session');
    // The right date is not enough: an hourly batch also needs the session's final post-market hour.
    if (newest < expectedNewest) complete = false;
    return [symbol, series];
  }));
  return { bars, complete, pages, count: SYMBOLS.reduce((sum, symbol) => sum + bars[symbol].length, 0) };
}

/**
 * One retained batch per interval (at most two) and at most one upstream load per interval, shared by every caller.
 * `get` resolves to { state: hit | miss | joined | stale, entry, ttl } or rejects when no batch can be served.
 */
export function createHistoryPilot({ headers, fetch = globalThis.fetch, now = Date.now, log = () => {}, ...options }) {
  const settings = { ...DEFAULTS, ...options };
  const cache = new Map();
  const pending = new Map();
  const failures = new Map();
  const counters = Object.fromEntries([...INTERVALS.keys()].map(interval => [interval, {
    requests: 0, hits: 0, misses: 0, joined: 0, stale: 0, refused: 0, loads: 0, incomplete: 0, exhausted: 0, failures: 0, upstreamCalls: 0,
  }]));

  // A complete batch, or an incomplete one out of attempts, is kept until the next session is expected.
  const settled = entry => entry.complete || entry.attempts >= settings.maxIncompleteAttempts;
  const ttl = (entry, session, at) => Math.max(0, (settled(entry) ? session.nextChange : entry.retryAt) - at);

  function start(interval, session, at) {
    const count = counters[interval];
    count.misses++;
    const request = loadBars({
      interval, session: session.date, now: at, headers, fetch, timeoutMs: settings.requestTimeoutMs,
      countRequest: () => { count.upstreamCalls++; },
    }).then(result => {
      // Failed loads leave no batch, so only incomplete batches of the same session use up attempts.
      const previous = cache.get(interval);
      const attempts = previous?.session === session.date && !previous.complete ? previous.attempts + 1 : 1;
      const json = JSON.stringify(result.bars);
      const entry = {
        session: session.date, complete: result.complete, json, bytes: Buffer.byteLength(json), bars: result.count,
        pages: result.pages, loadedAt: now(), retryAt: now() + settings.incompleteRetryMs, attempts,
      };
      count.loads++;
      if (!result.complete) count.incomplete++;
      if (!result.complete && attempts >= settings.maxIncompleteAttempts) {
        count.exhausted++;
        log(`Chart history ${interval}: session ${session.date} still incomplete after ${attempts} attempts`);
      }
      cache.set(interval, entry);
      failures.delete(interval);
      return entry;
    }, error => {
      count.failures++;
      failures.set(interval, { session: session.date, until: now() + settings.failureRetryMs, message: error.message });
      log(`Chart history ${interval}: ${error.message}`);
      throw error;
    }).finally(() => pending.delete(interval));
    pending.set(interval, request);
    return request;
  }

  async function get(interval) {
    if (!INTERVALS.has(interval)) throw new Error('Unsupported interval');
    const count = counters[interval];
    count.requests++;
    const at = now();
    const session = closedSession(at, settings.availableAfterMinutes);
    const cached = cache.get(interval);
    if (cached?.session === session.date && (settled(cached) || at < cached.retryAt)) {
      count.hits++;
      return { state: 'hit', entry: cached, ttl: ttl(cached, session, at) };
    }
    const failure = failures.get(interval);
    const backingOff = failure?.session === session.date && at < failure.until;
    let request = pending.get(interval);
    let state = 'joined';
    if (request) count.joined++;
    else if (!backingOff) { request = start(interval, session, at); state = 'miss'; }
    try {
      if (!request) throw new Error(failure.message);
      const entry = await request;
      return { state, entry, ttl: ttl(entry, session, now()) };
    } catch (error) {
      // Keep serving the previous closed history while Alpaca is unavailable.
      const previous = cache.get(interval);
      const retry = failures.get(interval);
      if (previous && retry) {
        count.stale++;
        return { state: 'stale', entry: previous, ttl: Math.max(0, retry.until - now()) };
      }
      if (!request) count.refused++;
      throw error;
    }
  }

  function stats() {
    const at = now();
    const session = closedSession(at, settings.availableAfterMinutes);
    return {
      now: new Date(at).toISOString(),
      closedSession: session.date,
      nextSessionExpected: new Date(session.nextChange).toISOString(),
      availableAfterMinutes: settings.availableAfterMinutes,
      retainedBatches: cache.size,
      pendingLoads: pending.size,
      intervals: Object.fromEntries([...INTERVALS.keys()].map(interval => {
        const entry = cache.get(interval);
        const failure = failures.get(interval);
        return [interval, {
          ...counters[interval],
          batch: entry && { session: entry.session, complete: entry.complete, attempts: entry.attempts, bars: entry.bars, bytes: entry.bytes,
            pages: entry.pages, loadedAt: new Date(entry.loadedAt).toISOString() },
          lastFailure: failure && { message: failure.message, retryAt: new Date(failure.until).toISOString() },
        }];
      })),
      upstreamCalls: Object.values(counters).reduce((sum, count) => sum + count.upstreamCalls, 0),
    };
  }

  function upstreamCalls() {
    const calls = Object.fromEntries(Object.entries(counters).map(([interval, count]) => [interval, count.upstreamCalls]));
    return { ...calls, total: Object.values(calls).reduce((sum, value) => sum + value, 0) };
  }

  return { get, stats, upstreamCalls, intervals: [...INTERVALS.keys()] };
}
