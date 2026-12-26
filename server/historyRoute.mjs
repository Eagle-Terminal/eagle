// GET /api/chart-history?symbol=NVDA&interval=1D, shared by the history service and the local dev-server mode.
//
// The response holds the newest bars of one series up to the latest closed session:
//   { symbol, interval, session, complete, bars: [{ time, open, high, low, close, volume }] }
// The amount is fixed per interval (HISTORY_INITIAL_BARS, provisional) and the answer is cached per series and session.
//
// Closed daily projections use ?symbols=AAPL,MSFT&interval=1D&fields=price,sma50.
// X-Eagle-History-TTL applies to the returned rows. A partial response also carries
// X-Eagle-History-Retry in milliseconds for the omitted symbols only.
//
// `headBars` (1m, 5m and 30m only, above the default, at most MAX_RANGE_BARS): a larger head for a saved view.
//
// Ranges, for what the browser cache lacks: ?symbol=&interval=&before=&bars=[&after=]
// - `before` (chart time, exclusive): the bars end before it. A historical view asks for its dates directly.
// - `bars` (1 to MAX_RANGE_BARS): at most this many, the newest first; the visible bars plus the indicators' warm-up.
// - `after` (chart time, exclusive, optional): fills a gap up to bars the browser already holds.
// The answer adds `coveredUntil` (no bar is missing before it) and `reachedStart` (no older bar in the window).
// With a store, every answer also carries `revision`: it changes when a new split adjustment replaced the stored bars,
// and the browser never joins bars of different revisions.
// - `priority=background` (optional): a prefetch the chart does not show yet; it waits behind the open charts.
// - `source=stored` (optional): only the bars already in SQLite, contiguous below `before`; never calls Alpaca.
// Chart times are New York wall-clock times written as UTC seconds, like the bars' `time`.
//
// A series with no bars at all in its window answers 404 { error, reason: "no-bars" }: the chart tells "no bars" apart
// from a failure, which answers 502 { error, reason } with a short code of what failed (alpaca-http-429, timeout...).
//
// GET /api/chart-live?symbols=SPY,ZTS[&after=] — the session in progress, refreshed once a minute on the service for
// the symbols charts keep asking for (src/chart/intraday.ts): { session, symbols: { [symbol]: { bars, provisional,
// through } } }. `bars` are 1m bars newer than `after`; `provisional` is the session's daily bar so far.
//
// POST /api/chart-notice — a chart's notice, kept in SQLite (noticeResponse); GET /stats/notices reads them.
import { quoteParams } from '../src/eagle/quoteSpec.ts';
import { MAX_RANGE_BARS } from './historyPilot.mjs';
import { headBarsQuery } from './historyRelay.mjs';
import { historyIntervalOf, historySymbolFor, historyTimeframesFor, isHistoryInterval, isHistorySeries, isHistorySymbol } from '../src/chart/historyUniverse.ts';

const RANGE = ['before', 'after', 'bars'];
export const MAX_LIVE_SYMBOLS = 40;
const LATEST_CHART_TIME = 4_102_444_800; // 2100-01-01
const chartTime = value => value !== null && /^\d{1,10}$/.test(value) && Number(value) > 0 && Number(value) < LATEST_CHART_TIME ? Number(value) : undefined;
const json = (status, error) => ({ status, body: JSON.stringify({ error }), headers: {} });
// A series with no bar in its window is asked for again after this long.
const NO_BARS_TTL_MS = 10 * 60_000;

/** A short code of what made a history query fail, for the chart's notice; never the error's own text. */
export function failureReason(error) {
  const status = /^Alpaca HTTP (\d{3})$/.exec(error?.message ?? '')?.[1];
  if (status) return `alpaca-http-${status}`;
  if (error?.name === 'TimeoutError' || /timed? ?out/i.test(error?.message ?? '')) return 'timeout';
  if (/page limit/.test(error?.message ?? '')) return 'page-limit';
  if (/Invalid chart history/.test(error?.message ?? '')) return 'invalid-response';
  if (/adjustment keeps changing/.test(error?.message ?? '')) return 'adjustment';
  return 'unavailable';
}

