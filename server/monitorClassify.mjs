import { researchSources, usableQuoteValue } from '../src/monitor/catalog.ts';
import { metricSources } from '../src/metrics/metricSources.ts';
// Reads what an answer of Eagle's own /api/ routes proves about each market data provider, for the Monitor.
//
// classifyResponse(url, status, data, headers, now) → [{ source, state, origin, dataAt? }]
// - An empty list: the answer says nothing about a provider (unrelated route, refused or cancelled request, 4xx).
// - `unknown`: the route depends on the provider, but the answer does not tell how it is doing. Several routes give
//   the same answer for a provider's failure and for Eagle's own (service unreachable, busy, not configured).
// - `partial`: some of what was asked for is missing. `stale`: the route served older data in place of a failed load,
//   or a periodic report is well past its schedule.
// - `origin`: `cache` or `upstream` only when the answer shows it. On an error, `upstream` means the reason names the
//   provider's failure; the route may be repeating it while it waits to retry.
// - `dataAt`: the date of the data, never of the request. Dates without a time are UTC midnight.
//
// The result only holds the four fields above: no symbol, value, URL or text from the answer.
import { historySymbolFor, isCryptoSymbol, isHistorySymbol } from '../src/chart/historyUniverse.ts';
import { validCalendarDate } from '../src/dashboard/calendarDates.ts';
import { exchangeChartTime } from './chartTime.mjs';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const CLOCK_SKEW = 5 * MINUTE;
// The oldest a current report can be, holidays and publication delay included. Only for feeds without a user date.
const MAX_AGE = {
  cot: 21 * DAY, aaii: 21 * DAY, // Weekly.
  fear: 7 * DAY, close: 7 * DAY, // Every trading day.
};
// The service asks for the session's minutes once a minute, stocks up to 16 minutes ago. This allows a few misses.
const LIVE_DELAY = { stocks: 21 * MINUTE, crypto: 5 * MINUTE };

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = value => Array.isArray(value) ? value : [];
const isText = value => typeof value === 'string' && value.trim() !== '';
const signal = (source, state, origin = 'unknown', dataAt) =>
  ({ source, state, origin, ...(dataAt === undefined ? {} : { dataAt }) });
const unknown = source => signal(source, 'unknown');

/** Instant of a date (YYYY-MM-DD, UTC midnight) or of an ISO timestamp; undefined when invalid. */
function instantOf(value) {
  if (typeof value !== 'string' || !validCalendarDate(value.slice(0, 10))) return undefined;
  const time = Date.parse(value.length === 10 ? value + 'T00:00:00Z' : value);
  return Number.isFinite(time) ? time : undefined;
}

/** The newest instant that is not in the future. */
function newest(times, now) {
  let latest;
  for (const time of times) if (Number.isFinite(time) && time > 0 && time <= now + CLOCK_SKEW && !(time <= latest)) latest = time;
  return latest;
}

/** Instant of a chart time: UTC seconds for crypto and daily bars, New York wall-clock seconds for stock minutes. */
function chartInstant(time, wallClock) {
  if (!Number.isSafeInteger(time) || time <= 0 || time > 8_639_999_900_000) return NaN;
  if (!wallClock) return time * 1000;
  let instant = time + 5 * 3600;
  for (let i = 0; i < 2; i++) instant += time - exchangeChartTime(instant);
  return instant * 1000;
}

const isBar = bar => isObject(bar) && [bar.open, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite) &&
  bar.low > 0 && bar.volume >= 0 && bar.low <= Math.min(bar.open, bar.close) && bar.high >= Math.max(bar.open, bar.close);
/** Bars of the history service: valid prices in strictly increasing chart time. */
const validBars = bars => Array.isArray(bars) && bars.every((bar, i) =>
  isBar(bar) && Number.isFinite(bar.time) && bar.time > 0 && (i === 0 || bar.time > bars[i - 1].time));

const marketSource = symbol => isCryptoSymbol(symbol) ? 'crypto' : 'stocks';
/** The history symbols of a request by provider feed, without repetitions. */
function bySource(symbols) {
  const groups = new Map();
  for (const symbol of new Set(symbols)) {
    if (!isHistorySymbol(symbol)) continue;
    const source = marketSource(symbol);
    if (!groups.has(source)) groups.set(source, []);
    groups.get(source).push(symbol);
  }
  return groups;
}

/** `cache` when a shared HTTP cache answered instead of the route. */
const httpOrigin = headers => Number(headers.age) > 0 || /^(HIT|STALE)$/i.test(headers['x-vercel-cache'] ?? '') ? 'cache' : 'unknown';

