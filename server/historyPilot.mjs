// Closed-session chart history for the Eagle pilot, loaded on demand one series (symbol and interval) at a time
// from Alpaca SIP bars. A series is reused until a newer NYSE session has closed and Alpaca has had time to publish
// it; the least recently used series are dropped when the cache reaches its byte limit.
import { exchangeChartTime } from './chartTime.mjs';
import { HISTORY_FLOOR } from './historyStore.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';
import { HISTORY_INITIAL_BARS, HISTORY_INTERVALS, isHistorySeries, isHistorySymbol } from '../src/chart/historyUniverse.ts';

// `lookbackDays` only bounds the query window: the newest `bars` bars inside it are requested, newest first.
export const INTERVALS = new Map([
  ['1D', { timeframe: '1Day', bars: HISTORY_INITIAL_BARS['1D'], lookbackDays: 1200 }],
  ['1h', { timeframe: '1Hour', bars: HISTORY_INITIAL_BARS['1h'], lookbackDays: 120 }],
]);
if (HISTORY_INTERVALS.some(interval => !INTERVALS.has(interval))) throw new Error('Unconfigured history interval');
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const PAGE_LIMIT = 10_000; // Alpaca's maximum bars per page.
const MAX_PAGES = 4;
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
  maxConcurrentLoads: 4, // Hypothesis: Alpaca loads in flight at once; further loads wait their turn.
  initialBars: {}, // Per interval, overrides HISTORY_INITIAL_BARS (local tests of partial first answers).
  store: undefined, // A historyStore.mjs store: bars persist there and Alpaca is asked only for what it lacks.
  overlapBars: 5, // Stored bars fetched again next to each missing stretch, to detect a new split adjustment.
};

/** Cache key of a series. Feed and adjustment are part of it so a future change cannot mix data. */
export const seriesKey = (symbol, interval) => `v1|sip|split|${symbol}|${interval}`;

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
 * Start of the newest bar a complete series must hold: the session's daily bar, or for 1h the last
 * post-market hour (19:00 ET, or 16:00 ET after an early close).
 */
export function expectedNewestBar(interval, session) {
  if (interval === '1D') return newYorkInstant(session, 0);
  return newYorkInstant(session, calendar(session) + POST_MARKET_MINUTES - 60);
}

/** Instant of a chart time (a New York wall-clock time written as UTC seconds). */
export function chartInstant(time) {
  const ms = time * 1000;
  const midnight = Math.floor(ms / DAY) * DAY;
  return newYorkInstant(new Date(midnight).toISOString().slice(0, 10), Math.floor((ms - midnight) / MINUTE)) + ms % MINUTE;
}

/** Last instant a query for the closed `session` may reach. */
const sessionEnd = (session, now) => Math.min(newYorkInstant(addDays(session, 1), 0) - 1000, now - SIP_DELAY_MS);

/**
 * Up to `wanted` bars in [start, end], newest first from Alpaca, returned oldest first. `reachedStart` tells that
 * Alpaca holds no older bars in the window. Past `maxPages`, `strict` fails the load; otherwise the bars so far return.
 */
