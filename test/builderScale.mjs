// Opt-in local load test. Run in its own Node process because it extends the
// in-memory catalog before the SDK is imported. No HTTP, files or credentials.
// node --import ./test/register-tsx.mjs test/builderScale.mjs [--full]
import assert from 'node:assert/strict';
import './historyPilotEnv.mjs';
import { HISTORY_CATALOG } from '../src/chart/historyCatalog.ts';

const symbols = Array.from({length: 5000}, (_, i) => 'ZT' + String(i).padStart(5, '0'));
HISTORY_CATALOG.push(...symbols);
const { createSDKBridge } = await import('../src/eagle/sdk.ts');
const { quoteBudget } = await import('../src/eagle/quoteSpec.ts');
const { loadPanelQuotes } = await import('../src/builder/usePanelQuotes.ts');
const { createHistoryPilot } = await import('../server/historyPilot.mjs');
const { historyResponse } = await import('../server/historyRoute.mjs');
const { exchangeChartTime } = await import('../server/chartTime.mjs');
const { usRegularClose } = await import('../src/dashboard/marketSessions.ts');

const full = process.argv.includes('--full');
const day = 86400000;
const started = Date.now();
const now = () => Date.parse('2027-11-14T15:00:00Z') + Date.now() - started;
let active = 0, peak = 0, requests = 0, pages = 0, bars = 0, bytes = 0;
const sizes = new Map(), calendars = new Map();

// Honor the provider's 10,000-bar pages, wall-clock dates, and ordering.
// Outside the test calendar use Monday-Friday, without inventing holidays.
function sessionBars(start, end) {
  const key = start + '/' + end;
  if (calendars.has(key)) return calendars.get(key);
  const rows = [];
  for (let ms = Math.floor(start / day) * day; ms <= end; ms += day) {
    const date = new Date(ms);
    const close = usRegularClose(date.toISOString().slice(0, 10));
    if (close === null || (close === undefined && [0,6].includes(date.getUTCDay()))) continue;
    const noon = ms / 1000 + 43200;
    const stamp = ms + (noon - exchangeChartTime(noon)) * 1000;
    if (stamp >= start && stamp <= end) rows.push({ t: new Date(stamp).toISOString(), value: ms / day % 7 + 100 });
  }
  calendars.set(key, rows);
  return rows;
}

const service = createHistoryPilot({
  headers: {}, now, liveIntervalMs: 0,
  fetch: async url => {
    const p = new URL(url).searchParams;
    assert.equal(p.get('timeframe'), '1Day');
    const group = p.get('symbols').split(',');
    const days = sessionBars(Date.parse(p.get('start')), Date.parse(p.get('end')));
    const offset = Number(p.get('page_token') ?? 0);
    const total = days.length * group.length;
    const stop = Math.min(total, offset + Number(p.get('limit')));
    const data = {};
    if (!offset) sizes.set(days.length, (sizes.get(days.length) ?? 0) + group.length);
    for (let i = offset; i < stop; i++) {
      const symbol = group[Math.floor(i / days.length)];
      const { t, value } = days[p.get('sort') === 'desc' ? days.length - 1 - i % days.length : i % days.length];
      const c = value + Number(symbol.slice(2));
      (data[symbol] ??= []).push({ t, o: c, h: c+1, l: c-1, c, v: 500 });
    }
    pages++;
    bars += stop - offset;
    return Response.json({ bars: data, next_page_token: stop < total ? String(stop) : null });
  },
});
globalThis.fetch = async (path, { signal }) => {
  const url = new URL(path, 'http://localhost');
  assert.equal(url.pathname, '/api/chart-history');
  requests++;
  peak = Math.max(peak, ++active);
  try {
    const r = await historyResponse(service, url.searchParams, signal);
    assert.equal(r.status, 200);
    bytes += Buffer.byteLength(r.body);
    return new Response(r.body, { status: r.status, headers: r.headers });
  } finally { active--; }
};

function panel(data) {
  const budget = quoteBudget();
  const api = createSDKBridge({ symbol:'', source:'local', period:'D', bars:[] }, undefined,
    () => assert.fail('Unexpected per-ticker request'), { data, request: budget.add });
  api.reset();
  function read(list, fields, options = {}) {
    const reply = JSON.parse(api.request(JSON.stringify(['quotes', list, { fields, ...options }])));
    assert.equal(reply.error, undefined);
    return reply.result;
  }
  if (full) read(symbols, ['price','sma50','sma200','rsi14']);
  else {
    read(symbols, ['price']);
    read([symbols[0]], ['sma200','rsi14']);
  }
  return { demand: budget.current(), read };
}

// The service's quota timer is unref'ed for normal shutdown. Keep this CLI
// alive across minute boundaries. No override to its rate or concurrency.
const keepAlive = setInterval(() => {}, 30000);
try {
  const a = panel(), b = panel();
  const start = performance.now();
  const loading = Promise.all([loadPanelQuotes(a.demand), loadPanelQuotes(b.demand)]);
  if (full) {
    const chart = await service.get(symbols[0], '1D');
    assert.equal(chart.entry.bars, 750);
    assert.equal(chart.entry.complete, true);
  }
  const snapshots = await loading;
  const coldMs = performance.now() - start;
  const initial = requests;
  for (const {data, missing} of snapshots) {
    assert.equal(missing.length, 0);
    assert.equal(data.rows.length, symbols.length);
    const { read } = panel(data);
    const ranked = read(symbols, ['symbol','price'], {sort:'price', order:'desc', filters:{price:{gt:2600}}, limit:2});
    assert.equal(ranked.total, 2500);
    assert.equal(ranked.rows[0].symbol, symbols.at(-1));
    assert.equal(ranked.rows[0].price, 5100);
    assert.equal(ranked.coverage.status, 'complete');
    for (const { symbol, values } of data.rows) {
      assert.equal(values.price, 101 + Number(symbol.slice(2)));
      if (full || symbol === symbols[0]) {
        assert.ok(Number.isFinite(values.sma200) && Number.isFinite(values.rsi14));
        if (full) assert.ok(Number.isFinite(values.sma50));
      } else assert.deepEqual(Object.keys(values), ['price']);
    }
  }
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const time = performance.now();
    const held = await loadPanelQuotes(a.demand);
    samples.push(performance.now()-time);
    assert.equal(held.data.rows.length, symbols.length);
  }
  const subset = await loadPanelQuotes({ symbols, fields:['price'], directory:false });
  assert.equal(subset.data.rows.length, symbols.length);
  await loadPanelQuotes(a.demand);
  const values = snapshots[0].data.rows.reduce((n,r) => n + Object.keys(r.values).length, 0);
  console.log({ full, rowsPerPanel: snapshots[0].data.rows.length, values, missing: snapshots[0].missing.length,
    peak, requests: initial, extraRequests: requests-initial, pages, bars, sizes, bytes, coldMs,
    medianCachedMs: samples.sort((a,b) => a-b)[2] });
  assert.equal(values, full ? 20000 : 5002);
  assert.equal(initial, full ? 50 : 51);
  assert.equal(requests, initial);
  assert.ok(peak <= 3);
  assert.equal(pages, service.stats().upstreamCalls);
  if (!full) assert.equal(sizes.get(1), 4999);
} finally {
  clearInterval(keepAlive);
  service.close();
}