/** Validates a history query and answers it from the pilot. Resolves to { status, body, headers }. */
/** `signal`: the browser went away; a range nobody else waits for is withdrawn. */
export async function historyResponse(pilot, params, signal) {
  const headBars = headBarsQuery(params);
  if (headBars === null) return json(400, 'Invalid headBars');
  if (params.has('symbols')) {
    const query = quoteParams(params);
    if (!query || !query.symbols.every(isHistorySymbol)) return json(400, 'Invalid quote batch');
    try {
      const { rows, ttl, retry } = await pilot.quotes(query.symbols, query.fields, signal);
      const headers = { 'X-Eagle-History-TTL': String(ttl) };
      if (retry !== undefined) headers['X-Eagle-History-Retry'] = String(retry);
      return { status: 200, body: JSON.stringify({ rows }), headers };
    } catch (error) {
      if (error?.message === 'Unsupported quote columns') return json(400, error.message);
      return { status: 502, body: JSON.stringify({ error: 'Quotes unavailable', reason: failureReason(error) }), headers: {} };
    }
  }
  const symbol = params.get('symbol');
  const interval = params.get('interval');
  if (!isHistorySymbol(symbol)) return json(400, 'Unsupported symbol');
  if (!isHistorySeries(symbol, interval)) return json(400, 'Unsupported interval');
  if (params.has('from') || params.has('to')) return json(400, 'Use before, bars and after for ranges');
  let query;
  if (RANGE.some(name => params.has(name))) {
    const before = chartTime(params.get('before'));
    const after = params.has('after') ? chartTime(params.get('after')) : undefined;
    const bars = Number(params.get('bars'));
    if (before === undefined || params.has('after') && (after === undefined || after >= before) ||
      !/^\d+$/.test(params.get('bars') ?? '') || bars < 1 || bars > MAX_RANGE_BARS) return json(400, 'Invalid range');
    if (params.has('priority') && params.get('priority') !== 'background') return json(400, 'Invalid priority');
    if (params.has('source') && params.get('source') !== 'stored') return json(400, 'Invalid source');
    query = { before, after, bars, background: params.get('priority') === 'background', stored: params.get('source') === 'stored' };
  }
  const startedAt = performance.now();
  try {
    const { state, entry, ttl } = query ? await pilot.range(symbol, interval, { ...query, signal }) : await pilot.get(symbol, interval, headBars);
    const calls = pilot.upstreamCalls(symbol, interval);
    const timing = [`cache;desc="${state}"`, `total;dur=${(performance.now() - startedAt).toFixed(1)}`];
    if (state === 'miss' || state === 'joined' || state === 'range') timing.push(`alpaca;dur=${entry.upstreamMs.toFixed(1)}`);
    if (state !== 'hit' && entry.storeMs !== undefined) timing.push(`sqlite;dur=${entry.storeMs.toFixed(2)}`);
    // Time spent waiting for a place among the Alpaca requests, or for another request's fetch of the same series.
    if (state !== 'hit' && entry.queueMs) timing.push(`queue;dur=${entry.queueMs.toFixed(1)}`);
    return {
      status: 200,
      body: entry.json,
      headers: {
        'X-Eagle-History-Cache': state,
        'X-Eagle-History-Symbol': symbol,
        'X-Eagle-History-Interval': interval,
        'X-Eagle-History-Session': entry.session,
        'X-Eagle-History-Complete': String(entry.complete),
        'X-Eagle-History-Attempts': String(entry.attempts),
        'X-Eagle-History-Bars': String(entry.bars),
        'X-Eagle-History-TTL': String(ttl),
        'X-Eagle-Alpaca-Requests': String(calls.total),
        'X-Eagle-Alpaca-Requests-Series': String(calls.series),
        'X-Eagle-Alpaca-Pages': String(entry.pages),
        'Server-Timing': timing.join(', '),
      },
    };
  } catch (error) {
    if (error?.message === 'Missing chart history') {
      return { status: 404, body: JSON.stringify({ error: 'No chart history', reason: 'no-bars' }), headers: { 'X-Eagle-History-TTL': String(NO_BARS_TTL_MS) } };
    }
    return { status: 502, body: JSON.stringify({ error: 'Chart history unavailable', reason: failureReason(error) }), headers: {} };
  }
}

export const MAX_NOTICE_BYTES = 2048;
const NOTICE_TEXT = /^[A-Za-z0-9 .:+\-]{1,80}$/;
/**
 * POST /api/chart-notice: { kind, ticker, symbol, timeframe, session, base, range, reason } from a chart. `kind` is
 * "empty" (an opening ended without bars) or "failure" (a history query failed). The symbol must be the history
 * symbol of the ticker (BF-B → BF.B) and the base the stored series of the timeframe. Answers 202 with the count of
 * the notice's row, 400 when invalid and 404 without SQLite.
 */