async function fetchBars({ symbol, timeframe, start, end, wanted, maxPages, strict, headers, fetch, timeoutMs, countRequest }) {
  const url = new URL('https://data.alpaca.markets/v2/stocks/bars');
  url.search = new URLSearchParams({
    symbols: symbol, timeframe, feed: 'sip', adjustment: 'split', sort: 'desc', limit: String(Math.min(wanted, PAGE_LIMIT)),
    start: new Date(start).toISOString(), end: new Date(end).toISOString(),
  });
  const signal = AbortSignal.timeout(timeoutMs);
  const newestFirst = [];
  let pages = 0;
  let reachedStart = false;
  for (let page = 1; ; page++) {
    countRequest();
    pages++;
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    if (!response.ok) throw new Error(`Alpaca HTTP ${response.status}`);
    const data = await response.json();
    const source = data.bars?.[symbol] ?? [];
    if (!Array.isArray(source) || source.length > wanted - newestFirst.length) throw new Error('Invalid chart history response');
    newestFirst.push(...source);
    // Without a next page, Alpaca holds no older bars in the window.
    if (!data.next_page_token) { reachedStart = newestFirst.length < wanted; break; }
    if (newestFirst.length >= wanted) break;
    if (data.next_page_token === url.searchParams.get('page_token')) throw new Error('History exceeded the page limit');
    if (page === maxPages) {
      if (strict) throw new Error('History exceeded the page limit');
      break;
    }
    url.searchParams.set('page_token', data.next_page_token);
    url.searchParams.set('limit', String(Math.min(wanted - newestFirst.length, PAGE_LIMIT)));
  }
  const oldestFirst = newestFirst.reverse();
  let previous = -Infinity;
  const bars = oldestFirst.map(({ t, o: open, h: high, l: low, c: close, v: volume }) => {
    const time = exchangeChartTime(Date.parse(t) / 1000);
    if (!(time > previous) || ![open, high, low, close, volume].every(Number.isFinite) ||
      low <= 0 || volume < 0 || low > Math.min(open, close) || high < Math.max(open, close)) {
      throw new Error('Invalid chart history');
    }
    previous = time;
    return { time, open, high, low, close, volume };
  });
  return { bars, pages, reachedStart, newest: oldestFirst.length ? Date.parse(oldestFirst.at(-1).t) : undefined };
}

async function loadSeries({ symbol, interval, session, now, wanted, ...rest }) {
  const { timeframe, lookbackDays } = INTERVALS.get(interval);
  const expectedNewest = expectedNewestBar(interval, session);
  const end = sessionEnd(session, now);
  const { bars, pages, reachedStart, newest } = await fetchBars({
    symbol, timeframe, start: end - lookbackDays * DAY, end, wanted, maxPages: MAX_PAGES, strict: true, ...rest,
  });
  if (!bars.length) throw new Error('Missing chart history');
  if (newYork(newest).date > session) throw new Error('Chart history includes an unfinished session');
  // The right date is not enough: an hourly series also needs the session's final post-market hour.
  return { bars, complete: newest >= expectedNewest, pages, reachedStart };
}

/**
 * Up to `wanted` bars before the chart time `before` (and after `after`, when given), within closed sessions.
 * `coveredUntil` is the exclusive chart time up to which no bar is missing: `before`, or the end of the closed session.
 */
/** Exclusive chart time up to which a range before `before` can be complete: `before`, or the end of the closed session. */
export function rangeTop(session, now, before) {
  const limit = sessionEnd(session, now);
  return chartInstant(before) - 1000 <= limit ? before : exchangeChartTime(Math.floor(limit / 1000)) + 1;
}

async function loadRange({ symbol, interval, session, now, before, after, wanted, ...rest }) {
  const { timeframe } = INTERVALS.get(interval);
  const end = Math.min(chartInstant(before) - 1000, sessionEnd(session, now));
  const start = after === undefined ? newYorkInstant(HISTORY_START_DATE, 0) : chartInstant(after) + 1000;
  const coveredUntil = rangeTop(session, now, before);
  if (end < start) return { bars: [], pages: 0, reachedStart: true, coveredUntil };
  const maxPages = Math.min(MAX_RANGE_PAGES, Math.ceil(wanted / 100) + 2);
  const { bars, pages, reachedStart } = await fetchBars({ symbol, timeframe, start, end, wanted, maxPages, strict: false, ...rest });
  return { bars, pages, reachedStart, coveredUntil };
}

