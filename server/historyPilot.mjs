// Closed-session chart history for the Eagle pilot, loaded on demand one series (symbol and interval) at a time
// from Alpaca SIP bars. A series is reused until a newer NYSE session has closed and Alpaca has had time to publish
// it; the least recently used series are dropped when the cache reaches its byte limit. Crypto pairs (BTC/USD) come
// from Alpaca's crypto bars instead, on the UTC day: each day is a session, weekends included (CRYPTO).
import { createBatchQuotes } from './batchQuotes.mjs';
import { identityBreak, isPlaceholder, lastSession, listingStart, PLACEHOLDER_RUN } from './instrumentIdentity.mjs';
import { headBarsQuery } from './historyRelay.mjs';
import { exchangeChartTime } from './chartTime.mjs';
import { HISTORY_FLOOR } from './historyStore.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';
import { HISTORY_INITIAL_BARS, HISTORY_INTERVALS, isCryptoSymbol, isHistorySeries, isHistorySymbol, isIntradayBase } from '../src/chart/historyUniverse.ts';
import { INTRADAY_BASES, groupClock, provisionalDaily } from '../src/chart/intraday.ts';

// `lookbackDays` only bounds the query window: the newest `bars` bars inside it are requested, newest first.
export const INTERVALS = new Map([
  ['1D', { timeframe: '1Day', bars: HISTORY_INITIAL_BARS['1D'], lookbackDays: 1200 }],
  ['1h', { timeframe: '1Hour', bars: HISTORY_INITIAL_BARS['1h'], lookbackDays: 120 }],
  // The intraday bases, stored with extended hours; every intraday timeframe is grouped from one of them.
  ['1m', { timeframe: '1Min', bars: HISTORY_INITIAL_BARS['1m'], lookbackDays: 30 }],
  ['5m', { timeframe: '5Min', bars: HISTORY_INITIAL_BARS['5m'], lookbackDays: 60 }],
  ['30m', { timeframe: '30Min', bars: HISTORY_INITIAL_BARS['30m'], lookbackDays: 120 }],
]);
// Finer bases that can produce a coarser one exactly (clock-aligned buckets, as Alpaca builds them).
const FINER = { '5m': ['1m'], '30m': ['5m', '1m'] };
/** Order of the Alpaca requests waiting for a place: the session's minutes, open charts, background history, warehouse. */
export const PRIORITY = { live: 0, chart: 1, background: 2, warehouse: 3 };
const MAX_WAREHOUSE_PAGES_PER_MINUTE = 90;
const WAREHOUSE_SLOT_RETRY_MS = 1000; // Retry hint when every load slot or the series is taken.
const WAREHOUSE_RATE_LIMIT_RETRY_MS = 60_000; // Back-off hint after Alpaca answers HTTP 429.

function providerError(response) {
  const error = new Error(`Alpaca HTTP ${response.status}`);
  if (response.status === 429) {
    const hint = response.headers?.get?.('retry-after')?.trim();
    const ms = /^\d+$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - Date.now();
    error.retryAfterMs = Math.max(WAREHOUSE_RATE_LIMIT_RETRY_MS, Number.isSafeInteger(ms) ? ms : 0);
  }
  return error;
}
const MAX_WAREHOUSE_BATCH_SYMBOLS = 100;
const WAREHOUSE_OVERLAP_BARS = 5; // Stored daily bars a batch catch-up must reproduce before extending a series.

/** A warehouse request that found no free load slot or page budget: nothing is wrong, ask again after `retryAfterMs`. */
export class WarehouseDeferred extends Error {
  constructor(retryAfterMs) {
    super('Warehouse request deferred');
    this.name = 'WarehouseDeferred';
    this.code = 'WAREHOUSE_DEFERRED';
    this.retryable = true;
    this.retryAfterMs = retryAfterMs;
  }
}
if (HISTORY_INTERVALS.some(interval => !INTERVALS.has(interval))) throw new Error('Unconfigured history interval');
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const PAGE_LIMIT = 10_000; // Alpaca's maximum bars per page.
const MAX_PAGES = 4;
const LIVE_SYMBOLS_PER_REQUEST = 100;
// Ranges: the most bars one request may ask for, and where a range without a lower bound starts (SIP history
// begins in 2016). Alpaca pages hourly bars in slices of about 167, so a range gets pages in proportion to its bars.
export const MAX_RANGE_BARS = 5000;
const HISTORY_START_DATE = '2015-01-01';
const MAX_RANGE_PAGES = 40;
const LATEST_RANGE_TIME = 4_102_444_800; // 2100-01-01, a `before` past any closed session.
const POST_MARKET_MINUTES = 240; // Alpaca bars include the post-market, which ends four hours after the close.
const SIP_DELAY_MS = 16 * MINUTE; // Without a paid plan, SIP queries must end at least 15 minutes ago.

export const DEFAULTS = {
  availableAfterMinutes: 30, // Hypothesis: a session is final in Alpaca this long after the post-market ends.
  incompleteRetryMs: 15 * MINUTE,
  maxIncompleteAttempts: 3, // Loads of one session that may return an incomplete batch, the first included.
  failureRetryMs: 30_000,
  requestTimeoutMs: 15_000,
  maxCacheBytes: 24 * 2 ** 20, // Hypothesis: serialized bars kept for every series, to confirm with the measurements.
  maxQuoteBytes: 8 * 2 ** 20, // Packed daily inputs for overlapping scans, separate from the chart cache.
  quoteWindowMs: 5 * MINUTE,
  maxConcurrentLoads: 4, // Hypothesis: Alpaca loads in flight at once; further loads wait their turn.
  initialBars: {}, // Per interval, overrides HISTORY_INITIAL_BARS (local tests of partial first answers).
  store: undefined, // A historyStore.mjs store: bars persist there and Alpaca is asked only for what it lacks.
  overlapBars: 5, // Stored bars fetched again next to each missing stretch, to detect a new split adjustment.
  maxPagesPerMinute: 180, // Alpaca pages in any minute, every caller together (the plan allows 200).
  maxWarehousePagesPerMinute: 60, // Of those, the most the warehouse may use (capped at 90).
  ticketIdleMs: 10_000, // A symbol keeps its place in the Alpaca queue this long after its last load ended.
  livePagesReserve: 10, // Of those, the pages only the session in progress may use (one page refreshes 100 symbols).
  // The session in progress: minutes asked again on every refresh (corrections), how often the refresh runs, how long a
  // symbol is refreshed after the last chart asked for it, and how many symbols it may hold.
  liveOverlapMinutes: 15,
  liveIntervalMs: 60_000,
  liveIdleMs: 3 * MINUTE,
  maxLiveSymbols: 200,
};

/** Cache key of a series. Market, feed and adjustment are part of it so a future change cannot mix data. */
export const seriesKey = (symbol, interval) => `v1|${isCryptoSymbol(symbol) ? 'crypto|us' : 'sip|split'}|${symbol}|${interval}`;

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
 * Start of the newest bar a complete series must hold: the session's daily bar; for 1h the last post-market hour
 * (19:00 ET, or 16:00 ET after an early close); on an intraday base, any bar of the session, since a thinly traded
 * asset has none in its last minutes and the session is final once it is closed (closedSession).
 */
export function expectedNewestBar(interval, session) {
  if (interval === '1D') return newYorkInstant(session, 0);
  if (isIntradayBase(interval)) return newYorkInstant(session, 240);
  return newYorkInstant(session, calendar(session) + POST_MARKET_MINUTES - 60);
}

/** Instant of a chart time (a New York wall-clock time written as UTC seconds). */
export function chartInstant(time) {
  const ms = time * 1000;
  const midnight = Math.floor(ms / DAY) * DAY;
  return newYorkInstant(new Date(midnight).toISOString().slice(0, 10), Math.floor((ms - midnight) / MINUTE)) + ms % MINUTE;
}

/**
 * Last instant a query for the closed `session` may reach: the end of its post-market, and never what the feed still
 * withholds. SIP trades again from 21:00 ET, but those hours belong to the next session and are not over: covering the
 * day to midnight on the evening of the load would lose them. The next session's query continues from here.
 */
const sessionEnd = (session, now) =>
  Math.min(newYorkInstant(session, calendar(session) + POST_MARKET_MINUTES) - 1000, now - SIP_DELAY_MS);

/** UTC instant of midnight starting a date (YYYY-MM-DD). */
const utcMidnight = date => Date.parse(date + 'T00:00:00Z');
const utcDate = ms => new Date(ms).toISOString().slice(0, 10);
// Hypothesis: Alpaca's crypto minutes of a UTC day are final this long after midnight.
export const CRYPTO_AVAILABLE_MINUTES = 5;

/** The latest UTC day whose crypto bars are final, and when the next one is expected: every day, weekends included. */
export function closedCryptoDay(now) {
  const date = addDays(utcDate(now - CRYPTO_AVAILABLE_MINUTES * MINUTE), -1);
  return { date, nextChange: utcMidnight(addDays(date, 2)) + CRYPTO_AVAILABLE_MINUTES * MINUTE };
}

/**
 * How the service reads one market. Stocks and funds: Alpaca SIP split-adjusted bars, NYSE sessions, chart times on the
 * New York clock. Crypto: Alpaca's US crypto bars, the UTC day as the session and chart times on the UTC clock (the
 * chart time of an instant is its UTC seconds), with no SIP delay.
 */
const STOCKS = {
  url: 'https://data.alpaca.markets/v2/stocks/bars', params: { feed: 'sip', adjustment: 'split' }, daily: 'regular',
  chartTime: exchangeChartTime, instant: time => chartInstant(time), dateOf: ms => newYork(ms).date,
  closed: (now, availableAfterMinutes) => closedSession(now, availableAfterMinutes),
  expectedNewest: (interval, session) => expectedNewestBar(interval, session),
  end: (session, now) => sessionEnd(session, now),
  liveStart: session => newYorkInstant(session, 240),
  liveEnd: at => at - SIP_DELAY_MS,
};
export const CRYPTO = {
  url: 'https://data.alpaca.markets/v1beta3/crypto/us/bars', params: {}, daily: 'continuous',
  chartTime: time => time, instant: time => time * 1000, dateOf: utcDate,
  closed: now => closedCryptoDay(now),
  // The day's daily bar, and on an intraday base any bar of the day.
  expectedNewest: (interval, session) => utcMidnight(session),
  end: (session, now) => Math.min(utcMidnight(addDays(session, 1)) - 1000, now),
  liveStart: utcMidnight,
  // Up to now, past midnight too: the minutes of the new day are served with the day that is not final yet, whose
  // provisional daily bar counts only its own minutes.
  liveEnd: at => at,
};
export const marketOf = symbol => isCryptoSymbol(symbol) ? CRYPTO : STOCKS;

// Only an explicit terminal token can establish a persistent history floor.
function nextPage(token, seen, persistent) {
  if (token === null || (!persistent && token === undefined)) return false;
  if (typeof token !== 'string' || !token.trim()) throw new Error('Invalid chart history response');
  if (seen.has(token)) throw new Error('History exceeded the page limit');
  seen.add(token);
  return true;
}

/**
 * Up to `wanted` bars in [start, end], newest first from Alpaca, returned oldest first. `reachedStart` tells that
 * Alpaca holds no older bars in the window. Past `maxPages`, `strict` fails the load unless it already holds `enough`
 * bars; otherwise the bars so far return. With `keepPartial` they also return, along with `deferred`, when the
 * warehouse's page budget ends after some page: the caller stores what was already paid for before giving up.
 */
