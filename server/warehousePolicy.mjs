// Warehouse policy: which series to complete, in which order and what is still missing. Pure planning: it reads the
// store (spans, head, info), never writes and never calls a provider. A later runner executes the blocks.
// Times are chart seconds: exchange-local wall time written as UTC (New York for stocks, UTC for crypto).
import { setImmediate as nextTurn } from 'node:timers/promises';
import { addDays, closedCryptoDay, closedSession, DEFAULTS, MAX_RANGE_BARS, seriesKey } from './historyPilot.mjs';
import { HISTORY_FLOOR } from './historyStore.mjs';
import { lastSession } from './instrumentIdentity.mjs';
import { HISTORY_SYMBOLS, historySymbolFor, isCryptoSymbol, isIntradayBase } from '../src/chart/historyUniverse.ts';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

const words = text => Object.freeze(text.split(' '));

export const DEFAULT_POLICY = Object.freeze({
  version: 'w3', // Change it whenever a setting below changes: task ids carry it.
  groups: Object.freeze({
    A: words('SNOW CSCO AAPL ZM IBM PLTR ASML MSFT QCOM INTC NVDA AVGO AMD MSTR ARM DIS T META GOOG NFLX SPCX GM MCD RACE SBUX GME AMZN BABA TSLA NKE KO WMT PFE AZN JNJ BRK.B V JPM BAC DB LMT RTX FDX GE BA XOM CVX TTE'),
    B: words('BTC/USD ETH/USD SOL/USD XRP/USD ADA/USD DOGE/USD LTC/USD BCH/USD DOT/USD UNI/USD XTZ/USD GRT/USD AVAX/USD AAVE/USD LINK/USD'),
    C: words('SPY QQQ IBIT'),
  }), // Every other catalog symbol is group D: daily bars only.
  // Sessions of each intraday base: NYSE sessions with extended hours for stocks, UTC days for crypto.
  intraday: Object.freeze({
    stock: Object.freeze({ '1m': 2, '5m': 20, '30m': 252 }),
    crypto: Object.freeze({ '1m': 2, '5m': 20, '30m': 365 }),
  }),
  dailyDepth: 1600,
  blockBars: MAX_RANGE_BARS,
});
export default DEFAULT_POLICY;

export const PHASES = Object.freeze({
  initial: words('daily-close daily-depth intraday daily-full validate'),
  recurring: words('daily-close intraday validate-recent'),
});

/** Phases that deepen the history, held while the identity of a ticker is under review. */
const REVIEWED_PHASES = new Set(['daily-depth', 'daily-full', 'validate']);

const known = new Set(HISTORY_SYMBOLS);
for (const symbol of Object.values(DEFAULT_POLICY.groups).flat()) {
  if (!known.has(symbol)) throw new Error('Priority symbol outside the history catalog: ' + symbol);
}

// ---- Instruments ----

const NAMED_ALIASES = new Map([
  ['AVAUSD', { name: 'AVALANCHE', symbol: 'AVAX/USD' }],
  ['AAVUSD', { name: 'AAVE', symbol: 'AAVE/USD' }],
  ['LNKUSD', { name: 'CHAINLINK', symbol: 'LINK/USD' }],
]);
// The spreadsheet uses these tickers for futures. The same letters are unrelated equities in the catalog, so only a
// plain catalog symbol is accepted: not one from a spreadsheet tab or described with the commodity's name.
const FUTURE_NAMES = new Map([['ZS', /soy|soja/i], ['HG', /copper|cobre/i], ['CL', /crude|\bwti\b|\boil\b|petr[oó]le/i]]);
const SPREADSHEET_SOURCES = new Set(['screener', 'sectors', 'spreadsheet']);
const SOURCES = new Set(['eagle', 'catalog', 'alpaca', ...SPREADSHEET_SOURCES]);
// Stocks come from the consolidated feed, so no single exchange can be asserted.
const MARKET_RULES = {
  stock: { provider: ['alpaca'], market: ['us'], exchange: ['us'], adjustment: ['split'], feed: ['sip'] },
  crypto: { provider: ['alpaca'], market: ['crypto'], exchange: ['alpaca'], adjustment: [], feed: ['us'] },
};
// Known classes of the priority stocks and funds; other catalog symbols may be either.
const classesOf = symbol => {
  if (isCryptoSymbol(symbol)) return ['crypto'];
  if (DEFAULT_POLICY.groups.C.includes(symbol)) return ['etf'];
  return DEFAULT_POLICY.groups.A.includes(symbol) ? ['equity', 'stock'] : ['equity', 'stock', 'etf'];
};