/** Runs at most `limit` tasks at once, in arrival order, and keeps the highest load and queue seen. */
function concurrency(limit) {
  let running = 0, peakRunning = 0, peakWaiting = 0;
  const queue = [];
  const next = () => {
    if (running >= limit || !queue.length) return;
    running++;
    peakRunning = Math.max(peakRunning, running);
    const { task, resolve, reject } = queue.shift();
    Promise.resolve().then(task).then(resolve, reject).finally(() => { running--; next(); });
  };
  const run = task => new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject });
    next();
    peakWaiting = Math.max(peakWaiting, queue.length);
  });
  return Object.assign(run, {
    waiting: () => queue.length,
    stats: () => ({ limit, running, waiting: queue.length, peakRunning, peakWaiting }),
  });
}

const newCounters = () => ({
  requests: 0, hits: 0, misses: 0, joined: 0, stale: 0, refused: 0, loads: 0, incomplete: 0, exhausted: 0, failures: 0,
  upstreamCalls: 0, evictions: 0, reloads: 0, ranges: 0, rangeJoined: 0, rangeBars: 0,
  // With a store: Alpaca pages that filled history (populate) or reached the closed session above stored bars (renewal),
  // series dropped after a price change in the overlap (resets), volume corrections, and answers cut short by a failure.
  populatePages: 0, renewalPages: 0, resets: 0, corrections: 0, partial: 0, storeReads: 0,
  // Requests that waited for another request's fetch of the same series instead of asking Alpaca again.
  sharedFetches: 0,
});