async function fetchBars(options) {
  const { symbol, timeframe, start, end, wanted, maxPages, strict, headers, fetch, timeoutMs, countRequest, beforePage, cancel,
    market = marketOf(symbol), recent, overlap, invalidate, enough, keepPartial } = options;
  // A chart requesting a batch's daily tail can use the whole window, or
  // request the missing prefix and confirm the adjustment at their junction.
  if (recent?.length) {
    const floor = market.chartTime(start / 1000), top = market.chartTime(end / 1000);
    const tail = recent.filter(b => b.time >= floor && b.time <= top);
    const newest = tail.length ? market.instant(tail.at(-1).time) : undefined;
    if (tail.length >= wanted) return { bars: tail.slice(-wanted), pages: 0, reachedStart: false, newest };
    if (overlap && tail.length > overlap) {
      const prefix = await fetchBars({ ...options, recent: undefined, end: market.instant(tail[overlap - 1].time),
        wanted: wanted - tail.length + overlap });
      if (matchesTail(prefix.bars, tail, overlap)) {
        return { ...prefix, bars: prefix.bars.concat(tail.slice(overlap)), newest };
      }
      invalidate();
      const whole = await fetchBars({ ...options, recent: undefined });
      return { ...whole, pages: prefix.pages + whole.pages };
    }
  }
  const url = new URL(market.url);
  url.search = new URLSearchParams({
    symbols: symbol, timeframe, ...market.params, sort: 'desc', limit: String(Math.min(wanted, PAGE_LIMIT)),
    start: new Date(start).toISOString(), end: new Date(end).toISOString(),
  });
  const newestFirst = [];
  const tokens = new Set();
  let pages = 0;
  let reachedStart = false;
  let deferred;
  for (let page = 1; ; page++) {
    try { await beforePage?.(); } catch (error) {
      if (!keepPartial || !(error instanceof WarehouseDeferred) || !newestFirst.length) throw error;
      deferred = error;
      break;
    }
    countRequest();
    pages++;
    // Each page has its own time limit: the wait for a place in the minute's budget is not Alpaca's time.
    const signal = cancel ? AbortSignal.any([AbortSignal.timeout(timeoutMs), cancel]) : AbortSignal.timeout(timeoutMs);
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    if (!response.ok) throw providerError(response);
    const data = await response.json();
    // A malformed page must not certify a history floor; {bars:{}} legitimately means no trades. The strict
    // (memory-only head) load stores no coverage, so it still reads an empty list as no bars.
    const container = data?.bars;
    if (!container || typeof container !== 'object' || Array.isArray(container) && (!strict || container.length)) {
      throw new Error('Invalid chart history response');
    }
    const source = Object.hasOwn(container, symbol) ? container[symbol] : [];
    if (Object.keys(container).some(key => key !== symbol) || !Array.isArray(source) ||
      source.length > Math.min(PAGE_LIMIT, wanted - newestFirst.length)) throw new Error('Invalid chart history response');
    newestFirst.push(...source);
    // Without a next page, Alpaca holds no older bars in the window.
    if (!nextPage(data.next_page_token, tokens, !strict)) { reachedStart = newestFirst.length < wanted; break; }
    if (newestFirst.length >= wanted) break;
    if (page === maxPages) {
      if (strict && !(newestFirst.length >= enough)) throw new Error('History exceeded the page limit');
      break;
    }
    url.searchParams.set('page_token', data.next_page_token);
    url.searchParams.set('limit', String(Math.min(wanted - newestFirst.length, PAGE_LIMIT)));
  }
  const oldestFirst = newestFirst.reverse();
  let previous = -Infinity;
  const bars = oldestFirst.map(({ t, o: open, h: high, l: low, c: close, v: volume }) => {
    const instant = Date.parse(t);
    if (!(instant >= start && instant <= end)) throw new Error('Invalid chart history');
    const time = market.chartTime(instant / 1000);
    if (!(time > previous) || (timeframe === '1Day' && time % 86400 !== 0) || ![open, high, low, close, volume].every(Number.isFinite) ||
      low <= 0 || volume < 0 || low > Math.min(open, close) || high < Math.max(open, close)) {
      throw new Error('Invalid chart history');
    }
    previous = time;
    return { time, open, high, low, close, volume };
  });
  return { bars, pages, reachedStart, deferred, newest: oldestFirst.length ? Date.parse(oldestFirst.at(-1).t) : undefined };
}

async function loadSeries({ symbol, interval, session, now, wanted, since = listingStart(symbol), ...rest }) {
  const market = marketOf(symbol);
  const { timeframe, lookbackDays } = INTERVALS.get(interval);
  const expectedNewest = market.expectedNewest(interval, lastSession(symbol, session));
  const end = market.end(session, now);
  const sized = wanted > INTERVALS.get(interval).bars;
  const { bars, pages, reachedStart, newest } = await fetchBars({
    symbol, timeframe, start: Math.max(end - lookbackDays * DAY, since && market.instant(since)), end, wanted, maxPages: MAX_PAGES, strict: true, ...rest,
    // A larger head past the page limit is served short once it holds a standard head; the browser asks for the rest.
    enough: sized ? INTERVALS.get(interval).bars : undefined,
  });
  if (!bars.length) throw new Error('Missing chart history');
  if (market.dateOf(newest) > session) throw new Error('Chart history includes an unfinished session');
  // The right date is not enough: an hourly series also needs the session's final post-market hour.
  // A larger head may run out of the lookback window, which says nothing about where the history starts.
  return { bars, complete: newest >= expectedNewest, pages, reachedStart: reachedStart && !(sized && bars.length < wanted) };
}

/**
 * Up to `wanted` bars before the chart time `before` (and after `after`, when given), within closed sessions.
 * `coveredUntil` is the exclusive chart time up to which no bar is missing: `before`, or the end of the closed session.
 */
/** Exclusive chart time up to which a range before `before` can be complete: `before`, or the end of the closed session. */
export function rangeTop(session, now, before, market = STOCKS) {
  const limit = market.end(session, now);
  return market.instant(before) - 1000 <= limit ? before : market.chartTime(Math.floor(limit / 1000)) + 1;
}

/** `since`: chart time where the history of the symbol starts; nothing older is asked for (instrumentIdentity.mjs). */
export async function loadRange({ symbol, interval, session, now, before, after, wanted, since = listingStart(symbol), ...rest }) {
  const market = marketOf(symbol);
  const { timeframe } = INTERVALS.get(interval);
  const end = Math.min(market.instant(before) - 1000, market.end(session, now));
  const oldest = market.instant(Math.max(since, Date.parse(HISTORY_START_DATE + 'T00:00:00Z') / 1000));
  const start = after === undefined ? oldest : Math.max(market.instant(after) + 1000, since && oldest);
  const coveredUntil = rangeTop(session, now, before, market);
  if (end < start) return { bars: [], pages: 0, reachedStart: true, coveredUntil };
  const maxPages = Math.min(MAX_RANGE_PAGES, Math.ceil(wanted / 100) + 2);
  const { bars, pages, reachedStart, deferred } = await fetchBars({ symbol, timeframe, start, end, wanted, maxPages, strict: false, ...rest });
  return { bars, pages, reachedStart, coveredUntil, deferred };
}

/**
 * Minute or daily bars of several symbols in [start, end] (instants), oldest first by symbol, in chart time. Each page is one counted
 * request and waits for the limiter. Alpaca fills a page symbol after symbol, so the pages follow its token to the end.
 */
async function fetchBatch({ symbols, start, end, headers, fetch, timeoutMs, countRequest, beforePage, market = STOCKS, timeframe = '1Min', maxPages = MAX_RANGE_PAGES, cancel, persistent = false }) {
  const url = new URL(market.url);
  url.search = new URLSearchParams({
    symbols: symbols.join(','), timeframe, ...market.params, sort: 'asc', limit: String(PAGE_LIMIT),
    start: new Date(start).toISOString(), end: new Date(end).toISOString(),
  });
  // A page repeats each daily timestamp for many instruments. Convert once
  // per load rather than repeating the New York timezone lookup per candle.
  const days = timeframe === '1Day' ? new Map() : undefined;
  const out = new Map(symbols.map(symbol => [symbol, []]));
  const tokens = new Set();
  for (let page = 1; page <= maxPages; page++) {
    await beforePage?.();
    countRequest();
    const signal = cancel ? AbortSignal.any([AbortSignal.timeout(timeoutMs), cancel]) : AbortSignal.timeout(timeoutMs);
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    if (!response.ok) throw providerError(response);
    const data = await response.json();
    // An absent or malformed page must never certify a history floor in SQLite.
    if (!data?.bars || typeof data.bars !== 'object' || Array.isArray(data.bars)) {
      throw new Error('Invalid chart history response');
    }
    let rows = 0;
    for (const [symbol, source] of Object.entries(data.bars ?? {})) {
      const held = out.get(symbol);
      if (!held || !Array.isArray(source)) throw new Error('Invalid chart history response');
      rows += source.length;
      if (days && rows > PAGE_LIMIT) throw new Error('Invalid chart history response');
      for (const { t, o: open, h: high, l: low, c: close, v: volume } of source) {
        const instant = Date.parse(t);
        if (days && (instant < start || instant > end)) continue;
        const time = days?.get(t) ?? market.chartTime(instant / 1000);
        if (days && time % 86400 !== 0) throw new Error('Invalid chart history response');
        if (days && days.size < 1024) days.set(t, time);
        if (!(time > (held.at(-1)?.time ?? -Infinity)) || ![open, high, low, close, volume].every(Number.isFinite) ||
          low <= 0 || volume < 0 || low > Math.min(open, close) || high < Math.max(open, close)) throw new Error('Invalid chart history');
        held.push({ time, open, high, low, close, volume });
      }
    }
    if (!nextPage(data.next_page_token, tokens, persistent)) return out;
    url.searchParams.set('page_token', data.next_page_token);
  }
  throw new Error('History exceeded the page limit');
}

/**
 * The global Alpaca limiter. `run` keeps at most `limit` loads at once; `page` holds each page until the last minute has
 * room for it (`perMinute` pages). Both serve the most urgent priority first (PRIORITY), then in arrival order. The last
 * `reserve` pages of each minute are kept for the session in progress, so history loads never use up its minute.
 * Within a priority, a `ticket` (from `ticket()`) orders the work of one chart's opening ahead of charts that asked
 * later, so the first charts fill their screen instead of all finishing together; without one, arrival order. A
 * `signal` withdraws a load or page still waiting.
 *
 * PRIORITY.warehouse never waits, so it never holds a place (or a caller's lock) while idle: its loads and pages start
 * at once or reject with WarehouseDeferred. Its pages count against the limits above and also against
 * `warehousePerMinute`.
 */