export function noticeResponse(store, body) {
  if (!store) return json(404, 'No history store');
  let notice;
  try { notice = JSON.parse(body); } catch { return json(400, 'Invalid notice'); }
  const { kind, ticker, symbol, timeframe, session, base, range, reason } = notice ?? {};
  const valid = (kind === 'empty' || kind === 'failure') && typeof ticker === 'string' && /^[A-Z0-9.-]{1,16}$/.test(ticker) &&
    isHistorySymbol(symbol) && historySymbolFor(ticker) === symbol && historyTimeframesFor(symbol).includes(timeframe) &&
    (session === 'regular' || session === 'extended' || session === 'continuous') && base === historyIntervalOf(timeframe) &&
    typeof range === 'string' && NOTICE_TEXT.test(range) && typeof reason === 'string' && NOTICE_TEXT.test(reason);
  if (!valid) return json(400, 'Invalid notice');
  const { count } = store.note({ kind, ticker, symbol, timeframe, session, base, range, reason });
  return { status: 202, body: JSON.stringify({ ok: true, count }), headers: {} };
}

/**
 * GET /stats/notices[?kind=empty|failure][&symbol=][&limit=], behind the same token as /stats: the chart notices seen
 * most recently first, { notices: [{ kind, ticker, symbol, timeframe, session, base, range, reason, count, first,
 * last }], rows, maxRows, windowMinutes }.
 */
export function noticesResponse(store, params) {
  if (!store) return json(404, 'No history store');
  const kind = params.get('kind');
  const symbol = params.get('symbol');
  const limit = Number(params.get('limit') ?? 100);
  if (kind !== null && kind !== 'empty' && kind !== 'failure') return json(400, 'Invalid kind');
  if (symbol !== null && !isHistorySymbol(symbol)) return json(400, 'Unsupported symbol');
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return json(400, 'Invalid limit');
  return { status: 200, body: JSON.stringify({ notices: store.notices({ limit, kind, symbol }), ...store.noticeSettings() }), headers: {} };
}

/**
 * GET /stats/bars?symbol=[&interval=], behind the same token as /stats: the bars stored in SQLite per asset and
 * interval, with the first and last bar. It counts the stored rows of one symbol on each call, so /stats leaves it out
 * and the symbol is required: no call reads every series.
 */
export function storedBarsResponse(pilot, params) {
  const symbol = params.get('symbol');
  const interval = params.get('interval') ?? undefined;
  if (symbol === null) return json(400, 'Missing symbol');
  if (!isHistorySymbol(symbol)) return json(400, 'Unsupported symbol');
  if (interval !== undefined && !isHistoryInterval(interval)) return json(400, 'Unsupported interval');
  const startedAt = performance.now();
  const series = pilot.storedBars(symbol, interval);
  if (!series) return json(404, 'No history store');
  return { status: 200, body: JSON.stringify({ series, ms: +(performance.now() - startedAt).toFixed(1) }), headers: {} };
}

/** Validates a live query and answers it from the pilot. */
export async function historyLiveResponse(pilot, params) {
  const symbols = [...new Set((params.get('symbols') ?? '').split(',').filter(Boolean))];
  if (!symbols.length || symbols.length > MAX_LIVE_SYMBOLS || !symbols.every(isHistorySymbol)) return json(400, 'Unsupported symbols');
  const after = params.has('after') ? chartTime(params.get('after')) : undefined;
  if (params.has('after') && after === undefined) return json(400, 'Invalid after');
  try {
    const startedAt = performance.now();
    let answer = await pilot.live(symbols, after);
    // With the stocks closed, the service's clock tells the pages how long they need not ask for them.
    const nextSessionInMs = answer.session === null ? pilot.nextLiveSessionIn?.() : undefined;
    if (nextSessionInMs) answer = { ...answer, nextSessionInMs };
    const fresh = pilot.liveProof?.(Object.keys(answer.symbols));
    return { status: 200, body: JSON.stringify(answer), headers: { ...(fresh ? {'X-Eagle-Live-Proof':fresh} : {}), 'Server-Timing': `total;dur=${(performance.now() - startedAt).toFixed(1)}`,
      'X-Eagle-Alpaca-Requests': String(pilot.upstreamCalls(symbols[0], '1m').total) } };
  } catch {
    return json(502, 'Chart history unavailable');
  }
}