/** The signal of a feed with valid data: its `stale` flag and, for periodic reports, the age of the newest one. */
function feedSignal(source, data, dataAt, headers, now) {
  if (data.stale === true || data.snapshot === true) return signal(source, 'stale', 'cache', dataAt);
  const old = dataAt !== undefined && now - dataAt > (MAX_AGE[source] ?? Infinity);
  return signal(source, old ? 'stale' : 'ok', httpOrigin(headers), dataAt);
}

// Alpaca bars. The reasons are failureReason's (historyRoute.mjs). `unavailable`, `page-limit` and `adjustment` can
// also come from Eagle's own queue, limits or store.
const alpacaFailed = data => /^(alpaca-http-\d{3}|timeout|invalid-response)$/.test(data.reason ?? '');
const barsError = (source, data) => alpacaFailed(data) ? signal(source, 'error', 'upstream') : unknown(source);

function historyOrigin(headers) {
  const state = headers['x-eagle-history-cache'];
  if (['hit', 'stale', 'stored'].includes(state)) return 'cache';
  // A load that SQLite could answer alone asked Alpaca for no page.
  if (!['miss', 'joined', 'range'].includes(state)) return 'unknown';
  const pages = headers['x-eagle-alpaca-pages'];
  return pages === '0' ? 'cache' : /^\d+$/.test(pages ?? '') ? 'upstream' : 'unknown';
}

function chartHistory({ params, status, data, headers, now }) {
  if (params.has('symbols')) return quotes({ params, status, data, now });
  const symbol = params.get('symbol');
  const interval = params.get('interval');
  if (!isHistorySymbol(symbol)) return [];
  const source = marketSource(symbol);
  if (status === 404) return data.reason === 'no-bars' ? [unknown(source)] : [];
  if (status !== 200) return [barsError(source, data)];
  const origin = historyOrigin(headers);
  const last = Array.isArray(data.bars) ? data.bars.at(-1) : undefined;
  if (!last || data.symbol !== symbol || data.interval !== interval || !validBars(data.bars)) return [signal(source, 'unknown', origin)];
  const at = chartInstant(last.time, source === 'stocks' && interval !== '1D');
  if (!Number.isFinite(at) || at > now + CLOCK_SKEW) return [signal(source, 'unknown', origin)];
  // Older dates asked for by the user are not the age of the feed: only a range that ends in the closed session dates it.
  const current = !params.has('before') || new Date(last.time * 1000).toISOString().slice(0, 10) === data.session;
  const state = headers['x-eagle-history-cache'] === 'stale' ? 'stale'
    : data.complete === false || headers['x-eagle-history-complete'] === 'false' ? 'partial' : 'ok';
  return [signal(source, state, origin, current ? at : undefined)];
}

// A batch of closed daily values. Rows left out may be a failure or a session without a bar, so a market without any
// row stays unknown.
function quotes({ params, status, data, now }) {
  const groups = bySource((params.get('symbols') ?? '').split(','));
  if (status === 404) return [];
  if (status !== 200) {
    // It fails only when every symbol did, with the reason of the first one in order (batchQuotes.mjs).
    const first = [...groups.values()].flat().sort()[0];
    return [...groups].map(([source, symbols]) => symbols.includes(first) ? barsError(source, data) : unknown(source));
  }
  const rows = new Map();
  const requested = params.get('fields')?.split(',').filter(Boolean);
  for (const row of list(data.rows)) {
    const at = instantOf(row?.asOf);
    if (at === undefined || at > now || !isObject(row.values)) continue;
    const values = requested?.length ? requested.map(field => row.values[field]) : Object.values(row.values);
    const filled = values.filter(usableQuoteValue).length;
    if (filled) rows.set(row.symbol, { at, complete: filled === values.length });
  }
  return [...groups].map(([source, symbols]) => {
    const received = symbols.flatMap(symbol => rows.get(symbol) ?? []);
    if (!received.length) return unknown(source);
    const partial = received.length < symbols.length || received.some(row => !row.complete);
    return signal(source, partial ? 'partial' : 'ok', 'unknown', newest(received.map(row => row.at), now));
  });
}