export function limiter(limit, perMinute = Infinity, clock = Date.now, reserve = 0, warehousePerMinute = DEFAULTS.maxWarehousePagesPerMinute) {
  if (!Number.isInteger(warehousePerMinute) || warehousePerMinute < 0) throw new Error('Invalid warehouse page budget');
  const warehouseLimit = Math.min(warehousePerMinute, MAX_WAREHOUSE_PAGES_PER_MINUTE);
  let running = 0, peakRunning = 0, peakWaiting = 0, peakMinute = 0, delayed = 0, order = 0, timer;
  let deferredLoads = 0, deferredPages = 0;
  const queue = [];
  const waitingPages = [];
  const recent = []; // Start of the pages of the last minute.
  const warehouseRecent = []; // The warehouse ones among them.
  const names = Object.fromEntries(Object.entries(PRIORITY).map(([name, value]) => [value, name]));
  const pageWaits = Object.fromEntries(Object.keys(PRIORITY).map(name => [name, { pages: 0, delayed: 0, maxWaitMs: 0 }]));
  const before = (a, b) => a.priority - b.priority || a.ticket - b.ticket || a.order - b.order;
  const first = list => list.reduce((best, item, index) => before(item, list[best]) < 0 ? index : best, 0);
  // Adds a waiting item, withdrawn with a rejection when its signal aborts first.
  const wait = (list, item, signal) => {
    if (signal?.aborted) return item.reject(signal.reason);
    list.push(item);
    signal?.addEventListener('abort', () => {
      const index = list.indexOf(item);
      if (index >= 0) { list.splice(index, 1); item.reject(signal.reason); }
    }, { once: true });
  };
  const next = () => {
    if (running >= limit || !queue.length) return;
    running++;
    peakRunning = Math.max(peakRunning, running);
    const { task, resolve, reject } = queue.splice(first(queue), 1)[0];
    // The place is free before the caller resumes, so its next request does not find its own load still counted.
    Promise.resolve().then(task).finally(() => { running--; next(); }).then(resolve, reject);
  };
  const run = (task, priority = PRIORITY.chart, { ticket, signal } = {}) => new Promise((resolve, reject) => {
    if (priority === PRIORITY.warehouse && !signal?.aborted) {
      drain(); // Waiting pages of the other callers go first.
      const retryAfterMs = Math.max(budgetWait(clock()), running >= limit ? WAREHOUSE_SLOT_RETRY_MS : 0);
      if (retryAfterMs > 0) { deferredLoads++; return reject(new WarehouseDeferred(retryAfterMs)); }
    }
    const at = order++;
    wait(queue, { task, resolve, reject, priority, ticket: ticket ?? at, order: at }, signal);
    next();
    peakWaiting = Math.max(peakWaiting, queue.length);
  });
  const prune = at => {
    for (const list of [recent, warehouseRecent]) while (list.length && list[0] <= at - MINUTE) list.shift();
  };
  // Milliseconds until both the warehouse budget and the global one (less the live reserve) have room; 0 when they do.
  const budgetWait = at => {
    prune(at);
    const until = (list, max) => list.length < max ? 0 : max > 0 ? list[list.length - max] + MINUTE - at : MINUTE;
    return Math.max(until(warehouseRecent, warehouseLimit), until(recent, perMinute - reserve));
  };
  const drain = () => {
    const at = clock();
    prune(at);
    while (waitingPages.length && recent.length < perMinute) {
      const index = first(waitingPages);
      if (waitingPages[index].priority !== PRIORITY.live && recent.length >= perMinute - reserve) break;
      recent.push(at);
      const page = waitingPages.splice(index, 1)[0];
      const wait = pageWaits[names[page.priority]];
      if (wait) { wait.pages++; wait.maxWaitMs = Math.max(wait.maxWaitMs, at - page.queuedAt); if (at > page.queuedAt) wait.delayed++; }
      page.resolve();
    }
    peakMinute = Math.max(peakMinute, recent.length);
    if (waitingPages.length && !timer) {
      timer = setTimeout(() => { timer = undefined; drain(); }, Math.max(10, recent[0] + MINUTE - at + 5));
      timer.unref?.();
    }
  };
  const warehousePage = signal => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    drain();
    const at = clock();
    const retryAfterMs = budgetWait(at);
    if (retryAfterMs > 0) { deferredPages++; return reject(new WarehouseDeferred(retryAfterMs)); }
    recent.push(at);
    warehouseRecent.push(at);
    peakMinute = Math.max(peakMinute, recent.length);
    pageWaits.warehouse.pages++;
    resolve();
  });
  const page = (priority = PRIORITY.chart, { ticket, signal } = {}) => priority === PRIORITY.warehouse ? warehousePage(signal) : new Promise((resolve, reject) => {
    const at = order++;
    wait(waitingPages, { resolve, reject, priority, ticket: ticket ?? at, order: at, queuedAt: clock() }, signal);
    drain();
    if (waitingPages.length) delayed++;
  });
  return Object.assign(run, {
    page,
    ticket: () => order++,
    waiting: () => queue.length,
    stats: () => {
      const at = clock();
      return { limit, running, waiting: queue.length, peakRunning, peakWaiting, perMinute: Number.isFinite(perMinute) ? perMinute : null,
        pagesLastMinute: recent.filter(time => time > at - MINUTE).length, peakPagesPerMinute: peakMinute, delayedPages: delayed, waitingPages: waitingPages.length,
        pagesByPriority: structuredClone(pageWaits),
        warehouse: { perMinute: warehouseLimit, pagesLastMinute: warehouseRecent.filter(time => time > at - MINUTE).length,
          deferredLoads, deferredPages } };
    },
  });
}

const newCounters = () => ({
  requests: 0, hits: 0, misses: 0, joined: 0, stale: 0, refused: 0, loads: 0, incomplete: 0, exhausted: 0, failures: 0,
  upstreamCalls: 0, evictions: 0, reloads: 0, ranges: 0, rangeJoined: 0, rangeBars: 0,
  // With a store: Alpaca pages that filled history (populate) or reached the closed session above stored bars (renewal),
  // series dropped after a price change in the overlap (resets), volume corrections, and answers cut short by a failure.
  populatePages: 0, renewalPages: 0, resets: 0, corrections: 0, partial: 0, storeReads: 0, derivedBars: 0, storedOnly: 0,
  // Requests that waited for another request's fetch of the same series instead of asking Alpaca again.
  sharedFetches: 0,
  // Range loads withdrawn because every chart that asked for them closed or changed series.
  cancelled: 0,
});

// Prices equal (within rounding of a stored double) means the same adjustment; volume alone may be corrected later.
const samePrice = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
const sameAdjustment = (a, b) => a.time === b.time && ['open', 'high', 'low', 'close'].every(field => samePrice(a[field], b[field]));
const matchesTail = (bars, tail, count) => bars.length >= count &&
  bars.slice(-count).every((bar, i) => sameAdjustment(bar, tail[i]) && bar.volume === tail[i].volume);

// Reopen a closed daily window using one batch of deltas, anchored by the
// chart's overlap. Only hold the small anchors while waiting for the network.
// A gap, an adjustment or insufficient depth falls back to a clean window.
async function renewDaily({ db, market, symbols, date, depth, overlap, top, fetchDaily, bySymbol, renewals }) {
  const anchors = new Map();
  for (const symbol of symbols) {
    const key = seriesKey(symbol, '1D');
    const info = db.info(key);
    if (!info?.complete || info.session >= date) continue;
    const edge = db.head(key, overlap)?.bars;
    if (!edge?.length || edge.at(-1).time !== utcMidnight(info.session) / 1000) continue;
    // Do not widen a whole group to years of data for a single sparse ticker.
    // Trading again after placeholder bars needs the longer look of an individual load (instrumentIdentity.mjs).
    if (edge.length === overlap && edge.every(isPlaceholder)) continue;
    if (edge[0].time * 1000 >= top - 31 * DAY) anchors.set(symbol, edge);
  }
  if (!anchors.size) return top;
  const from = market.instant(Math.min(...Array.from(anchors.values(), edge => edge[0].time)));
  const fresh = await fetchDaily([...anchors.keys()], from, top);
  let fallback = top;
  for (const [symbol, edge] of anchors) {
    const delta = fresh.get(symbol).filter(bar => bar.time >= edge[0].time);
    if (delta.at(-1)?.time !== utcMidnight(date) / 1000) {
      // Only a bar at the expected close can advance this series.
      bySymbol.set(symbol, []);
      continue;
    }
    if (!edge.every((bar, i) => delta[i] && sameAdjustment(bar, delta[i]))) {
      fallback = from;
      continue;
    }
    const kept = Math.max(0, depth - delta.length);
    let prefix = [];
    if (kept) {
      const read = db.read(seriesKey(symbol, '1D'), edge[0].time, undefined, kept);
      if (read.bars.length < kept && read.span?.start !== HISTORY_FLOOR) continue;
      prefix = read.bars;
    }
    bySymbol.set(symbol, prefix.concat(delta));
    renewals.set(symbol, delta);
  }
  return fallback;
}

/**
 * One cached series per symbol and interval, loaded on demand, with at most one upstream load per series and session
 * shared by every caller. `get` resolves to { state: hit | miss | joined | stale, entry, ttl } or rejects when nothing can be
 * served.
 */