const given = value => value !== undefined && value !== null && value !== '';
const lower = value => String(value).toLowerCase();

export const groupOf = (symbol, policy = DEFAULT_POLICY) =>
  Object.keys(policy.groups).find(group => policy.groups[group].includes(symbol)) ?? 'D';

/**
 * The stable identity of a ticker, or of a described instrument ({ symbol, name, assetClass, source, market, currency,
 * exchange, adjustment, feed }). Throws when anything given contradicts the stored series, rather than merging them.
 */
export function resolveInstrument(input, policy = DEFAULT_POLICY) {
  const spec = typeof input === 'string' ? { symbol: input } : input ?? {};
  const fail = reason => { throw new Error(`Unsupported instrument ${spec.symbol}: ${reason}`); };
  if (given(spec.contract) || given(spec.expiry)) fail('contracts and expiries are not stored');
  const source = given(spec.source) ? lower(spec.source) : undefined;
  if (source && !SOURCES.has(source)) fail('unrecognized source');
  const future = FUTURE_NAMES.get(spec.symbol);
  if (future && (SPREADSHEET_SOURCES.has(source) || given(spec.name) && future.test(spec.name))) fail('the ticker may be a future');
  const alias = NAMED_ALIASES.get(spec.symbol);
  if (alias && (lower(spec.name) !== lower(alias.name) || !given(spec.assetClass) || lower(spec.assetClass) !== 'crypto')) {
    fail('the alias needs its matching name and the crypto class');
  }
  const symbol = alias?.symbol ?? historySymbolFor(spec.symbol);
  if (!symbol) fail('not in the history catalog');
  const market = isCryptoSymbol(symbol) ? 'crypto' : 'stock';
  const rules = MARKET_RULES[market];
  if (given(spec.assetClass) && !classesOf(symbol).includes(lower(spec.assetClass))) fail('wrong asset class');
  for (const field of ['provider', 'market', 'exchange', 'adjustment', 'feed']) {
    if (given(spec[field]) && !rules[field].includes(lower(spec[field]))) fail('wrong ' + field);
  }
  if (given(spec.currency) && lower(spec.currency) !== 'usd') fail('wrong currency');
  return {
    id: `${market === 'crypto' ? 'crypto' : 'us-equity'}:${symbol}`,
    symbol, market, group: groupOf(symbol, policy), key: interval => seriesKey(symbol, interval),
  };
}

// ---- Sessions ----

const HOLIDAYS_2025 = new Set(words('01-01 01-09 01-20 02-17 04-18 05-26 06-19 07-04 09-01 11-27 12-25'));
const EARLY_2025 = new Set(words('07-03 11-28 12-24'));

const DAY = 86_400;
const PRE_MARKET = 4 * 3600; // Extended-hours bars of a stock session start at 04:00 New York time.
// SIP trades overnight since Sunday 2026-12-06: from 21:00 on the eve of a session, with a pause after its post-market.
const NIGHT_SINCE = '2026-12-07';
const NIGHT_OPEN = 3 * 3600; // Before the session's midnight.
const MAX_SESSIONS = 5000;
const MAX_DAILY_DEPTH = 20_000;
const dayStart = date => Date.parse(date + 'T00:00:00Z') / 1000;
const dateOf = time => new Date(time * 1000).toISOString().slice(0, 10);
const isCount = (value, max) => Number.isInteger(value) && value > 0 && value <= max;

function checkDate(date) {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? dayStart(date) : NaN;
  if (!Number.isFinite(time) || dateOf(time) !== date) throw new Error('Invalid date: ' + date);
}

/** NYSE regular close in New York minutes, null when closed. Throws outside the known calendars. */
export function nyClose(date) {
  checkDate(date);
  if(date.startsWith('2025-')) {
    const weekday = new Date(date + 'T12:00:00Z').getUTCDay();
    if (weekday === 0 || weekday === 6 || HOLIDAYS_2025.has(date.slice(5))) return null;
    return EARLY_2025.has(date.slice(5)) ? 780 : 960;
  }
  const close = usRegularClose(date);
  if (close === undefined) throw new Error('The NYSE calendar does not cover ' + date);
  return close;
}

const HISTORY_START = dayStart('2015-01-01'); // Where the pilot's unbounded ranges start.
const trades = (crypto, date) => crypto || nyClose(date) !== null;

/** Chart bounds of a session: data is complete at `end` (post-market or midnight), requests stop at `top`. */
export function sessionBounds(crypto, date) {
  checkDate(date);
  const start = dayStart(date);
  if (crypto) return { date, start, end: start + DAY, top: start + DAY };
  const close = nyClose(date);
  if (close === null) throw new Error('Not a trading session: ' + date);
  return { date, start, end: start + (close + 240) * 60, top: start + DAY };
}

