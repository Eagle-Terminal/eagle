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
// Chart times are New York wall-clock times written as UTC seconds, like the bars' `time`.
export const HISTORY_HEADERS = [
  'X-Eagle-History-Cache', 'X-Eagle-History-Symbol', 'X-Eagle-History-Interval', 'X-Eagle-History-Session',
  'X-Eagle-History-Complete', 'X-Eagle-History-Attempts', 'X-Eagle-History-Bars', 'X-Eagle-History-TTL',
  'X-Eagle-Alpaca-Requests', 'X-Eagle-Alpaca-Requests-Series', 'X-Eagle-Alpaca-Pages', 'Server-Timing',
];
import { MAX_RANGE_BARS } from './historyPilot.mjs';
import { isHistoryInterval, isHistorySeries, isHistorySymbol } from '../src/chart/historyUniverse.ts';

const RANGE = ['before', 'after', 'bars'];
const LATEST_CHART_TIME = 4_102_444_800; // 2100-01-01
const chartTime = value => value !== null && /^\d{1,10}$/.test(value) && Number(value) > 0 && Number(value) < LATEST_CHART_TIME ? Number(value) : undefined;
const json = (status, error) => ({ status, body: JSON.stringify({ error }), headers: {} });

/** Validates a history query and answers it from the pilot. Resolves to { status, body, headers }. */
export async function historyResponse(pilot, params) {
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
    query = { before, after, bars };
  }
  const startedAt = performance.now();
  try {
    const { state, entry, ttl } = query ? await pilot.range(symbol, interval, query) : await pilot.get(symbol, interval);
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