export function createHistoryPilot({ headers, fetch = globalThis.fetch, now = Date.now, log = () => {}, ...options }) {
  const settings = { ...DEFAULTS, ...options };
  const cache = new Map();
  // Loads in flight by series and session: a request made after the session changed never joins an older load.
  const pending = new Map();
  const loadKey = (key, session) => `${key}@${session}`;
  const loading = key => [...pending.keys()].some(item => item.startsWith(key + '@'));
  // Loads of the series' latest session, kept apart from the bars so dropping a series does not restart its
  // incomplete-load limit. Bounded by the validated universe, like the counters.
  const tallies = new Map();
  const failures = new Map();
  // Bounded by the validated universe: at most one set of counters per series.
  const counters = new Map();
  // Alpaca requests at once, across every series; the excess waits in arrival order. Only the requests to Alpaca take a
  // place: bars already in the store or in the cache are served while the queue is full.
  const alpaca = limiter(settings.maxConcurrentLoads, settings.maxPagesPerMinute, now, Math.min(settings.livePagesReserve, Math.floor(settings.maxPagesPerMinute / 4)),
    settings.maxWarehousePagesPerMinute);
  // With a store, the Alpaca request filling a missing stretch of each series, released once its bars are written. A
  // request finding one in flight waits for it and reads the store again: concurrent requests over the same gap share
  // one fetch, and the fetches of one series run one at a time.
  const fetching = new Map();
  // Exact ranges share a request. Without SQLite a range reaching the latest
  // day can also supply the temporary daily input window.
  const ranges = new Map();
  const dailyRanges = new Map();
  const initialBars = interval => settings.initialBars[interval] ?? INTERVALS.get(interval).bars;
  // One ticket per symbol while its chart keeps asking (loads in flight, or the last ended under `ticketIdleMs` ago):
  // the head, the 1D series and each range of one opening share the place of the first request.
  const tickets = new Map();
  function ticketFor(symbol) {
    let held = tickets.get(symbol);
    if (!held || !held.active && now() - held.idleAt > settings.ticketIdleMs) tickets.set(symbol, held = { ticket: alpaca.ticket(), active: 0, idleAt: 0 });
    held.active++;
    return { ticket: held.ticket, done: () => { if (--held.active === 0) held.idleAt = now(); } };
  }
  let cacheBytes = 0;
  let evictions = 0;
  const countersFor = key => counters.get(key) ?? counters.set(key, newCounters()).get(key);

  /**
   * Daily bars of a stock without the ones that may belong to another instrument, for tickers nobody reviewed: undefined
   * when there is no such break. It is recorded for review. When older bars were already stored nothing is cut, so a
   * company back from a long halt keeps its history. `newerTrades`: see identityBreak.
   */
  function splitIdentity(symbol, bars, newerTrades) {
    if (marketOf(symbol) !== STOCKS) return undefined;
    const found = identityBreak(symbol, bars, newerTrades);
    if (!found) return undefined;
    const { index, kind, before, after } = found, db = settings.store;
    const cut = !db?.edge(seriesKey(symbol, '1D'), HISTORY_FLOOR, before.time + 1, 1).length;
    if (db && db.review(symbol)?.at !== (after?.time ?? before.time + 86_400)) {
      db.addReview(symbol, { at: after?.time ?? before.time + 86_400, cut, kind, before, after });
      log(`Chart history ${symbol}: the bars up to ${utcDate(before.time * 1000)} may be of another instrument (${kind}); review pending`);
    }
    return cut ? bars.slice(index) : undefined;
  }

  // A complete series, or an incomplete one out of attempts, is kept until the next session is expected.
  const settled = entry => entry.complete || entry.attempts >= settings.maxIncompleteAttempts;
  const ttl = (entry, session, at) => Math.max(0, (settled(entry) ? session.nextChange : entry.retryAt) - at);

  /**
   * The newest bars of a coarser intraday base below `upper`, produced from a finer base stored over that stretch and
   * written to the store: only whole buckets, so the stretch it covers starts at the first bucket the finer base holds
   * entirely. Undefined when no finer base holds the bars just below `upper`.
   */
  function derive({ key, symbol, interval, session, upper, floor, need, sessionTop, revision, signal, strict }) {
    const db = settings.store;
    const size = (INTRADAY_BASES[interval] ?? 0) * 60;
    for (const finer of FINER[interval] ?? []) {
      const fineKey = seriesKey(symbol, finer);
      const ratio = INTRADAY_BASES[interval] / INTRADAY_BASES[finer];
      const limit = (need + 1) * ratio;
      const read = db.read(fineKey, upper, floor > HISTORY_FLOOR ? floor - 1 : undefined, limit, strict);
      if (!read.span) continue;
      const lowest = read.bars.length === limit ? read.bars[0].time : Math.max(read.span.start, floor);
      const start = Math.ceil(lowest / size) * size;
      const end = Math.floor(upper / size) * size === upper ? upper : Math.floor((upper - 1) / size) * size;
      if (!(end > start)) continue;
      const bars = groupClock(read.bars.filter(bar => bar.time >= start && bar.time < end), INTRADAY_BASES[interval]);
      const info = upper === sessionTop ? db.info(fineKey) : undefined;
      const state = info?.session === session.date ? { date: info.session, complete: !!info.complete } : undefined;
      // Finer bars alone cannot confirm a split. Check every overlap under the write lock.
      // If unverified, let the ordinary provider path check the seam and retire siblings together.
      signal?.throwIfAborted();
      const saved = db.write(key, bars, start, end, state, { revision, matches: sameAdjustment, confirmed: false },
        db.unverified(fineKey, start, end));
      if (saved === 'conflict') return { conflict: true };
      if (!saved || saved === 'incomplete') continue;
      return { bars, start, corrections: saved.corrections };
    }
    return undefined;
  }

  /**
   * With a store: up to `wanted` bars before `before` (and newer than `after`), read from the stored complete stretches
   * and fetched from Alpaca only where a stretch is missing. Each fetch also asks for up to `overlapBars` stored bars on
   * each side; a price that differs there, confirmed by a second independent fetch, means a new adjustment, so the series
   * is archived and loaded again, and stored bars of the old adjustment never join the answer. An answer lacking stored
   * bars, or an unconfirmed difference, changes nothing. A failure after some bars were found returns them, cut short.
   */
  async function storedRange({ key, symbol, interval, session, at, before, after, wanted, count, priority, ticket, signal }) {
    const db = settings.store;
    const market = marketOf(symbol);
    const top = rangeTop(session.date, at, before, market);
    const sessionTop = rangeTop(session.date, at, LATEST_RANGE_TIME, market);
    const floor = after === undefined ? HISTORY_FLOOR : after + 1;
    const expectedNewest = market.chartTime(Math.floor(market.expectedNewest(interval, lastSession(symbol, session.date)) / 1000));
    // The warehouse asks again for coverage an earlier version may have declared without having it; charts just read it.
    const strict = priority === PRIORITY.warehouse;
    // End of the session's day in chart time. The daily bar is the only one of its day, so with it the whole day is
    // covered; an intraday base is covered only as far as it was asked (sessionEnd).
    const dayEnd = Date.parse(addDays(session.date, 1) + 'T00:00:00Z') / 1000;
    const totals = { pages: 0, upstreamMs: 0, storeMs: 0, queueMs: 0, populatePages: 0, renewalPages: 0, derivedBars: 0 };
    const timed = (field, work) => { const t = performance.now(); try { return work(); } finally { totals[field] += performance.now() - t; } };
    // One call retires the series at most once: a provider whose prices depend on the query bounds fails closed.
    let retired = false;
    for(let attempt = 1; ; attempt++) {
      // Another load may drop the series while this one waits for Alpaca: its bars would then mix two adjustments.
      const revision = db.revision(key);
      const parts = []; // Newest stretch first.
      let restart = false;
      let need = wanted, upper = top, reachedStart = false, reset = false, cutShort = false;
      while (need > 0 && upper > floor) {
        signal?.throwIfAborted();
        const stored = timed('storeMs', () => db.read(key, upper, after, need, strict));
        count.storeReads++;
        if (stored.span) {
          if (stored.bars.length) { parts.push(stored.bars); need -= stored.bars.length; }
          if (need > 0 && stored.span.start <= floor) reachedStart = true;
          if (need === 0 || reachedStart) break;
          upper = stored.span.start;
          continue;
        }
        // Another request is filling a stretch of this series: wait for it, then read the store again.
        const inFlight = fetching.get(key);
        if (inFlight) {
          // The warehouse never waits, not even for a fetch of the same series.
          if (priority === PRIORITY.warehouse) throw new WarehouseDeferred(WAREHOUSE_SLOT_RETRY_MS);
          count.sharedFetches++;
          const waitedAt = performance.now();
          await inFlight;
          totals.queueMs += performance.now() - waitedAt;
          if (db.revision(key) !== revision) { restart = true; break; }
          continue;
        }
        // A finer base that holds the stretch below `upper` gives this base without Alpaca, written as this base's own bars.
        const derived = timed('storeMs', () => derive({ key, symbol, interval, session, upper, floor, need, sessionTop, revision, signal, strict }));
        if (derived?.bars) {
          count.derivedBars += derived.bars.length;
          totals.derivedBars += derived.bars.length;
          if (derived.corrections) {
            count.corrections += derived.corrections;
            forget(key);
            restart = true;
            break;
          }
          const served = derived.bars.slice(-need);
          if (served.length) { parts.push(served); need -= served.length; }
          upper = derived.start;
          continue;
        }
        // A missing stretch [low, upper): down to the stored stretch below it, or to the floor.
        // The stored stretch above is checked whenever it starts where the missing one ends, as when the browser asks
        // for the bars before the oldest one it holds.
        const { below, overlapBelow, overlapAbove, doubtful } = timed('storeMs', () => {
          const below = db.below(key, upper, strict);
          const above = db.above(key, upper, strict);
          const doubt = strict ? db.unverified(key, below && below.end > floor ? below.end : floor, upper) : undefined;
          return {
            below: below && below.end > floor ? below : undefined,
            overlapBelow: below && below.end > floor ? db.edge(key, Math.max(below.start, floor), below.end, settings.overlapBars) : [],
            overlapAbove: above?.start === upper ? db.edge(key, upper, above.end, settings.overlapBars, true) : [],
            // Bars already stored inside a stretch asked again: they must come back too, with the same prices.
            doubtful: doubt ? db.edge(key, doubt.start, doubt.end, need) : [],
          };
        });
        const low = below ? below.end : floor;
        const fetchLow = overlapBelow[0]?.time ?? low;
        const fetchHigh = overlapAbove.length ? overlapAbove.at(-1).time + 1 : upper;
        // A renewal adds sessions above a series stored at an older session; anything else fills history.
        const storedSession = upper === sessionTop && below ? db.info(key)?.session : undefined;
        const renewal = !!storedSession && storedSession < session.date;
        let result;
        const ask = () => {
          const queuedAt = performance.now();
          return alpaca(async () => {
            const startedAt = performance.now();
            totals.queueMs += startedAt - queuedAt;
            try {
              return await loadRange({
                symbol, interval, session: session.date, now: at, before: fetchHigh, after: fetchLow <= HISTORY_FLOOR ? undefined : fetchLow - 1,
                wanted: need + overlapAbove.length + overlapBelow.length, since: db.floor(key), headers, fetch, timeoutMs: settings.requestTimeoutMs,
                countRequest: () => { count.upstreamCalls++; count[renewal ? 'renewalPages' : 'populatePages']++; totals[renewal ? 'renewalPages' : 'populatePages']++; },
                beforePage: () => alpaca.page(priority, { ticket, signal }), cancel: signal, keepPartial: strict,
                ...(upper === sessionTop && !below && !overlapAbove.length ? dailyInput(symbol, interval, session.date, need) : {}),
              });
            } finally {
              totals.upstreamMs += performance.now() - startedAt;
            }
          }, priority, { ticket, signal });
        };
        const request = ask();
        // The overlap: stored bars must all come back, with the same prices unless the adjustment changed. Bars older
        // than a limited (newest first) answer are legitimately absent.
        const check = [...overlapBelow, ...doubtful, ...overlapAbove];
        const inspect = answer => {
          const byTime = new Map(answer.bars.map(bar => [bar.time, bar]));
          if (derived?.conflict && !overlapBelow.some(bar => byTime.has(bar.time))) return 'incomplete';
          const from = answer.reachedStart ? fetchLow : answer.bars[0]?.time;
          if (check.length && (!answer.bars.length || check.some(bar => bar.time >= from && !byTime.has(bar.time)))) {
            return 'incomplete';
          }
          return check.some(bar => byTime.has(bar.time) && !sameAdjustment(bar, byTime.get(bar.time))) ? 'changed' : 'same';
        };
        // Released once the bars are written, so a request that waited for it finds them in the store.
        let release;
        const shared = new Promise(resolve => { release = resolve; });
        fetching.set(key, shared);
        try {
          let verdict;
          try {
            result = await request;
            signal?.throwIfAborted();
            totals.pages += result.pages;
            verdict = inspect(result);
            if (verdict === 'changed' && db.revision(key) === revision) {
              // One page is not enough to retire stored history: an independent fetch must give the same prices.
              const again = await ask();
              signal?.throwIfAborted();
              totals.pages += again.pages;
              const agreed = inspect(again) === 'changed' && again.reachedStart === result.reachedStart &&
                again.bars.length === result.bars.length && again.bars.every((bar, i) => sameAdjustment(bar, result.bars[i]));
              if (!agreed) throw new Error('Chart history adjustment keeps changing');
              result = again;
            }
            if (verdict === 'incomplete') throw new Error('Invalid chart history response: stored bars are missing');
          } catch (error) {
            // The warehouse never takes a partial answer: its caller must see the failure to back off or ask again.
            if (signal?.aborted || !parts.length || priority === PRIORITY.warehouse) throw error;
            count.partial++;
            cutShort = true;
            log(`Chart history ${symbol} ${interval}: ${error.message}; serving the stored bars`);
            break;
          }
          if (db.revision(key) !== revision) {
            if (attempt > 3) throw new Error('Chart history adjustment keeps changing');
            restart = true;
            break;
          }
          let fetched = result.bars, kept;
          if (interval === '1D' && fetched.length && verdict !== 'changed') {
            // A stored run of placeholder bars is longer than the overlap: look at all of it.
            const run = overlapBelow.length && overlapBelow.every(isPlaceholder)
              ? db.edge(key, below.start, overlapBelow[0].time, PLACEHOLDER_RUN) : [];
            const above = upper === sessionTop ? undefined : db.head(key, 1)?.bars[0];
            kept = splitIdentity(symbol, run.concat(fetched), !!above && !isPlaceholder(above));
            if (kept) fetched = kept;
          }
          const byTime = new Map(fetched.map(bar => [bar.time, bar]));
          const seen = check.filter(bar => byTime.has(bar.time));
          const corrected = verdict === 'changed' ? 0 : seen.filter(bar => bar.volume !== byTime.get(bar.time).volume).length;
          count.corrections += corrected;
          // The fetched window is complete down to its oldest bar, or to its floor when Alpaca had no older bar in it.
          // At the closed session, a series holding the session's last expected bar is covered as far as Alpaca was asked;
          // without that bar it is stored only up to its newest bar, so it is asked for again. An absence is only taken as
          // "no trades" once a later bar arrives above it.
          const newest = fetched.at(-1)?.time;
          const coverStart = kept ? Math.max(db.floor(key), kept[0]?.time ?? fetchHigh) : result.reachedStart ? fetchLow : fetched[0].time;
          const atTop = upper === sessionTop;
          const coverEnd = !atTop ? fetchHigh : newest >= expectedNewest ? (interval === '1D' ? Math.max(fetchHigh, dayEnd) : fetchHigh) : newest === undefined ? coverStart : newest + 1;
          const state = atTop ? { date: session.date, complete: newest >= expectedNewest } : undefined;
          signal?.throwIfAborted();
          if (verdict === 'changed') {
            if (retired || attempt > 3) throw new Error('Chart history adjustment keeps changing');
            // The intraday bases of a symbol change adjustment together: one must never be derived from another's old prices.
            const siblings = isIntradayBase(interval) ? Object.keys(INTRADAY_BASES).map(base => seriesKey(symbol, base)) : [key];
            if (timed('storeMs', () => db.replace(siblings, key, { bars: fetched, start: coverStart, end: coverEnd, session: state, revision }))) {
              retired = true;
              siblings.forEach(forget);
              if(interval === '1D') batch.invalidate(symbol);
              count.resets++;
              log(`Chart history ${symbol} ${interval}: prices changed in the stored overlap; the old bars are archived and the series is loaded again`);
            }
            reset = true;
            break;
          }
          // Volumes that differ on every fetch must not restart this call forever.
          if (corrected && attempt > 3) throw new Error('Chart history volume keeps changing');
          timed('storeMs', () => db.write(key, fetched, coverStart, coverEnd, state,
            corrected ? { corrections: corrected } : undefined));
          if (corrected) {
            // A previous part may still contain the old volume. Re-read the
            // committed result and publish it under the new revision only.
            forget(key);
            if (interval === '1D') batch.invalidate(symbol);
            restart = true;
            break;
          }
          if (result.deferred && !kept) throw result.deferred; // Out of budget, with the pages so far stored.
          const served = fetched.filter(bar => bar.time >= low && bar.time < upper).slice(-need);
          if (served.length) { parts.push(served); need -= served.length; }
          if (need === 0) break;
          if (kept) { reachedStart = true; break; }
          if (result.reachedStart && below) { upper = low; continue; } // The stored stretch below continues it.
          reachedStart = result.reachedStart;
          break;
        } finally {
          if (fetching.get(key) === shared) fetching.delete(key);
          release();
        }
      }
      if (reset || restart) continue;
      const bars = parts.reverse().flat();
      return { bars, reachedStart, cutShort, coveredUntil: top, complete: bars.length > 0 && bars.at(-1).time >= expectedNewest, revision, ...totals };
    }
  }

  function dailyInput(symbol, interval, date, depth) {
    if (interval !== '1D') return {};
    let recent = batch.recent(symbol, date, depth);
    if (!settings.store) {
      const cached = cache.get(seriesKey(symbol, interval));
      if (cached?.complete && cached.session === date && cached.bars > (recent?.length ?? 0)) {
        recent = JSON.parse(cached.json).bars.slice(-depth);
      }
    }
    return { recent, overlap: settings.overlapBars, invalidate() {
      batch.invalidate(symbol, date);
      const key = seriesKey(symbol, interval);
      if (!settings.store && cache.get(key)?.session === date) forget(key);
    } };
  }

  function load(options) {
    const { symbol, interval, session, before, head, signal } = options;
    const id = loadKey(options.key, session.date);
    const active = interval === '1D' && (head || before > utcMidnight(session.date) / 1000) &&
      ((!settings.store && (pending.get(id) ?? dailyRanges.get(id))) || batch.active(symbol, session.date));
    if (!active) return loadChart(options);
    return active.catch(() => {}).then(() => {
      signal?.throwIfAborted();
      return loadChart(options);
    });
  }

  // Runs a load through the store when there is one: the same result as loadRange or loadSeries, plus its timings.
  function loadChart({ key, symbol, interval, session, at, before, after, wanted, count, head, priority = PRIORITY.chart, ticket, signal }) {
    if (!settings.store) {
      const startedAt = performance.now();
      const countRequest = () => { count.upstreamCalls++; };
      // Only warehouse loads are withdrawn by their signal here; other callers share an uncancelled load.
      const cancel = priority === PRIORITY.warehouse ? signal : undefined;
      const beforePage = () => alpaca.page(priority, { signal: cancel });
      const input = head || before > utcMidnight(session.date) / 1000 ? dailyInput(symbol, interval, session.date, wanted) : {};
      return alpaca(() => head
        ? loadSeries({ symbol, interval, session: session.date, now: at, wanted, headers, fetch, timeoutMs: settings.requestTimeoutMs, countRequest, beforePage, ...input })
        : loadRange({ symbol, interval, session: session.date, now: at, before, after, wanted, headers, fetch, timeoutMs: settings.requestTimeoutMs, countRequest, beforePage, cancel, ...input }),
      priority, { signal: cancel }).then(result => {
        const kept = interval === '1D' && result.bars.length ? splitIdentity(symbol, result.bars, !head) : undefined;
        return { ...result, ...(kept?.length && { bars: kept, reachedStart: true }), upstreamMs: performance.now() - startedAt };
      });
    }
    return storedRange({ key, symbol, interval, session, at, before: head ? LATEST_RANGE_TIME : before, after, wanted, count, priority, ticket, signal }).then(result => {
      if (head && !result.bars.length) throw new Error('Missing chart history');
      return result;
    });
  }

  // Drops a cached series whose stored bars were dropped for a new adjustment.
  function forget(key) {
    const entry = cache.get(key);
    if (!entry) return;
    cache.delete(key);
    cacheBytes -= entry.bytes;
  }

  function store(key, entry) {
    cacheBytes += entry.bytes - (cache.get(key)?.bytes ?? 0);
    cache.delete(key);
    cache.set(key, entry);
    if (cacheBytes <= settings.maxCacheBytes) return;
    // Series of an older session go first, then the least recently used. Series being loaded are kept, and so is
    // the new one even when it alone exceeds the limit.
    const current = entry.session;
    const candidates = [...cache.values()].filter(item => item.key !== key && !loading(item.key))
      .sort((a, b) => (a.session === current) - (b.session === current) || a.lastAccess - b.lastAccess);
    for (const victim of candidates) {
      if (cacheBytes <= settings.maxCacheBytes) break;
      cache.delete(victim.key);
      cacheBytes -= victim.bytes;
      evictions++;
      countersFor(victim.key).evictions++;
    }
  }

  function start(key, symbol, interval, session, at, wanted) {
    const count = countersFor(key);
    count.misses++;
    const turn = ticketFor(symbol);
    const request = load({ key, symbol, interval, session, at, wanted, count, head: true, ticket: turn.ticket }).then(result => {
      const tally = tallies.get(key);
      // A load of an older session that ends after a newer one started is returned to its own callers only.
      const outdated = tally && tally.session > session.date;
      const sameSession = tally?.session === session.date && !tally.complete;
      // Out of attempts and dropped from the cache: loaded again to be served, without opening new attempts.
      const reload = sameSession && tally.attempts >= settings.maxIncompleteAttempts;
      // Failed loads leave no series, so only incomplete loads of the same session use up attempts.
      const attempts = outdated ? 1 : reload ? tally.attempts : sameSession ? tally.attempts + 1 : 1;
      const json = JSON.stringify({ symbol, interval, session: session.date, complete: result.complete, reachedStart: result.reachedStart,
        revision: result.revision, bars: result.bars });
      const loadedAt = now();
      // A larger head cut short (a failure after the stored bars) covers only what it holds.
      const covered = result.reachedStart || result.bars.length >= wanted ? wanted
        : Math.max(Math.min(wanted, initialBars(interval)), result.bars.length);
      const entry = {
        key, symbol, interval, session: session.date, complete: result.complete, json, bytes: Buffer.byteLength(json),
        bars: result.bars.length, wanted: covered, revision: result.revision, pages: result.pages, reachedStart: result.reachedStart, upstreamMs: result.upstreamMs, storeMs: result.storeMs,
        queueMs: result.queueMs,
        loadedAt, lastAccess: loadedAt, retryAt: loadedAt + settings.incompleteRetryMs, attempts,
        // A larger head cut short by a failure: until then its missing bars are not asked again.
        shortUntil: result.cutShort && wanted > initialBars(interval) ? loadedAt + settings.failureRetryMs : undefined,
      };
      count.loads++;
      if (outdated || result.revision !== settings.store?.revision(key)) return entry;
      if (reload) count.reloads++;
      else if (!result.complete) count.incomplete++;
      if (!reload && !result.complete && attempts >= settings.maxIncompleteAttempts) {
        count.exhausted++;
        log(`Chart history ${symbol} ${interval}: session ${session.date} still incomplete after ${attempts} attempts`);
      }
      tallies.set(key, { session: session.date, attempts, complete: result.complete });
      if (interval === '1D' && result.complete) batch.observeChart(symbol, session.date, result.bars);
      if (interval === '1D' && !result.complete) batch.unavailable(symbol, session.date, ttl(entry, session, loadedAt));
      if (failures.get(key)?.session <= session.date) failures.delete(key);
      store(key, entry);
      return entry;
    }, error => {
      count.failures++;
      if (!(failures.get(key)?.session > session.date)) {
        failures.set(key, { session: session.date, until: now() + settings.failureRetryMs, message: error.message });
      }
      log(`Chart history ${symbol} ${interval}: ${error.message}`);
      throw error;
    }).finally(() => { turn.done(); pending.delete(loadKey(key, session.date)); });
    request.wanted = wanted;
    pending.set(loadKey(key, session.date), request);
    return request;
  }

  // Multi-asset panels use the same session clocks, adjusted feed and request
  // budget as charts. A cold scan never fills (or evicts) the open charts' cache.
  const batch = createBatchQuotes({
    now, marketOf, maxBytes: settings.maxQuoteBytes, ttl: settings.quoteWindowMs, overlap: settings.overlapBars,
    incompleteRetryMs: settings.incompleteRetryMs, failureRetryMs: settings.failureRetryMs,
    sessionOf: (market, at) => market.closed(at, settings.availableAfterMinutes),
    infoOf: symbol => settings.store?.info(seriesKey(symbol, '1D')),
    chartPending(symbol, date) {
      const id = loadKey(seriesKey(symbol, '1D'), date);
      return pending.get(id) ?? dailyRanges.get(id);
    },
    stored(symbol, date, depth, info) {
      const key = seriesKey(symbol, '1D');
      const entry = cache.get(key);
      const cached = entry?.session === date && entry.complete && (entry.revision ?? 0) === (info?.resets ?? 0);
      // Check the serialized head's length before decoding it. A deeper
      // projection can read its full input in one pass from SQLite.
      if ((!cached || entry.bars < depth) && info?.session === date && info.complete) {
        const head = settings.store.head(key, depth);
        if (head) return { bars: head.bars, reachedStart: head.span.start <= HISTORY_FLOOR };
      }
      if (cached) return { bars: JSON.parse(entry.json).bars.slice(-depth),
        reachedStart: !settings.store && entry.reachedStart && depth <= HISTORY_INITIAL_BARS['1D'] };
    },
    persist(symbol, date, revision, bars, reachedStart, signal) {
      const db = settings.store;
      if (!db) return;
      const key = seriesKey(symbol, '1D');
      const start = reachedStart ? HISTORY_FLOOR : bars[0].time;
      const end = utcMidnight(addDays(date, 1)) / 1000;
      function commit(confirmed) {
        if (fetching.has(key) || cache.get(key)?.session > date) return;
        const saved = db.write(key, bars, start, end, { date, complete: true }, {
          revision, matches: sameAdjustment, confirmed,
        });
        if (saved === 'conflict') return saved;
        if (saved === 'incomplete') throw Error('Invalid chart history response: stored bars are missing');
        if (saved && failures.get(key)?.session === date) failures.delete(key);
        if (saved && cache.get(key)?.session === date && !cache.get(key).complete) forget(key);
        if (saved?.reset || saved?.corrections) {
          const count = countersFor(key);
          count.resets += Number(saved.reset);
          count.corrections += saved.corrections;
          forget(key);
          batch.invalidate(symbol, date);
        }
        return saved;
      }
      const saved = commit(false);
      if (saved !== 'conflict') return saved;
      // Do not discard a chart because of a single bad page. Independently
      // verify the replacement through the native, newest-first range reader.
      return alpaca(() => loadRange({
        symbol, interval: '1D', session: date, now: now(), before: LATEST_RANGE_TIME, since: db.floor(key),
        wanted: bars.length + Number(reachedStart), headers, fetch, timeoutMs: settings.requestTimeoutMs, cancel: signal,
        countRequest: () => { countersFor('quotes').upstreamCalls++; },
        beforePage: () => alpaca.page(PRIORITY.background, { signal }),
      }), PRIORITY.background, { signal }).then(result => {
        signal.throwIfAborted();
        if (result.bars.length !== bars.length || reachedStart && !result.reachedStart || !matchesTail(result.bars, bars, bars.length)) {
          throw Error('Chart history adjustment keeps changing');
        }
        const confirmed = commit(true);
        if (!confirmed && db.revision(key) === revision) throw Error('Chart history adjustment keeps changing');
        return confirmed;
      });
    },
    load(market, requested, date, depth, at, signal) {
      const symbols = [...requested.keys()].sort();
      const top = market.end(date, at);
      // The newest bar alone needs no historical warm-up. Crypto has a
      // daily bar every day. Equity lookbacks allow for weekends and holidays.
      const floor = !settings.store && depth <= HISTORY_INITIAL_BARS['1D']
        ? top - INTERVALS.get('1D').lookbackDays * DAY
        : market.instant(utcMidnight(HISTORY_START_DATE) / 1000);
      const initial = market === CRYPTO ? utcMidnight(addDays(date, 1 - depth))
        : depth === 1 ? newYorkInstant(date, 0)
        : top - (depth === 2 ? 10 : Math.ceil(depth * 1.65) + 12) * DAY;
      const overlap = settings.overlapBars;
      const tails = [...requested.values()];
      const partial = overlap && tails.every(bars => bars?.length > overlap);
      const start = Math.max(floor, partial
        ? Math.min(initial, market.instant(Math.min(...tails.map(bars => bars[0].time)))) : initial);
      const join = partial && Math.max(...tails.map(bars => bars[overlap - 1].time));
      const end = partial ? market.instant(join) : top;
      const sinceOf = symbol => settings.store?.floor(seriesKey(symbol, '1D')) ?? listingStart(symbol);
      const fetchDaily = (symbols, start, end) => fetchBatch({
        market, symbols, start, end, timeframe: '1Day', cancel: signal, persistent: !!settings.store,
        maxPages: Math.min(MAX_RANGE_PAGES, Math.max(9, Math.ceil((end - start + DAY) / DAY * symbols.length / PAGE_LIMIT) + 2)),
        headers, fetch, timeoutMs: settings.requestTimeoutMs,
        countRequest: () => { countersFor('quotes').upstreamCalls++; },
        beforePage: () => alpaca.page(PRIORITY.background, { signal }),
      }).then(loaded => {
        for (const [symbol, bars] of loaded) {
          const since = sinceOf(symbol);
          if (since) loaded.set(symbol, bars.filter(bar => bar.time >= since));
        }
        return loaded;
      });
      return alpaca(async () => {
        const bySymbol = new Map(), renewals = new Map();
        const changed = [], exhausted = new Set(), failures = new Map();
        const fallback = settings.store && overlap && !partial
          ? await renewDaily({ db: settings.store, market, symbols, date, depth, overlap, top, fetchDaily, bySymbol, renewals })
          : top;
        const cold = symbols.filter(symbol => !bySymbol.has(symbol));
        if (cold.length) {
          const loaded = await fetchDaily(cold, Math.min(start, fallback), end);
          for (const [symbol, bars] of loaded) bySymbol.set(symbol, bars);
        }
        if (partial) for (const [symbol, tail] of requested) {
          const bars = bySymbol.get(symbol);
          const count = tail.filter(bar => bar.time <= join).length;
          if (matchesTail(bars, tail, count)) bySymbol.set(symbol, bars.concat(tail.slice(count)));
          else changed.push(symbol);
        }
        if (changed.length) for (const [symbol, bars] of await fetchDaily(changed, start, top)) bySymbol.set(symbol, bars);
        // A sparse ticker may have years of gaps. Keep the end anchored at
        // the chart session: an older end can expose an unrelated history
        // for the same ticker. Never splice a disjoint prefix onto the head.
        const closingTime = utcMidnight(date) / 1000;
        const short = cold.filter(symbol => {
          const bars = bySymbol.get(symbol);
          return bars.length < depth && bars.at(-1)?.time === closingTime;
        });
        if (short.length && start > floor) {
          try {
            const extended = await fetchDaily(short, floor, top);
            for (const symbol of short) {
              const bars = extended.get(symbol);
              const recent = bySymbol.get(symbol);
              if (!matchesTail(bars, recent, recent.length)) {
                failures.set(symbol, Error('Invalid chart history response'));
                continue;
              }
              bySymbol.set(symbol, bars);
              exhausted.add(symbol);
            }
          } catch (error) {
            for (const symbol of short) failures.set(symbol, error);
          }
        } else for (const symbol of short) exhausted.add(symbol);
        for (const [symbol, bars] of bySymbol) {
          const kept = renewals.has(symbol) || failures.has(symbol) || !bars.length ? undefined : splitIdentity(symbol, bars, false);
          if (!kept) continue;
          bySymbol.set(symbol, kept);
          exhausted.add(symbol);
        }
        return { bySymbol, changed, exhausted, renewals, failures };
      }, PRIORITY.background, { signal });
    },
  });

  // The stored newest bars of a series, served as `stale` when Alpaca fails and the cache no longer holds the series.
  function storedHead(key, symbol, interval, wanted) {
    // One more bar than asked tells whether the answer leaves older stored bars out.
    const head = settings.store?.head(key, wanted + 1);
    if (!head?.bars.length) return undefined;
    const info = settings.store.info(key);
    const bars = head.bars.slice(-wanted);
    const reachedStart = head.bars.length <= wanted && head.span.start <= HISTORY_FLOOR;
    const json = JSON.stringify({ symbol, interval, session: info?.session, complete: !!info?.complete, reachedStart,
      revision: info?.resets ?? 0, bars });
    return { key, symbol, interval, session: info?.session, complete: !!info?.complete, json, bytes: Buffer.byteLength(json), bars: bars.length,
      pages: 0, reachedStart, upstreamMs: 0, loadedAt: now(), lastAccess: now(), retryAt: now(), attempts: 0 };
  }

  // The one cached head of a series may hold more than a request asks for: it gets the newest bars only.
  function headOf(entry, wanted) {
    if (entry.bars <= wanted) return entry;
    const data = JSON.parse(entry.json);
    const json = JSON.stringify({ ...data, reachedStart: false, bars: data.bars.slice(-wanted) });
    return { ...entry, json, bytes: Buffer.byteLength(json), bars: wanted, reachedStart: false };
  }

  /** `headBars`: a head larger than the default, for an intraday view that shows more. */
  async function get(symbol, interval, headBars) {
    if (!isHistorySymbol(symbol)) throw new Error('Unsupported symbol');
    if (!isHistorySeries(symbol, interval)) throw new Error('Unsupported interval');
    if (headBars !== undefined && headBarsQuery(new URLSearchParams({ symbol, interval, headBars })) !== headBars) {
      throw new Error('Unsupported head size');
    }
    const key = seriesKey(symbol, interval);
    const count = countersFor(key);
    count.requests++;
    const wanted = headBars ?? initialBars(interval);
    let at, session, request;
    for (;;) {
      at = now();
      session = marketOf(symbol).closed(at, settings.availableAfterMinutes);
      const cached = cache.get(key);
      // An incomplete head is not loaded again before its retry just because more bars are asked. Without a store a larger
      // head would ask Alpaca again for the bars already held: the smaller one is served and the browser asks for the rest.
      if (cached?.session === session.date && cached.revision === settings.store?.revision(key) && (settled(cached) || at < cached.retryAt) &&
        (!settings.store || cached.wanted >= wanted || cached.reachedStart || !cached.complete || at < cached.shortUntil)) {
        count.hits++;
        cached.lastAccess = at;
        return { state: 'hit', entry: headOf(cached, wanted), ttl: ttl(cached, session, at) };
      }
      request = pending.get(loadKey(key, session.date));
      if (!request || !settings.store || request.wanted >= wanted) break;
      // A smaller load is in flight: wait for it, so that the next one finds its bars in the store.
      await request.catch(() => {});
    }
    const failure = failures.get(key);
    const backingOff = failure?.session === session.date && at < failure.until;
    let state = 'joined';
    if (request) count.joined++;
    else if (!backingOff) { request = start(key, symbol, interval, session, at, wanted); state = 'miss'; }
    try {
      if (!request) throw new Error(failure.message);
      const entry = await request;
      entry.lastAccess = now();
      return { state, entry: headOf(entry, wanted), ttl: ttl(entry, session, now()) };
    } catch (error) {
      const cached = cache.get(key);
      // Only the larger head failed: the complete one of this session stays valid, and the browser asks for the rest.
      if (cached?.session === session.date && cached.complete && cached.revision === settings.store?.revision(key)) {
        cached.lastAccess = now();
        return { state: 'hit', entry: headOf(cached, wanted), ttl: ttl(cached, session, now()) };
      }
      // Keep serving the previous closed history while Alpaca is unavailable, if it is still cached.
      // Never bars of an adjustment the store has replaced.
      const previous = cached && cached.revision === settings.store?.revision(key) ? cached : storedHead(key, symbol, interval, wanted);
      const retry = failures.get(key);
      if (previous && retry) {
        count.stale++;
        previous.lastAccess = now();
        return { state: 'stale', entry: headOf(previous, wanted), ttl: Math.max(0, retry.until - now()) };
      }
      if (!request) count.refused++;
      throw error;
    }
  }

  /**
   * Bars of a range: up to `bars` bars before the chart time `before` and, with `after`, newer than it. Resolves to
   * { state: range | joined, entry, ttl }; the entry's JSON tells the covered span so the browser can join ranges.
   */
  /**
   * Up to `wanted` stored bars before `before` (and after `after`), from the stretch of SQLite that holds `before`
   * and never from Alpaca: what a chart may show beyond its need when it is already stored.
   */
  function storedOnly(key, before, after, wanted) {
    const db = settings.store;
    if (!db) return { bars: [], revision: undefined };
    const read = db.read(key, before, after, wanted);
    return { bars: read.bars, revision: db.revision(key), reachedStart: !!read.span && read.bars.length < wanted && read.span.start <= HISTORY_FLOOR };
  }

  /**
   * `signal`: the caller gave up. A load every caller gave up is withdrawn; what it already wrote stays stored.
   * `warehouse` (internal callers only): lowest priority within its own page budget; rejects with WarehouseDeferred
   * instead of waiting.
   */
  async function range(symbol, interval, { before, after, bars: wanted, background = false, stored = false, warehouse = false, signal }) {
    // load() may finish a derived range synchronously, before the shared listener is installed.
    signal?.throwIfAborted();
    if (!isHistorySymbol(symbol)) throw new Error('Unsupported symbol');
    if (!isHistorySeries(symbol, interval)) throw new Error('Unsupported interval');
    const key = seriesKey(symbol, interval);
    const count = countersFor(key);
    count.ranges++;
    const at = now();
    const session = marketOf(symbol).closed(at, settings.availableAfterMinutes);
    if (stored) {
      count.storedOnly++;
      const startedAt = performance.now();
      const result = storedOnly(key, before, after, wanted);
      const json = JSON.stringify({ symbol, interval, session: session.date, before, after, coveredUntil: before,
        reachedStart: result.reachedStart, revision: result.revision, bars: result.bars, stored: true });
      return { state: 'stored', ttl: Math.max(0, session.nextChange - now()), entry: { session: session.date, complete: true, attempts: 0, json,
        bars: result.bars.length, pages: 0, upstreamMs: 0, storeMs: performance.now() - startedAt, queueMs: 0 } };
    }
    // Warehouse loads are shared only among themselves: a user never inherits their deferral or cancellation.
    const id = `${warehouse ? 'warehouse|' : ''}${key}|${before}|${after ?? ''}|${wanted}@${session.date}`;
    let shared = ranges.get(id);
    let state = 'joined';
    if (shared) count.rangeJoined++;
    else {
      state = 'range';
      const cancel = new AbortController();
      // The warehouse takes no ticket, so it never moves a symbol's chart ahead of others.
      const turn = warehouse ? undefined : ticketFor(symbol);
      shared = { consumers: 0, cancel };
      const priority = warehouse ? PRIORITY.warehouse : background ? PRIORITY.background : PRIORITY.chart;
      shared.request = load({ key, symbol, interval, session, at, before, after, wanted, count, priority,
        ticket: turn?.ticket, signal: cancel.signal }).then(result => {
        count.rangeBars += result.bars.length;
        if (interval === '1D') batch.observeChart(symbol, session.date, result.bars, !settings.store);
        const json = JSON.stringify({ symbol, interval, session: session.date, before, after, coveredUntil: result.coveredUntil,
          reachedStart: result.reachedStart, revision: result.revision, bars: result.bars });
        return { session: session.date, complete: true, attempts: 0, json, bars: result.bars.length, pages: result.pages,
          upstreamMs: result.upstreamMs, storeMs: result.storeMs, queueMs: result.queueMs };
      }, error => {
        if (cancel.signal.aborted || error instanceof WarehouseDeferred) throw error;
        count.failures++;
        log(`Chart history ${symbol} ${interval} range: ${error.message}`);
        throw error;
      }).finally(() => { turn?.done(); if (ranges.get(id) === shared) ranges.delete(id); });
      ranges.set(id, shared);
      // Charts and quote scans wait on these and share their failure, so the warehouse is left out.
      if (!warehouse && interval === '1D' && before > utcMidnight(session.date) / 1000) {
        const dailyKey = loadKey(key, session.date);
        const release = () => { if (dailyRanges.get(dailyKey) === shared.request) dailyRanges.delete(dailyKey); };
        dailyRanges.set(dailyKey, shared.request);
        shared.request.then(release, release);
      }
    }
    shared.consumers++;
    const leave = () => {
      if (--shared.consumers > 0 || shared.cancel.signal.aborted) return;
      count.cancelled++;
      if (ranges.get(id) === shared) ranges.delete(id); // A new request starts its own load.
      shared.cancel.abort(new Error('Range no longer wanted'));
    };
    if (signal?.aborted) leave();
    else signal?.addEventListener('abort', leave, { once: true });
    const entry = await shared.request;
    return { state, entry, ttl: Math.max(0, session.nextChange - now()) };
  }

  /**
   * Scheduled maintenance only: brings the stored daily bars of up to 100 symbols of one market to the latest closed
   * session with one batch of deltas, at warehouse priority. It only extends a stored series whose newest bars the batch
   * reproduces, and never retries. Resolves to { session, pages, retryAfterMs?, symbols: { [symbol]: { status, reason?,
   * fallback? } } } with status successful, current or pending; `fallback` asks the caller for an individual
   * range() of that symbol. After HTTP 429 the symbols asked are pending as 'rate-limited', with `retryAfterMs`.
   * `session`, when given, is the one the caller planned for. Rejects when `signal` aborts.
   */
  async function warehouseDaily(requested, { session: target, signal } = {}) {
    const symbols = [...new Set(requested)];
    if (!symbols.length || symbols.length > MAX_WAREHOUSE_BATCH_SYMBOLS) throw new Error('Unsupported batch size');
    if (!symbols.every(symbol => isHistorySeries(symbol, '1D'))) throw new Error('Unsupported symbol');
    const market = marketOf(symbols[0]);
    if (symbols.some(symbol => marketOf(symbol) !== market)) throw new Error('A batch holds one market only');
    signal?.throwIfAborted();
    const at = now();
    const { date } = market.closed(at, settings.availableAfterMinutes);
    if (target !== undefined && target !== date) throw new Error('The target session is not the latest closed one');

    const db = settings.store;
    const outcomes = new Map();
    const settle = (symbol, status, reason, fallback) =>
      outcomes.set(symbol, { status, ...(reason && { reason }), ...(fallback && { fallback }) });
    const current = key => { const info = db?.info(key); return !!info?.complete && info.session >= date; };
    // A chart or quote load in flight owns the series: its answer must not race this write.
    const busy = symbol => {
      const key = seriesKey(symbol, '1D');
      const quoting = batch.active(symbol, date);
      quoting?.catch(() => {});
      return !!quoting || fetching.has(key) || loading(key) || dailyRanges.has(loadKey(key, date));
    };
    const revisions = new Map();
    for (const symbol of symbols) {
      const key = seriesKey(symbol, '1D');
      if (!db) settle(symbol, 'pending', 'unanchored', true);
      else if (current(key)) settle(symbol, 'current');
      else if (busy(symbol)) settle(symbol, 'pending', 'busy');
      else revisions.set(symbol, db.revision(key));
    }

    let pages = 0, retryAfterMs;
    const asked = new Set(), bySymbol = new Map(), renewals = new Map();
    const fetchDaily = (group, start, end) => {
      for (const symbol of group) asked.add(symbol);
      return alpaca(() => fetchBatch({
        market, symbols: group, start, end, timeframe: '1Day', headers, fetch, timeoutMs: settings.requestTimeoutMs, cancel: signal, persistent: true,
        countRequest: () => { pages++; const count = countersFor('warehouse'); count.upstreamCalls++; count.renewalPages++; },
        beforePage: () => alpaca.page(PRIORITY.warehouse, { signal }),
      }), PRIORITY.warehouse, { signal });
    };
    let failure, rateLimited = false;
    try {
      // No depth: only the deltas are wanted, so no older stored bars are read.
      if (revisions.size) await renewDaily({ db, market, symbols: [...revisions.keys()], date, depth: 0,
        overlap: WAREHOUSE_OVERLAP_BARS, top: market.end(date, at), fetchDaily, bySymbol, renewals });
    } catch (error) {
      signal?.throwIfAborted();
      failure = error;
      if (error instanceof WarehouseDeferred) retryAfterMs = error.retryAfterMs;
      else log(`Chart history warehouse daily batch: ${error.message}`);
      rateLimited = error.message === 'Alpaca HTTP 429';
      if (rateLimited) retryAfterMs = error.retryAfterMs ?? WAREHOUSE_RATE_LIMIT_RETRY_MS;
    }
    signal?.throwIfAborted();

    const sameSession = market.closed(now(), settings.availableAfterMinutes).date === date;
    // Nothing is awaited from here on, so the checks and the writes cannot be interleaved with other loads.
    for (const [symbol, revision] of revisions) {
      const key = seriesKey(symbol, '1D');
      const delta = renewals.get(symbol);
      if (!sameSession) settle(symbol, 'pending', 'session-changed');
      else if (current(key)) settle(symbol, 'current');
      else if (!asked.has(symbol)) settle(symbol, 'pending', 'unanchored', true);
      else if (failure instanceof WarehouseDeferred) settle(symbol, 'pending', 'deferred');
      else if (rateLimited) settle(symbol, 'pending', 'rate-limited');
      else if (/^Alpaca HTTP 40[13]$/.test(failure?.message)) settle(symbol, 'pending', 'unauthorized');
      // A batch Alpaca could not answer is tried again later; an unusable answer goes to individual loads.
      else if (failure) settle(symbol, 'pending', 'failed', /^(Invalid chart history|History exceeded)/.test(failure.message));
      else if (busy(symbol)) settle(symbol, 'pending', 'busy');
      else if (db.revision(key) !== revision) settle(symbol, 'pending', 'revised');
      else if (!delta) settle(symbol, 'pending', bySymbol.has(symbol) ? 'incomplete' : 'conflict', true);
      else {
        const saved = db.write(key, delta, delta[0].time, utcMidnight(addDays(date, 1)) / 1000, { date, complete: true },
          { revision, matches: sameAdjustment, confirmed: false });
        if (!saved || typeof saved === 'string') {
          settle(symbol, 'pending', saved || 'unanchored', true);
          continue;
        }
        countersFor(key).corrections += saved.corrections;
        forget(key);
        batch.invalidate(symbol);
        failures.delete(key);
        settle(symbol, 'successful');
      }
    }
    return { session: date, pages, ...(retryAfterMs !== undefined && { retryAfterMs }),
      symbols: Object.fromEntries(symbols.map(symbol => [symbol, outcomes.get(symbol)])) };
  }

  // The session in progress, by symbol: its minutes so far (chart time), kept in memory only and never stored as
  // covered history. One routine refreshes every symbol a chart asked for in the last `liveIdleMs`, in one request per
  // `LIVE_SYMBOLS_PER_REQUEST` symbols, asking again for the last `liveOverlapMinutes`; bars replace bars of the same minute.
  const live = new Map();
  const liveCounts = { requests: 0, loads: 0, refreshes: 0, pages: 0, failures: 0, dropped: 0, corrections: 0 };
  let liveTimer;
  /**
   * The session whose minutes are not final yet: today, until it closes for the stored history (closedSession). For a
   * crypto pair, the UTC day after the closed one: today, or yesterday in the first minutes after midnight.
   */
  function liveSession(at, market = STOCKS) {
    if (market === CRYPTO) return addDays(closedCryptoDay(at).date, 1);
    const today = newYork(at).date;
    const close = usRegularClose(today);
    if (!close || at >= availableAt(today, settings.availableAfterMinutes)) return undefined;
    return today;
  }
  async function fetchLive(symbols, start, end, market) {
    const results = new Map();
    for (let index = 0; index < symbols.length; index += LIVE_SYMBOLS_PER_REQUEST) {
      const group = symbols.slice(index, index + LIVE_SYMBOLS_PER_REQUEST);
      // No place among the history loads: those may be waiting for the minute's budget, and the session goes first.
      const bars = await fetchBatch({ symbols: group, start, end, market, headers, fetch, timeoutMs: settings.requestTimeoutMs,
        countRequest: () => { liveCounts.pages++; countersFor('live').upstreamCalls++; },
        beforePage: () => alpaca.page(PRIORITY.live) });
      for (const [symbol, list] of bars) results.set(symbol, list);
    }
    return results;
  }
  function merge(entry, bars) {
    for (const bar of bars) {
      const held = entry.minutes.get(bar.time);
      if (held && (held.volume !== bar.volume || held.close !== bar.close)) liveCounts.corrections++;
      entry.minutes.set(bar.time, bar);
    }
  }
  /**
   * Refreshes every symbol still asked for and drops the rest, one market after the other: the stocks while their session
   * runs, the crypto pairs every day. Runs once a minute while any symbol is held.
   */
  async function refreshLive() {
    const at = now();
    for (const [symbol, entry] of live) {
      if (entry.session !== liveSession(at, marketOf(symbol)) || at - entry.requestedAt > settings.liveIdleMs) { live.delete(symbol); liveCounts.dropped++; }
    }
    if (!live.size && liveTimer) { clearInterval(liveTimer); liveTimer = undefined; }
    for (const market of [STOCKS, CRYPTO]) {
      const session = liveSession(at, market);
      const symbols = [...live].filter(([symbol, entry]) => entry.loaded && marketOf(symbol) === market).map(([symbol]) => symbol);
      if (!session || !symbols.length) continue;
      const end = market.liveEnd(at, session);
      const start = Math.max(market.liveStart(session), Math.min(...symbols.map(symbol => live.get(symbol).through)) - settings.liveOverlapMinutes * MINUTE);
      if (end <= start) continue;
      liveCounts.refreshes++;
      try {
        const results = await fetchLive(symbols, start, end, market);
        for (const symbol of symbols) {
          const entry = live.get(symbol);
          if (!entry || entry.session !== session || entry.through > end) continue;
          const incoming = results.get(symbol) ?? [];
          merge(entry, incoming);
          if (incoming.length) entry.fresh = true;
          entry.through = end;
          entry.refreshFailed = false;
        }
      } catch (error) {
        for (const symbol of symbols) {
          const entry = live.get(symbol);
          if (entry?.session === session && entry.through <= end) entry.refreshFailed = true;
        }
        liveCounts.failures++;
        log(`Chart history live refresh: ${error.message}`);
      }
    }
  }
  /**
   * The session in progress for some symbols: { session, symbols: { [symbol]: { session, bars, provisional, through } } },
   * with the bars newer than `after` (chart time). Each symbol carries its own session (a crypto pair's UTC day); the
   * top `session` is the stocks' one, null outside it. A symbol asked for the first time loads its session so far,
   * together with the others of its market in the same call; it is then refreshed every minute until no chart asks for it.
   */
  async function liveGet(symbols, after) {
    for (const symbol of symbols) if (!isHistorySymbol(symbol)) throw new Error('Unsupported symbol');
    liveCounts.requests++;
    const at = now();
    const sessions = new Map(symbols.map(symbol => [symbol, liveSession(at, marketOf(symbol))]));
    const missing = new Map(); // By market.
    for (const symbol of symbols) {
      const session = sessions.get(symbol);
      if (!session) continue;
      const market = marketOf(symbol);
      let entry = live.get(symbol);
      if (entry?.session !== session) {
        entry = { session, minutes: new Map(), through: market.liveStart(session), requestedAt: at, loaded: false, loading: undefined };
        live.set(symbol, entry);
      }
      entry.requestedAt = at;
      if (!entry.loaded && !entry.loading) missing.set(market, [...missing.get(market) ?? [], symbol]);
    }
    // Past the memory limit, the symbols asked for least recently go.
    for (const [symbol, entry] of [...live].sort((a, b) => a[1].requestedAt - b[1].requestedAt)) {
      if (live.size <= settings.maxLiveSymbols) break;
      if (!symbols.includes(symbol) && !entry.loading) { live.delete(symbol); liveCounts.dropped++; }
    }
    for (const [market, list] of missing) {
      const session = sessions.get(list[0]);
      const start = market.liveStart(session);
      const end = market.liveEnd(at, session);
      if (end <= start) { for (const symbol of list) live.get(symbol).loaded = true; continue; }
      const loading = fetchLive(list, start, end, market).then(results => {
        liveCounts.loads++;
        for (const symbol of list) {
          const entry = live.get(symbol);
          if (!entry || entry.session !== session) continue;
          const incoming = results.get(symbol) ?? [];
          merge(entry, incoming);
          if (incoming.length) entry.fresh = true;
          entry.through = end;
          entry.loaded = true;
        }
      }, error => { liveCounts.failures++; log(`Chart history live load: ${error.message}`); }).finally(() => {
        for (const symbol of list) { const entry = live.get(symbol); if (entry?.loading === loading) entry.loading = undefined; }
      });
      for (const symbol of list) live.get(symbol).loading = loading;
    }
    await Promise.all(symbols.map(symbol => live.get(symbol)?.loading));
    if (live.size && !liveTimer && settings.liveIntervalMs > 0) {
      liveTimer = setInterval(() => { void refreshLive(); }, settings.liveIntervalMs);
      liveTimer.unref?.();
    }
    const out = {};
    const failedSymbols = []; // An unavailable or stale session, distinct from a closed market.
    for (const symbol of symbols) {
      const entry = live.get(symbol);
      // Its first load failed, or its market is closed: the chart keeps the stored history and asks again.
      if (!entry?.loaded || entry.session !== sessions.get(symbol)) {
        if (sessions.get(symbol)) failedSymbols.push(symbol);
        continue;
      }
      const market = marketOf(symbol);
      if (entry.refreshFailed) failedSymbols.push(symbol);
      const all = [...entry.minutes.values()].sort((a, b) => a.time - b.time);
      out[symbol] = { session: entry.session, bars: after === undefined ? all : all.filter(bar => bar.time > after),
        provisional: provisionalDaily(all, utcMidnight(entry.session) / 1000, market.daily) ?? null,
        through: market.chartTime(Math.floor(entry.through / 1000)) };
    }
    return { session: liveSession(at) ?? null, symbols: out, ...(failedSymbols.length && { failedSymbols }) };
  }
  /**
   * Milliseconds until the stocks may have a session in progress again (midnight in New York of the next trading day).
   * Undefined while they have one, and when the calendar does not cover the days needed to tell.
   */
  function nextLiveSessionIn() {
    const at = now();
    const today = newYork(at).date;
    for (let ahead = 0; ahead <= 14; ahead++) {
      const day = addDays(today, ahead);
      const close = usRegularClose(day);
      if (close === undefined) return undefined;
      if (ahead === 0 && liveSession(at)) return undefined;
      if (close !== null && newYorkInstant(day, 0) > at) return newYorkInstant(day, 0) - at;
    }
    return undefined;
  }
  const liveStats = () => ({ ...liveCounts, symbols: live.size, minutes: [...live.values()].reduce((sum, entry) => sum + entry.minutes.size, 0),
    session: liveSession(now()) ?? null, cryptoSession: liveSession(now(), CRYPTO) });

  function stats() {
    const at = now();
    const session = closedSession(at, settings.availableAfterMinutes);
    const total = field => [...counters.values()].reduce((sum, count) => sum + count[field], 0);
    return {
      now: new Date(at).toISOString(),
      closedSession: session.date,
      nextSessionExpected: new Date(session.nextChange).toISOString(),
      availableAfterMinutes: settings.availableAfterMinutes,
      cache: { series: cache.size, bytes: cacheBytes, maxBytes: settings.maxCacheBytes, evictions,
        bars: [...cache.values()].reduce((sum, entry) => sum + entry.bars, 0) },
      store: settings.store?.stats(),
      quoteWindows: batch.stats(),
      pendingLoads: pending.size,
      pendingRanges: ranges.size,
      queuedLoads: alpaca.waiting(),
      alpaca: alpaca.stats(),
      live: liveStats(),
      upstreamCalls: total('upstreamCalls'),
      totals: Object.fromEntries(Object.keys(newCounters()).map(field => [field, total(field)])),
      series: Object.fromEntries([...counters].map(([key, count]) => {
        const entry = cache.get(key);
        const failure = failures.get(key);
        const tally = tallies.get(key);
        return [key, {
          ...count,
          session: tally && { date: tally.session, attempts: tally.attempts, complete: tally.complete },
          cached: entry && { session: entry.session, complete: entry.complete, attempts: entry.attempts, bars: entry.bars,
            bytes: entry.bytes, pages: entry.pages, reachedStart: entry.reachedStart, upstreamMs: Math.round(entry.upstreamMs),
            loadedAt: new Date(entry.loadedAt).toISOString(), lastAccess: new Date(entry.lastAccess).toISOString() },
          lastFailure: failure && { message: failure.message, retryAt: new Date(failure.until).toISOString() },
        }];
      })),
    };
  }

  /**
   * Bars stored in SQLite by asset and interval, with the first and last bar in New York time (the date on 1D), of one
   * symbol, on one interval or on all. It counts every stored row of those series, so only the bar diagnostics call it. Undefined without a store.
   */
  function storedBars(symbol, interval) {
    if (!settings.store) return undefined;
    const keys = (interval ? [interval] : HISTORY_INTERVALS).map(item => seriesKey(symbol, item));
    return settings.store.storedBars(keys).map(row => {
      const [, , , ticker, period] = row.series.split('|');
      const time = value => new Date(value * 1000).toISOString().slice(0, period === '1D' ? 10 : 16);
      return { symbol: ticker, interval: period, bars: row.bars, first: time(row.first), last: time(row.last) };
    });
  }

  function upstreamCalls(symbol, interval) {
    const total = [...counters.values()].reduce((sum, count) => sum + count.upstreamCalls, 0);
    return { total, series: counters.get(seriesKey(symbol, interval))?.upstreamCalls ?? 0 };
  }

  // Limiter counters alone, cheap enough to read between warehouse blocks (stats() walks the store and every series).
  const warehouseTraffic = () => alpaca.stats();

  const close = () => { if (liveTimer) clearInterval(liveTimer); liveTimer = undefined; };
  async function monitorSlot(task) {
    // Do not wait behind real traffic or consume the live reserve.
    const s = alpaca.stats();
    if (s.running || s.waiting || s.waitingPages) return;
    const signal = AbortSignal.timeout(1000);
    return alpaca(async () => {
      try { await alpaca.page(PRIORITY.background,{signal}); }
      catch { return; }
      return task();
    },PRIORITY.background,{signal});
  }
  // Only the first live response after each real batch may renew the source clock.
  function liveProof(symbols) {
    const confirmed = new Set();
    for (const symbol of symbols) {
      const entry = live.get(symbol);
      if (!entry?.fresh) continue;
      entry.fresh = false;
      confirmed.add(marketOf(symbol) === CRYPTO ? 'crypto' : 'stocks');
    }
    return [...confirmed].join(',');
  }
  return { monitorSlot, liveProof, get, range, warehouseDaily, warehouseTraffic, quotes: batch.quotes, live: liveGet, nextLiveSessionIn, refreshLive, stats, storedBars, upstreamCalls, close };
}