/** The latest closed session of a market at an instant in milliseconds. `availableAfterMinutes` is the pilot's. */
export function latestSession(crypto, now, availableAfterMinutes) {
  if (availableAfterMinutes !== undefined && !(availableAfterMinutes >= 0 && availableAfterMinutes <= 1440)) {
    throw new Error('Invalid availability margin');
  }
  return sessionBounds(crypto, (crypto ? closedCryptoDay(now) : closedSession(now, availableAfterMinutes)).date);
}

/** Chart start of the `count`-th session counting back from `date`, itself included. */
export function floorStart(crypto, date, count) {
  checkDate(date);
  if (!isCount(count, MAX_SESSIONS)) throw new Error('Invalid session count: ' + count);
  for(let day = date, seen = 0; ; day = addDays(day, -1)) {
    if (trades(crypto, day) && ++seen === count) return dayStart(day);
  }
}

// ---- Coverage ----

/** Chart time of a session's first intraday bars: midnight UTC for crypto; for stocks the overnight session of its eve,
 * or the pre-market before there was one. Windows, block sizes and validation all start a session here. */
const sessionOpen = (crypto, date) => dayStart(date) + (crypto ? 0 : date >= NIGHT_SINCE ? -NIGHT_OPEN : PRE_MARKET);

/** The sessions with any open time in [start, end), oldest first. */
function* openSessions(crypto, start, end) {
  if (end <= start) return;
  for (let day = dateOf(start); day <= dateOf(end - 1 + (crypto ? 0 : NIGHT_OPEN)); day = addDays(day, 1)) {
    if (trades(crypto, day) && start < sessionBounds(crypto, day).end && end > sessionOpen(crypto, day)) yield day;
  }
}
/** Whether [start, end) holds any time in which the market has intraday bars. */
const hasOpenTime = (crypto, start, end) => !openSessions(crypto, start, end).next().done;

/** The parts of the half-open `target` not covered by `spans` (sorted by start, as the store returns them). */
export function missingRanges(target, spans) {
  const gaps = [];
  let from = target.start;
  for (const span of spans) {
    if (span.end <= from) continue;
    if (span.start >= target.end) break;
    if (span.start > from) gaps.push({ start: from, end: span.start });
    from = span.end;
  }
  if (from < target.end) gaps.push({ start: from, end: target.end });
  return gaps;
}

// ---- Tasks ----

const MARKET_NAMES = Object.keys(MARKET_RULES);

function checkPolicy(policy) {
  const members = Object.values(policy.groups).flat();
  const valid = /^[\w.-]+$/.test(policy.version) // Task ids are '|' separated.
    && !Object.hasOwn(policy.groups, 'D') && new Set(members).size === members.length && members.every(symbol => known.has(symbol))
    && Object.keys(policy.intraday).length === MARKET_NAMES.length
    && MARKET_NAMES.every(market => Object.entries(policy.intraday[market] ?? { missing: 0 })
      .every(([base, count]) => isIntradayBase(base) && isCount(count, MAX_SESSIONS)))
    && isCount(policy.dailyDepth, MAX_DAILY_DEPTH) && isCount(policy.blockBars, MAX_RANGE_BARS);
  if (!valid) throw new Error('Invalid warehouse policy');
}

/** A task must name one stored series of the policy, consistently. */
function checkTask(task, policy) {
  const market = isCryptoSymbol(task.symbol) ? 'crypto' : 'stock';
  const valid = known.has(task.symbol) && task.market === market && task.key === seriesKey(task.symbol, task.interval)
    && Object.values(PHASES).some(phases => phases.includes(task.phase))
    && (task.interval === '1D' || Object.hasOwn(policy.intraday[market], task.interval));
  if (!valid) throw new Error('Invalid warehouse task: ' + task.id);
}

/**
 * Tasks of the latest closed sessions, lazily: one per series and phase, phase by phase, groups A, B, C, then D.
 * Nothing is read from a store. `symbols` (tickers or instrument descriptions) plans only those.
 */