// Prices equal (within rounding of a stored double) means the same adjustment; volume alone may be corrected later.
const samePrice = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
const sameAdjustment = (a, b) => a.time === b.time && ['open', 'high', 'low', 'close'].every(field => samePrice(a[field], b[field]));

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
  const alpaca = concurrency(settings.maxConcurrentLoads);
  // With a store, the Alpaca request filling a missing stretch of each series, released once its bars are written. A
  // request finding one in flight waits for it and reads the store again: concurrent requests over the same gap share
  // one fetch, and the fetches of one series run one at a time.
  const fetching = new Map();
  // Range loads in flight, shared by identical requests of the same session. Ranges are not cached here: the
  // browser keeps the bars it receives and asks only for what it lacks.
  const ranges = new Map();
  const initialBars = interval => settings.initialBars[interval] ?? INTERVALS.get(interval).bars;
  let cacheBytes = 0;
  let evictions = 0;
  const countersFor = key => counters.get(key) ?? counters.set(key, newCounters()).get(key);

  // A complete series, or an incomplete one out of attempts, is kept until the next session is expected.
  const settled = entry => entry.complete || entry.attempts >= settings.maxIncompleteAttempts;
  const ttl = (entry, session, at) => Math.max(0, (settled(entry) ? session.nextChange : entry.retryAt) - at);

  /**
   * With a store: up to `wanted` bars before `before` (and newer than `after`), read from the stored complete stretches
   * and fetched from Alpaca only where a stretch is missing. Each fetch also asks for up to `overlapBars` stored bars on
   * each side; a price that differs there means a new adjustment, so the series is dropped and loaded again, and stored
   * bars of the old adjustment never join the answer. A failure after some bars were found returns them, cut short.
   */
  async function storedRange({ key, symbol, interval, session, at, before, after, wanted, count }) {
    const db = settings.store;
    const top = rangeTop(session.date, at, before);
    const sessionTop = rangeTop(session.date, at, LATEST_RANGE_TIME);
    const floor = after === undefined ? HISTORY_FLOOR : after + 1;
    const expectedNewest = exchangeChartTime(Math.floor(expectedNewestBar(interval, session.date) / 1000));
    // End of the session's day in chart time. Until midnight ET the session top follows the clock (the SIP delay), so a
    // stretch covered only to it would look incomplete to every later request.
    const dayEnd = Date.parse(addDays(session.date, 1) + 'T00:00:00Z') / 1000;
    const totals = { pages: 0, upstreamMs: 0, storeMs: 0, queueMs: 0, populatePages: 0, renewalPages: 0 };
    const timed = (field, work) => { const t = performance.now(); try { return work(); } finally { totals[field] += performance.now() - t; } };
    for (let attempt = 1; ; attempt++) {
      // Another load may drop the series while this one waits for Alpaca: its bars would then mix two adjustments.
      const revision = db.revision(key);
      const parts = []; // Newest stretch first.
      let restart = false;
      let need = wanted, upper = top, reachedStart = false, reset = false;
      while (need > 0 && upper > floor) {
        const stored = timed('storeMs', () => db.read(key, upper, after, need));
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
          count.sharedFetches++;
          const waitedAt = performance.now();
          await inFlight;
          totals.queueMs += performance.now() - waitedAt;
          if (db.revision(key) !== revision) { restart = true; break; }
          continue;
        }
        // A missing stretch [low, upper): down to the stored stretch below it, or to the floor.
        // The stored stretch above is checked whenever it starts where the missing one ends, as when the browser asks
        // for the bars before the oldest one it holds.
        const { below, overlapBelow, overlapAbove } = timed('storeMs', () => {
          const below = db.below(key, upper);
          const above = db.above(key, upper);
          return {
            below: below && below.end > floor ? below : undefined,
            overlapBelow: below && below.end > floor ? db.edge(key, Math.max(below.start, floor), below.end, settings.overlapBars) : [],
            overlapAbove: above?.start === upper ? db.edge(key, upper, above.end, settings.overlapBars, true) : [],
          };
        });
        const low = below ? below.end : floor;
        const fetchLow = overlapBelow[0]?.time ?? low;
        const fetchHigh = overlapAbove.length ? overlapAbove.at(-1).time + 1 : upper;
        // A renewal adds sessions above a series stored at an older session; anything else fills history.
        const storedSession = upper === sessionTop && below ? db.info(key)?.session : undefined;
        const renewal = !!storedSession && storedSession < session.date;
        let result;
        const queuedAt = performance.now();
        let startedAt;
        const request = alpaca(() => {
          startedAt = performance.now();
          totals.queueMs += startedAt - queuedAt;
          return loadRange({
            symbol, interval, session: session.date, now: at, before: fetchHigh, after: fetchLow <= HISTORY_FLOOR ? undefined : fetchLow - 1,
            wanted: need + overlapAbove.length + overlapBelow.length, headers, fetch, timeoutMs: settings.requestTimeoutMs,
            countRequest: () => { count.upstreamCalls++; count[renewal ? 'renewalPages' : 'populatePages']++; totals[renewal ? 'renewalPages' : 'populatePages']++; },
          });
        });
        // Released once the bars are written, so a request that waited for it finds them in the store.
        let release;
        const shared = new Promise(resolve => { release = resolve; });
        fetching.set(key, shared);
        try {
          try {
            result = await request;
          } catch (error) {
            if (!parts.length) throw error;
            count.partial++;
            log(`Chart history ${symbol} ${interval}: ${error.message}; serving the stored bars`);
            break;
          } finally {
            if (startedAt !== undefined) totals.upstreamMs += performance.now() - startedAt;
          }
          totals.pages += result.pages;
          if (db.revision(key) !== revision) {
            if (attempt > 3) throw new Error('Chart history adjustment keeps changing');
            restart = true;
            break;
          }
          const fetched = result.bars;
          // The overlap: stored bars must come back with the same prices, or the adjustment changed.
          const check = [...overlapBelow, ...overlapAbove];
          const byTime = new Map(fetched.map(bar => [bar.time, bar]));
          const seen = check.filter(bar => byTime.has(bar.time) || bar.time >= fetched[0]?.time);
          if (seen.some(bar => !byTime.has(bar.time) || !sameAdjustment(bar, byTime.get(bar.time)))) {
            if (attempt > 3) throw new Error('Chart history adjustment keeps changing');
            timed('storeMs', () => db.reset(key));
            forget(key);
            count.resets++;
            log(`Chart history ${symbol} ${interval}: prices changed in the stored overlap; the series is loaded again`);
            reset = true;
            break;
          }
          const corrected = seen.filter(bar => bar.volume !== byTime.get(bar.time).volume).length;
          count.corrections += corrected;
          // The fetched window is complete down to its oldest bar, or to its floor when Alpaca had no older bar in it.
          // At the closed session, a series holding the session's last expected bar is covered to the end of that day,
          // while Alpaca is still asked only up to the SIP delay; without that bar it is stored only up to its newest bar
          // so it is asked for again.
          const newest = fetched.at(-1)?.time;
          const coverStart = result.reachedStart ? fetchLow : fetched[0].time;
          const atTop = upper === sessionTop;
          const coverEnd = !atTop ? fetchHigh : newest >= expectedNewest ? Math.max(fetchHigh, dayEnd) : newest === undefined ? coverStart : newest + 1;
          timed('storeMs', () => db.write(key, fetched, coverStart, coverEnd, upper === sessionTop ? { date: session.date, complete: newest >= expectedNewest } : undefined));
          const served = fetched.filter(bar => bar.time >= low && bar.time < upper).slice(-need);
          if (served.length) { parts.push(served); need -= served.length; }
          if (need === 0) break;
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
      return { bars, reachedStart, coveredUntil: top, complete: bars.length > 0 && bars.at(-1).time >= expectedNewest, revision, ...totals };
    }
  }

  // Runs a load through the store when there is one: the same result as loadRange or loadSeries, plus its timings.
  function load({ key, symbol, interval, session, at, before, after, wanted, count, head }) {
    if (!settings.store) {
      const startedAt = performance.now();
      const countRequest = () => { count.upstreamCalls++; };
      return alpaca(() => head
        ? loadSeries({ symbol, interval, session: session.date, now: at, wanted, headers, fetch, timeoutMs: settings.requestTimeoutMs, countRequest })
        : loadRange({ symbol, interval, session: session.date, now: at, before, after, wanted, headers, fetch, timeoutMs: settings.requestTimeoutMs, countRequest }),
      ).then(result => ({ ...result, upstreamMs: performance.now() - startedAt }));
    }
    return storedRange({ key, symbol, interval, session, at, before: head ? LATEST_RANGE_TIME : before, after, wanted, count }).then(result => {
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

  function start(key, symbol, interval, session, at) {
    const count = countersFor(key);
    count.misses++;
    const request = load({ key, symbol, interval, session, at, wanted: initialBars(interval), count, head: true }).then(result => {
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
      const entry = {
        key, symbol, interval, session: session.date, complete: result.complete, json, bytes: Buffer.byteLength(json),
        bars: result.bars.length, pages: result.pages, reachedStart: result.reachedStart, upstreamMs: result.upstreamMs, storeMs: result.storeMs,
        queueMs: result.queueMs,
        loadedAt, lastAccess: loadedAt, retryAt: loadedAt + settings.incompleteRetryMs, attempts,
      };
      count.loads++;
      if (outdated) return entry;
      if (reload) count.reloads++;
      else if (!result.complete) count.incomplete++;
      if (!reload && !result.complete && attempts >= settings.maxIncompleteAttempts) {
        count.exhausted++;
        log(`Chart history ${symbol} ${interval}: session ${session.date} still incomplete after ${attempts} attempts`);
      }
      tallies.set(key, { session: session.date, attempts, complete: result.complete });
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
    }).finally(() => pending.delete(loadKey(key, session.date)));
    pending.set(loadKey(key, session.date), request);
    return request;
  }

  // The stored newest bars of a series, served as `stale` when Alpaca fails and the cache no longer holds the series.
  function storedHead(key, symbol, interval) {
    const head = settings.store?.head(key, initialBars(interval));
    if (!head?.bars.length) return undefined;
    const info = settings.store.info(key);
    const json = JSON.stringify({ symbol, interval, session: info?.session, complete: !!info?.complete, reachedStart: head.span.start <= HISTORY_FLOOR,
      revision: info?.resets ?? 0, bars: head.bars });
    return { key, symbol, interval, session: info?.session, complete: !!info?.complete, json, bytes: Buffer.byteLength(json), bars: head.bars.length,
      pages: 0, reachedStart: head.span.start <= HISTORY_FLOOR, upstreamMs: 0, loadedAt: now(), lastAccess: now(), retryAt: now(), attempts: 0 };
  }

  async function get(symbol, interval) {
    if (!isHistorySymbol(symbol)) throw new Error('Unsupported symbol');
    if (!isHistorySeries(symbol, interval)) throw new Error('Unsupported interval');
    const key = seriesKey(symbol, interval);
    const count = countersFor(key);
    count.requests++;
    const at = now();
    const session = closedSession(at, settings.availableAfterMinutes);
    const cached = cache.get(key);
    if (cached?.session === session.date && (settled(cached) || at < cached.retryAt)) {
      count.hits++;
      cached.lastAccess = at;
      return { state: 'hit', entry: cached, ttl: ttl(cached, session, at) };
    }
    const failure = failures.get(key);
    const backingOff = failure?.session === session.date && at < failure.until;
    let request = pending.get(loadKey(key, session.date));
    let state = 'joined';
    if (request) count.joined++;
    else if (!backingOff) { request = start(key, symbol, interval, session, at); state = 'miss'; }
    try {
      if (!request) throw new Error(failure.message);
      const entry = await request;
      entry.lastAccess = now();
      return { state, entry, ttl: ttl(entry, session, now()) };
    } catch (error) {
      // Keep serving the previous closed history while Alpaca is unavailable, if it is still cached.
      const previous = cache.get(key) ?? storedHead(key, symbol, interval);
      const retry = failures.get(key);
      if (previous && retry) {
        count.stale++;
        previous.lastAccess = now();
        return { state: 'stale', entry: previous, ttl: Math.max(0, retry.until - now()) };
      }
      if (!request) count.refused++;
      throw error;
    }
  }

  /**
   * Bars of a range: up to `bars` bars before the chart time `before` and, with `after`, newer than it. Resolves to
   * { state: range | joined, entry, ttl }; the entry's JSON tells the covered span so the browser can join ranges.
   */
  async function range(symbol, interval, { before, after, bars: wanted }) {
    if (!isHistorySymbol(symbol)) throw new Error('Unsupported symbol');
    if (!isHistorySeries(symbol, interval)) throw new Error('Unsupported interval');
    const key = seriesKey(symbol, interval);
    const count = countersFor(key);
    count.ranges++;
    const at = now();
    const session = closedSession(at, settings.availableAfterMinutes);
    const id = `${key}|${before}|${after ?? ''}|${wanted}@${session.date}`;
    let request = ranges.get(id);
    let state = 'joined';
    if (request) count.rangeJoined++;
    else {
      state = 'range';
      request = load({ key, symbol, interval, session, at, before, after, wanted, count }).then(result => {
        count.rangeBars += result.bars.length;
        const json = JSON.stringify({ symbol, interval, session: session.date, before, after, coveredUntil: result.coveredUntil,
          reachedStart: result.reachedStart, revision: result.revision, bars: result.bars });
        return { session: session.date, complete: true, attempts: 0, json, bars: result.bars.length, pages: result.pages,
          upstreamMs: result.upstreamMs, storeMs: result.storeMs, queueMs: result.queueMs };
      }, error => {
        count.failures++;
        log(`Chart history ${symbol} ${interval} range: ${error.message}`);
        throw error;
      }).finally(() => ranges.delete(id));
      ranges.set(id, request);
    }
    const entry = await request;
    return { state, entry, ttl: Math.max(0, session.nextChange - now()) };
  }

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
      pendingLoads: pending.size,
      pendingRanges: ranges.size,
      queuedLoads: alpaca.waiting(),
      alpaca: alpaca.stats(),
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

  return { get, range, stats, storedBars, upstreamCalls };
}
