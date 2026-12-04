// GET /api/chart-history?symbol=NVDA&interval=1D, shared by the history service and the local dev-server mode.
//
// The response holds the newest bars of one series up to the latest closed session:
//   { symbol, interval, session, complete, bars: [{ time, open, high, low, close, volume }] }
// The amount is fixed per interval for now (HISTORY_INITIAL_BARS, provisional).
//
// Reserved for the next rounds, refused with 400 until then:
// - `bars`: the amount computed from the visible range and the indicators' warm-up.
// - `from` and `to` (YYYY-MM-DD): a historical view asks for a date range directly, without the bars that follow it.
export const HISTORY_HEADERS = [
  'X-Eagle-History-Cache', 'X-Eagle-History-Symbol', 'X-Eagle-History-Interval', 'X-Eagle-History-Session',
  'X-Eagle-History-Complete', 'X-Eagle-History-Attempts', 'X-Eagle-History-Bars', 'X-Eagle-History-TTL',
  'X-Eagle-Alpaca-Requests', 'X-Eagle-Alpaca-Requests-Series', 'X-Eagle-Alpaca-Pages', 'Server-Timing',
];
const RESERVED = ['bars', 'from', 'to'];
const json = (status, error) => ({ status, body: JSON.stringify({ error }), headers: {} });

/** Validates a history query and answers it from the pilot. Resolves to { status, body, headers }. */
export async function historyResponse(pilot, params) {
  const symbol = params.get('symbol');
  const interval = params.get('interval');
  if (!pilot.symbols.includes(symbol)) return json(400, 'Unsupported symbol');
  if (!pilot.intervals.includes(interval)) return json(400, 'Unsupported interval');
  if (RESERVED.some(name => params.has(name))) return json(400, 'Custom ranges are not available yet');
  const startedAt = performance.now();
  try {
    const { state, entry, ttl } = await pilot.get(symbol, interval);
    const calls = pilot.upstreamCalls(symbol, interval);
    const timing = [`cache;desc="${state}"`, `total;dur=${(performance.now() - startedAt).toFixed(1)}`];
    if (state === 'miss' || state === 'joined') timing.push(`alpaca;dur=${entry.upstreamMs.toFixed(1)}`);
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