export function* planTasks({
  now, mode = 'initial', symbols = HISTORY_SYMBOLS, markets = MARKET_NAMES, policy = DEFAULT_POLICY, availableAfterMinutes,
}) {
  checkPolicy(policy);
  if (!markets.length || !markets.every(market => MARKET_NAMES.includes(market))) throw new Error('Unknown market: ' + markets);
  if (!Object.hasOwn(PHASES, mode)) throw new Error('Unknown planning mode: ' + mode);
  if (!Number.isFinite(now)) throw new Error('Planning needs the current instant');
  const rank = group => [...Object.keys(policy.groups), 'D'].indexOf(group);
  const instruments = [...new Map(symbols.map(input => resolveInstrument(input, policy)).map(item => [item.id, item])).values()]
    .filter(item => markets.includes(item.market))
    .sort((a, b) => rank(a.group) - rank(b.group));
  const sessions = {};
  for (const { market } of instruments) sessions[market] ??= latestSession(market === 'crypto', now, availableAfterMinutes).date;
  for (const phase of PHASES[mode]) {
    for (const { symbol, market, group, key } of instruments) {
      const bases = group === 'D' ? [] : Object.keys(policy.intraday[market]);
      const intervals = phase === 'intraday' ? bases : phase.startsWith('validate') ? ['1D', ...bases] : ['1D'];
      for (const interval of intervals) {
        const series = key(interval), session = sessions[market];
        yield { id: `${policy.version}|${phase}|${series}|${session}`, phase, symbol, market, group, interval, key: series, session };
      }
    }
  }
}

/** Upper bound of the bars in a gap: calendar days on 1D, whole sessions on an intraday base. */
function gapBars({ market, interval }, gap) {
  const crypto = market === 'crypto';
  const first = Math.max(gap.start, HISTORY_START);
  if (interval === '1D') return Math.max(1, Math.ceil(gap.end / DAY) - Math.floor(first / DAY));
  let minutes = 0;
  for (const day of openSessions(crypto, first, gap.end)) minutes += crypto ? 1440 : day >= NIGHT_SINCE ? 1380 : 960;
  return Math.ceil((minutes || (crypto ? 1440 : 960)) / Number.parseInt(interval, 10));
}

const block = (task, before, after, bars, policy) => ({
  symbol: task.symbol, interval: task.interval,
  options: { before, ...(after > HISTORY_FLOOR ? { after: after - 1 } : {}), bars: Math.min(bars, policy.blockBars), background: true },
});

function evaluateDepth(task, store, session, policy) {
  const head = store.head(task.key, policy.dailyDepth);
  if (head && (head.span.start <= HISTORY_FLOOR || head.bars.length >= policy.dailyDepth)) return { done: true, missing: [], sizes: [] };
  const before = head ? head.span.start : session.top;
  const bars = policy.dailyDepth - (head?.bars.length ?? 0);
  // A page holds the whole daily history: asking for a full block costs the same as asking for the depth alone, and
  // leaves the daily-full phase only what did not fit.
  return { done: false, missing: [{ start: HISTORY_FLOOR, end: head ? before : session.end }], sizes: [bars],
    block: block(task, before, undefined, policy.blockBars, policy) };
}

/** What a phase wants covered, given the stored spans. */
function targetOf(task, spans, session, policy, store) {
  if (task.interval !== '1D') {
    const crypto = task.market === 'crypto';
    const count = policy.intraday[task.market][task.interval];
    // From the open of the oldest session: an earlier start would leave a gap no request can fill. A listing newer than
    // that starts the window instead, and never before its own floor, below which nothing is stored.
    const open = sessionOpen(crypto, dateOf(floorStart(crypto, session.date, count)));
    const floor = store.floor?.(task.key) ?? HISTORY_FLOOR;
    return { start: Math.max(open, floor && Math.max(floor, sessionOpen(crypto, dateOf(floor)))), end: session.end };
  }
  if (task.phase === 'daily-full' || task.phase === 'validate') return { start: HISTORY_FLOOR, end: session.end };
  // Incremental: everything above the oldest stored stretch, always including the closed session itself.
  return { start: Math.min(spans[0]?.end ?? session.start, session.start), end: session.end };
}

/** The range lower bound (0: none) of the block that fills `gap`. */
function lowerBound(task, gap, target, spans, store) {
  if (task.interval !== '1D') {
    if (gap.start !== target.start) return target.start;
    // A stretch with only closed hours up to the floor continues it. The range must reach its newest bars, so the
    // pilot compares their adjustment before joining. No NYSE closure lasts 10 days.
    const below = spans.findLast(span => span.end <= target.start && span.end > target.start - 10 * DAY
      && !hasOpenTime(task.market === 'crypto', span.end, target.start));
    if (!below) return target.start;
    const [oldest] = store.edge(task.key, below.start, below.end, DEFAULTS.overlapBars);
    return oldest?.time ?? target.start - 1;
  }
  // Incremental daily stops at the oldest stored bar; full history is unbounded.
  return task.phase === 'daily-close' && spans.length ? spans[0].start : HISTORY_FLOOR;
}