function chartLive({ params, status, data, now }) {
  const groups = bySource((params.get('symbols') ?? '').split(','));
  if (status === 404) return [];
  const answered = status === 200 && isObject(data.symbols) && (data.session === null || validCalendarDate(data.session));
  if (!answered || (data.failedSymbols !== undefined && (!Array.isArray(data.failedSymbols) ||
      !data.failedSymbols.every(isText)))) return [...groups.keys()].map(unknown);
  const failed = new Set(data.failedSymbols);
  return [...groups].flatMap(([source, symbols]) => {
    const entries = symbols.filter(symbol => Object.hasOwn(data.symbols, symbol));
    // Outside the stock session there are no minutes to serve.
    const hasFailure = symbols.some(s => failed.has(s));
    if (source === 'stocks' && data.session === null && !entries.length && !hasFailure) return [];
    const wallClock = source === 'stocks';
    let fresh = 0, late = 0, unclear = 0;
    const times = [];
    for (const symbol of entries) {
      const entry = data.symbols[symbol];
      if (!isObject(entry) || !validCalendarDate(entry.session) || !validBars(entry.bars) || !Number.isFinite(entry.through) ||
        !entry.bars.length && !isBar(entry.provisional)) {
        unclear++;
        continue;
      }
      const last = entry.bars.at(-1);
      const at = last && chartInstant(last.time, wallClock);
      const through = chartInstant(entry.through, wallClock);
      if (!Number.isSafeInteger(through) || through > now + CLOCK_SKEW ||
          last && (!Number.isFinite(at) || at > now + CLOCK_SKEW)) {
        unclear++;
        continue;
      }
      // The service retains the last good bars when its refresh fails. A recent
      // query boundary is not proof of a successful refresh (or a new trade).
      if (failed.has(symbol) || now - through > LIVE_DELAY[source]) late++;
      else fresh++;
      if (last) times.push(at);
    }
    // While its session runs, a symbol is left out only when its first load failed (historyPilot.mjs, liveGet).
    const missing = symbols.length - entries.length;
    const state = fresh === symbols.length ? 'ok' : fresh ? 'partial' : late ? 'stale' :
      hasFailure || (missing && !unclear) ? 'error' : 'unknown';
    return [signal(source, state, state === 'error' ? 'upstream' : 'unknown', newest(times, now))];
  });
}

const validRow = row => isObject(row) && instantOf(row.date) !== undefined;

function metricInputs({ params, status, data, headers, now }) {
  const symbol = params.get('symbol');
  if (status === 404 || !symbol || params.has('universe') || isCryptoSymbol(historySymbolFor(symbol))) return [];
  const saved = status === 200 ? metricSources(data, headers['x-eagle-metric-sources'], now) : [];
  return ['fmp', 'short', 'sec'].map(source => {
    const entry = saved.find(s => s.source === source);
    return entry ? signal(source, entry.state, 'cache', entry.dataAt) : unknown(source);
  });
}

function news({ status, data, headers, now }) {
  if (status === 404) return [];
  // The remote service's failures read "Company news unavailable", whether or not it reached Alpaca.
  if (status !== 200) return [status === 502 && data.error === 'Alpaca News unavailable' ? signal('news', 'error', 'upstream') : unknown('news')];
  const items = list(data.items).filter(item => isText(item?.id) && isText(item.title) && instantOf(item.at) !== undefined);
  return [items.length ? feedSignal('news', data, newest(items.map(item => instantOf(item.at)), now), headers, now) : unknown('news')];
}

function assetNames({ status, data, headers }) {
  if (status === 404) return [];
  const named = status === 200 && isObject(data) && Object.entries(data).some(([ticker, name]) => historySymbolFor(ticker) && isText(name));
  return [named ? signal('assets', 'ok', httpOrigin(headers)) : unknown('assets')];
}

function marketClose({ status, data, headers, now }) {
  if (status === 404) return [];
  const at = instantOf(data.date);
  const valid = status === 200 && data.source === 'Massive' && at <= now && isObject(data.bars) &&
    Object.values(data.bars).some(bars => Array.isArray(bars) && isBar(bars.at(-1)) && bars.at(-1).date === data.date);
  // "Market close unavailable" is both Massive's failure and the remote service's.
  return [valid ? feedSignal('close', data, at, headers, now) : unknown('close')];
}

const FMP_FEEDS = {
  earnings: row => validRow(row) && isText(row.symbol),
  economic: row => Number.isFinite(row?.time) && isText(row.name),
  ratings: row => validRow(row) && list(row.rows).length > 0,
};
function fmpResearch({ params, status, data, headers, now }) {
  const feed = params.get('feed');
  if (status === 404 || !Object.hasOwn(FMP_FEEDS, feed ?? '')) return [];
  const source = researchSources[feed];
  if (status !== 200) {
    const code = /^fmp-http-(\d{3})$/.exec(data.reason ?? '');
    if (code) return [{...signal(source,'error','upstream'), code:Number(code[1])}];
    return [data.reason === 'fmp-unavailable' ? signal(source,'error','upstream') : unknown(source)];
  }
  const rows = data.source === 'FMP' ? list(data.data).filter(FMP_FEEDS[feed]) : [];
  if (!rows.length) return [unknown(source)];
  // The dates of a calendar are those of its events. Only the ratings date the data.
  const at = feed === 'ratings' ? newest(rows.map(row => instantOf(row.date)), now) : undefined;
  return [feedSignal(source, data, at, headers, now)];
}

