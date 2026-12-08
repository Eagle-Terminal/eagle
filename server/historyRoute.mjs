// GET /api/chart-history?symbol=NVDA&interval=1D, shared by the history service and the local dev-server mode.
//
// The response holds the newest bars of one series up to the latest closed session:
//   { symbol, interval, session, complete, bars: [{ time, open, high, low, close, volume }] }
// The amount is fixed per interval (HISTORY_INITIAL_BARS, provisional) and the answer is cached per series and session.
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
// GET /api/chart-live?symbols=SPY,ZTS[&after=] — the session in progress, refreshed once a minute on the service for
// the symbols charts keep asking for (src/chart/intraday.ts): { session, symbols: { [symbol]: { bars, provisional,
// through } } }. `bars` are 1m bars newer than `after`; `provisional` is the session's daily bar so far.
export const HISTORY_HEADERS = [
  'X-Eagle-History-Cache', 'X-Eagle-History-Symbol', 'X-Eagle-History-Interval', 'X-Eagle-History-Session',
  'X-Eagle-History-Complete', 'X-Eagle-History-Attempts', 'X-Eagle-History-Bars', 'X-Eagle-History-TTL',
  'X-Eagle-Alpaca-Requests', 'X-Eagle-Alpaca-Requests-Series', 'X-Eagle-Alpaca-Pages', 'Server-Timing',
];
import { MAX_RANGE_BARS } from './historyPilot.mjs';
import { isHistoryInterval, isHistorySeries, isHistorySymbol } from '../src/chart/historyUniverse.ts';

const RANGE = ['before', 'after', 'bars'];
export const MAX_LIVE_SYMBOLS = 40;
const LATEST_CHART_TIME = 4_102_444_800; // 2100-01-01
const chartTime = value => value !== null && /^\d{1,10}$/.test(value) && Number(value) > 0 && Number(value) < LATEST_CHART_TIME ? Number(value) : undefined;
const json = (status, error) => ({ status, body: JSON.stringify({ error }), headers: {} });

/** Validates a history query and answers it from the pilot. Resolves to { status, body, headers }. */
/** `signal`: the browser went away; a range nobody else waits for is withdrawn. */
export async function historyResponse(pilot, params, signal) {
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
    const { state, entry, ttl } = query ? await pilot.range(symbol, interval, { ...query, signal }) : await pilot.get(symbol, interval);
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
  } catch {
    return json(502, 'Chart history unavailable');
  }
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
    const answer = await pilot.live(symbols, after);
    return { status: 200, body: JSON.stringify(answer), headers: { 'Server-Timing': `total;dur=${(performance.now() - startedAt).toFixed(1)}`,
      'X-Eagle-Alpaca-Requests': String(pilot.upstreamCalls(symbols[0], '1m').total) } };
  } catch {
    return json(502, 'Chart history unavailable');
  }
}