/**
 * The current need of one task, read from the store now: { done, missing, estimatedBars, sizes, block }. `block` is the
 * arguments of the next pilot.range(symbol, interval, options), newest gap first; validation tasks have none. With
 * `review`, the ticker may have changed hands (instrumentIdentity.mjs): its older history waits for a person.
 * Call it again after each block; a block identical to the previous one means no progress.
 */
export function evaluateTask(task, store, policy = DEFAULT_POLICY) {
  checkPolicy(policy);
  checkTask(task, policy);
  const session = sessionBounds(task.market === 'crypto', lastSession(task.symbol, task.session));
  let result;
  if (task.interval === '1D' && REVIEWED_PHASES.has(task.phase) && store.review?.(task.symbol)) result = { done: false, review: true, missing: [], sizes: [] };
  else if (task.phase === 'daily-depth') result = evaluateDepth(task, store, session, policy);
  else {
    const spans = store.spans(task.key);
    const target = targetOf(task, spans, session, policy, store);
    let missing = missingRanges(target, spans);
    // Holes over closed hours only hold no bars.
    if (task.interval !== '1D') missing = missing.filter(gap => hasOpenTime(task.market === 'crypto', gap.start, gap.end));
    if (task.phase.startsWith('validate')) {
      // Coverage alone is not enough: the pilot must have confirmed this session or a newer one, and the target
      // session's daily close must exist.
      const info = store.info(task.key);
      const unconfirmed = !info?.complete || !(info.session >= session.date)
        || task.interval === '1D' && (info.session === session.date || session.date < task.session) && store.head(task.key, 1)?.bars.at(-1)?.time !== session.start;
      result = { done: !missing.length && !unconfirmed, missing, unconfirmed, sizes: [] };
    } else {
      // An empty series gets just its latest daily bar first; the depth phase extends it.
      const sizes = missing.map(gap => gapBars(task, gap));
      const gap = missing.at(-1);
      const before = gap && (gap.end === target.end ? session.top : gap.end);
      result = { done: !gap, missing, sizes, ...(gap && { block: block(task, before, lowerBound(task, gap, target, spans, store), sizes.at(-1), policy) }) };
    }
  }
  return { ...result, estimatedBars: result.sizes.reduce((sum, bars) => sum + bars, 0) };
}

export const ESTIMATE_ASSUMPTIONS = Object.freeze([
  'Bars are upper bounds: calendar days on 1D, full sessions (960 minutes, 1,380 with the overnight one) or UTC days on intraday bases.',
  'Each task is measured against the store as it is now; phases sharing a series count the same bars more than once.',
  'Provider pages assume between one per block and the pilot limit of min(40, ceil(bars / 100) + 2) per block.',
  'Overlap bars, repeated fetches that confirm adjustments, retries and bars derived from finer bases are not counted.',
]);

/**
 * Dry run over at most `maxTasks` tasks from `offset`, giving the event loop a turn every `yieldEvery` tasks. Only
 * reads the store. `nextOffset` continues a truncated plan (with the same `now`).
 */
export async function estimatePlan(store, { maxTasks = 500, offset = 0, yieldEvery = 20, ...options }) {
  const policy = options.policy ?? DEFAULT_POLICY;
  if (!isCount(maxTasks, 100_000) || !isCount(yieldEvery, 100_000) || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Invalid estimate limits');
  }
  const total = { tasks: 0, current: 0, pending: 0, bars: 0, blocks: 0, minPages: 0, maxPages: 0, byPhase: {} };
  let index = 0, truncated = false;
  for (const task of planTasks(options)) {
    if (index++ < offset) continue;
    if (total.tasks === maxTasks) { truncated = true; break; }
    const need = evaluateTask(task, store, policy);
    total.tasks++;
    total[need.done ? 'current' : 'pending']++;
    total.bars += need.estimatedBars;
    total.byPhase[task.phase] = (total.byPhase[task.phase] ?? 0) + 1;
    for (let bars of need.sizes) {
      for (; bars > 0; bars -= policy.blockBars) {
        total.blocks++;
        total.minPages++;
        total.maxPages += Math.min(40, Math.ceil(Math.min(bars, policy.blockBars) / 100) + 2);
      }
    }
    if (total.tasks % yieldEvery === 0) await nextTurn();
  }
  return { ...total, truncated, nextOffset: truncated ? offset + total.tasks : undefined, assumptions: ESTIMATE_ASSUMPTIONS };
}