const BANKS = [['fed', 'Federal Reserve'], ['ecb', 'ECB']];
const RESEARCH = {
  macro({ status, data, headers, now }) {
    if (status !== 200) return BANKS.map(([source]) => researchError(source, status, data));
    const items = list(data.items).filter(item => isText(item?.title) && instantOf(item.at) !== undefined);
    const loaded = list(data.sources);
    return BANKS.map(([source, name]) => {
      const own = items.filter(item => item.source === name);
      if (own.length) return feedSignal(source, data, newest(own.map(item => instantOf(item.at)), now), headers, now);
      // `sources` names the banks that loaded: with the other one there, this one failed.
      return items.length && loaded.length && !loaded.includes(name) ? signal(source, 'error', 'upstream') : unknown(source);
    });
  },
  bea({ status, data, headers, now }) {
    if (status !== 200) return [researchError('bea', status, data)];
    const valid = data.source === 'BEA schedule' && list(data.data).some(event => Number.isFinite(event?.time) && isText(event.name));
    return [valid ? feedSignal('bea', data, undefined, headers, now) : unknown('bea')];
  },
  aaii: answer => survey('aaii', answer, row => [row.bullish, row.neutral, row.bearish].every(isPercent)),
  'fear-greed': answer => survey('fear', answer, row => isPercent(row.score)),
};
const isPercent = value => Number.isFinite(value) && value >= 0 && value <= 100;
const researchError = (source, status, data) =>
  status === 502 && data.error === 'Research feed unavailable' ? signal(source, 'error', 'upstream') : unknown(source);
function survey(source, { status, data, headers, now }, valid) {
  if (status !== 200) return [researchError(source, status, data)];
  const at = newest(list(data.series).filter(row => validRow(row) && valid(row)).map(row => instantOf(row.date)), now);
  return [at === undefined ? unknown(source) : feedSignal(source, data, at, headers, now)];
}

function research(answer) {
  const feed = answer.params.get('feed') ?? '';
  return answer.status !== 404 && Object.hasOwn(RESEARCH, feed) ? RESEARCH[feed](answer) : [];
}

function cot({ params, status, data, headers, now }) {
  if (status === 404) return [];
  // The route also answers this when too many reports load at once, so the origin stays open.
  if (status !== 200) return [status === 502 && data.error === 'CFTC report unavailable' ? signal('cot', 'error') : unknown('cot')];
  if (!params.has('market')) {
    const valid = list(data.contracts).some(contract => isText(contract?.id) && isText(contract.name));
    return [valid ? feedSignal('cot', data, undefined, headers, now) : unknown('cot')];
  }
  const reports = data.id === params.get('market') ? list(data.reports) : [];
  const at = newest(reports.filter(row => validRow(row) && isObject(row.positions) && Object.keys(row.positions).length).map(row => instantOf(row.date)), now);
  return [at === undefined ? unknown('cot') : feedSignal('cot', data, at, headers, now)];
}

function dexTrades({ params, status, data, headers, now }) {
  if (status === 404) return [];
  // "DEX trades unavailable" is also the answer when Eagle's own request budget for the minute is used.
  if (status !== 200 || data.token !== params.get('token')) return [unknown('dex')];
  const times = params.get('kind') === 'volume'
    ? list(data.volume).filter(row => Number.isFinite(row?.volume) && row.volume >= 0).map(row => instantOf(row.at))
    : data.count > 0 && list(data.flow).length ? [instantOf(data.end)] : [];
  const at = newest(times, now);
  return [at === undefined ? unknown('dex') : feedSignal('dex', data, at, headers, now)];
}

const ROUTES = new Map([
  ['/api/chart-history', chartHistory],
  ['/api/chart-live', chartLive],
  ['/api/metric-inputs', metricInputs],
  ['/api/asset-names', assetNames],
  ['/api/news', news],
  ['/api/market-close', marketClose],
  ['/api/fmp-research', fmpResearch],
  ['/api/research', research],
  ['/api/cot', cot],
  ['/api/dex-trades', dexTrades],
]);

/** `headers`: a plain object with lower-case names. `now`: epoch milliseconds. Never throws on a malformed answer. */
export function classifyResponse(url, status, data, headers, now) {
  if (typeof url !== 'string') return [];
  const [path, query = ''] = url.split('#', 1)[0].split(/\?(.*)/s);
  const route = ROUTES.get(path);
  // A 4xx is the request's: signed out, refused, invalid or cancelled (499, or 0 in a browser). 404 is up to the route.
  if (!route || !(status === 200 || status === 404 || status >= 500 && status <= 599)) return [];
  return route({ params: new URLSearchParams(query), status, data: isObject(data) ? data : {}, headers: headers ?? {}, now });
}
