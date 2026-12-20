import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_SYMBOLS, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { createHistoryPilot, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { historyResponse } from './historyRoute.mjs';
import { createHistoryProxy } from './historyProxy.mjs';

// A deterministic page contains up to 10,000 rows across symbols, in the
// requested sort order. Synthetic weekdays suffice for checking call cost.
const dates = [];
for (let time = Date.parse('2026-12-07'); dates.length < 1900; time -= 86_400_000) {
  const day = new Date(time);
  if ([0, 6].includes(day.getUTCDay())) continue;
  dates.unshift(new Date(newYorkInstant(day.toISOString().slice(0, 10), 0)).toISOString());
}
const names = HISTORY_SYMBOLS.filter(s => !isCryptoSymbol(s)).slice(0, 100);
const date = '2026-12-04';
const day = Date.parse(date) / 1000;
const long = ['price', 'sma200'];
const recent = { before: 4_102_444_800, bars: 1600 };
function fixture(t, { sqlite, ...overrides } = {}) {
  const store = sqlite ? openHistoryStore(':memory:') : undefined;
  const calls = [];
  const clock = { now: Date.parse('2026-12-06T16:00:00Z') };
  let scale = 1, gate;
  const pilot = createHistoryPilot({
    headers: {}, store, now: () => clock.now, liveIntervalMs: 0, ...overrides,
    fetch: async (url, { signal }) => {
      const q = url.searchParams, symbols = q.get('symbols').split(',');
      const entries = dates.filter(d => d >= q.get('start') && d <= q.get('end'));
      if (q.get('sort') === 'desc') entries.reverse();
      const offset = Number(q.get('page_token')), limit = Number(q.get('limit'));
      const total = entries.length * symbols.length;
      const end = Math.min(total, offset + limit);
      const bars = {};
      for (let index = offset; index < end; index++) {
        const symbol = symbols[Math.floor(index / entries.length)];
        const stamp = entries[index % entries.length];
        const c = (stamp.startsWith('2026-12-07') ? 150 : stamp.startsWith(date) ? 100 : 80) * scale;
        (bars[symbol] ??= []).push({ t: stamp, c, o: c, h: c + 1, l: c - 1, v: 300 });
      }
      calls.push({ symbols, count: end - offset, sort: q.get('sort'), signal });
      if (gate) {
        const { started, release } = gate;
        gate = undefined;
        started.resolve();
        await release.promise;
      }
      signal.throwIfAborted();
      return Response.json({ bars, next_page_token: end < total ? String(end) : null });
    },
  });
  t.after(() => { pilot.close(); store?.close(); });
  return { pilot, calls, clock, store, split() { scale = 0.5; }, pause() {
    gate = { started: Promise.withResolvers(), release: Promise.withResolvers() };
    return { started: gate.started.promise, release: gate.release.resolve };
  } };
}

for (const sqlite of [false, true]) {
  const mode = sqlite ? 'SQLite' : 'memory';
  test(mode + ': head or detailed metric range in flight satisfies a concurrent quote without a second load', async t => {
    const { pilot, calls, pause } = fixture(t, { sqlite });
    const first = pause();
    const chart = pilot.get('AAPL', '1D');
    await first.started;
    const batch = pilot.quotes(['AAPL', 'MSFT'], long);
    await new Promise(resolve => setImmediate(resolve));
    first.release();
    const [, { rows }] = await Promise.all([chart, batch]);
    assert.deepEqual(rows.map(row => row.symbol), ['AAPL', 'MSFT']);
    assert.deepEqual(calls.map(call => call.symbols), [['AAPL'], ['MSFT']]);
    await Promise.all([pilot.range('NVDA', '1D', recent), pilot.quotes(['NVDA'], long)]);
    assert.equal(calls.length, 3);
    await pilot.quotes(['NVDA'], ['sma50']);
    assert.equal(calls.length, 3);
  });

  test(mode + ': a chart joining a dispatched batch asks only for its prefix and five verification bars', async t => {
    const { pilot, calls, pause, store } = fixture(t, { sqlite });
    const first = pause();
    const quote = pilot.quotes(['AAPL'], long);
    await first.started;
    const chart = pilot.get('AAPL', '1D');
    first.release();
    const [, { entry }] = await Promise.all([quote, chart]);
    assert.equal(entry.bars, 750);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].count + calls[1].count, 755);
    if (sqlite) assert.equal(store.head(seriesKey('AAPL', '1D'), 1000).bars.length, 750);
    await pilot.quotes(['MSFT'], ['rsi14']);
    if (sqlite) assert.equal(store.info(seriesKey('MSFT', '1D')), undefined, 'a scan alone never writes the chart store');
    assert.equal((await pilot.get('MSFT', '1D')).entry.bars, 750);
    assert.equal(calls.length, 3, 'a full daily window does not need another page');
  });
}

test('overlapping requests share rows and fields, keep projections private and never exceed the batch size', async t => {
  const { pilot, calls } = fixture(t);
  const [a, b] = await Promise.all([
    pilot.quotes(['AAPL', 'MSFT'], long), pilot.quotes(['MSFT', 'NVDA'], [...long, 'volume']),
  ]);
  assert.deepEqual(calls.map(c => c.symbols), [['AAPL', 'MSFT', 'NVDA']]);
  assert.deepEqual(Object.keys(a.rows[1].values), long);
  assert.equal(b.rows[0].values.volume, 300);
  const before = calls.length;
  await Promise.all([pilot.quotes(names, long), pilot.quotes(names, [...long, 'volume'])]);
  assert.equal(calls.length - before, 3);
  await pilot.quotes(names, ['sma50', 'changePct']);
  assert.equal(calls.length - before, 3);
  assert.ok(calls.every(call => call.symbols.length <= 100));
  assert.equal(pilot.stats().cache.series, 0);
});

test('one deep field does not cause a 100-symbol price list to load years of candles', async t => {
  const { pilot, calls } = fixture(t);
  await Promise.all([pilot.quotes(names, ['price']), pilot.quotes([names[0]], ['rsi14'])]);
  assert.equal(calls.length, 2);
  assert.equal(calls.find(call => call.symbols.length === 99).count, 99);
  assert.ok(calls.find(call => call.symbols.length === 1).count >= 750);
});

test('a late deeper request extends a short window and the buffer has an independent byte limit', async t => {
  const { pilot, calls, pause } = fixture(t, { maxQuoteBytes: 300 * 48 });
  const first = pause();
  const brief = pilot.quotes(['AAPL'], ['sma50']);
  await first.started;
  const deep = pilot.quotes(['AAPL'], long);
  first.release();
  const [, result] = await Promise.all([brief, deep]);
  assert.equal(result.rows[0].values.sma200, 80.1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].count + calls[1].count, 250);
  await pilot.quotes(['MSFT'], long);
  assert.equal(pilot.stats().quoteWindows.series, 1);
  assert.ok(pilot.stats().quoteWindows.bytes <= 300 * 48);
  await pilot.quotes(['AAPL'], long);
  assert.equal(calls.length, 3, 'computed values survive eviction of their source window');
  await pilot.quotes(['AAPL'], ['volume']);
  assert.equal(calls[3].count, 1);
});

test('a price-only window replaced by a corrected native head does not leave old columns behind', async t => {
  const { pilot, calls, split } = fixture(t);
  assert.equal((await pilot.quotes(['AAPL'], ['price'])).rows[0].values.price, 100);
  split();
  await pilot.get('AAPL', '1D');
  assert.equal((await pilot.quotes(['AAPL'], ['price'])).rows[0].values.price, 50);
  assert.equal(calls.length, 2);
});

test('a larger daily range joins a concurrent native head with a checked overlap in memory', async t => {
  const { pilot, calls } = fixture(t);
  await Promise.all([pilot.get('AAPL', '1D'), pilot.range('AAPL', '1D', recent)]);
  assert.deepEqual(calls.map(call => call.count), [750, 855]);
});

test('a changed overlap forces a clean reload before combining columns', async t => {
  const { pilot, calls, split } = fixture(t);
  await pilot.quotes(['AAPL'], ['price', 'sma50']);
  split();
  const result = await pilot.quotes(['AAPL'], long);
  assert.deepEqual(result.rows[0].values, { price: 50, sma200: 40.05 });
  assert.equal(calls.length, 3);
  assert.equal((await pilot.quotes(['AAPL'], ['sma50'])).rows[0].values.sma50, 40.2);
  assert.equal(calls.length, 3);
});

test('SQLite resets invalidate values, windows and responses already in flight', async t => {
  const { pilot, store, pause, split } = fixture(t, { sqlite: true, initialBars: { '1D': 2 } });
  await pilot.get('AAPL', '1D');
  assert.equal((await pilot.quotes(['AAPL'], ['price'])).rows[0].values.price, 100);
  const first = pause();
  const old = pilot.quotes(['AAPL'], long);
  await first.started;
  split();
  await pilot.range('AAPL', '1D', { before: day - 86400, bars: 2 });
  assert.equal(store.revision(seriesKey('AAPL', '1D')), 1);
  await pilot.get('AAPL', '1D');
  first.release();
  assert.equal((await old).rows[0].values.price, 50);
  const result = await pilot.quotes(['AAPL'], ['price', 'open', 'previousClose', 'change']);
  assert.deepEqual(result.rows, [{ symbol: 'AAPL', asOf: date, revision: 1,
    values: { price: 50, open: 50, previousClose: 40, change: 10 } }]);
});

test('a late previous session cannot replace the new projection or daily window', async t => {
  const { pilot, calls, clock, pause } = fixture(t);
  clock.now = Date.parse('2026-12-08T01:29:59Z');
  const first = pause();
  const previous = pilot.quotes(['AAPL'], ['price']);
  await first.started;
  clock.now += 1000;
  assert.equal((await pilot.quotes(['AAPL'], ['price'])).rows[0].values.price, 150);
  first.release();
  assert.equal((await previous).ttl, 0);
  assert.deepEqual((await pilot.quotes(['AAPL'], ['price', 'volume'])).rows[0].values, { price: 150, volume: 300 });
  assert.equal(calls.length, 2);
});

test('only the last consumer withdraws a batch, and an abandoned request never enters the queue', async t => {
  const { pilot, calls, pause } = fixture(t);
  const signal = AbortSignal.abort();
  const params = new URLSearchParams({ interval: '1D', symbols: 'AAPL', fields: 'price' });
  await historyResponse(pilot, params, signal);
  assert.equal(calls.length, 0);
  const a = new AbortController(), b = new AbortController();
  const first = pause();
  const joined = Promise.allSettled([pilot.quotes(['AAPL'], long, a.signal), pilot.quotes(['AAPL'], long, b.signal)]);
  await first.started;
  a.abort();
  assert.equal(calls[0].signal.aborted, false);
  b.abort();
  assert.equal(calls[0].signal.aborted, true);
  first.release();
  assert.ok((await joined).every(result => result.status === 'rejected'));
  await pilot.quotes(['AAPL'], long);
  assert.equal(calls.length, 2);
});

test('the public proxy preserves a remote invalid-column 400 without exposing upstream details', async () => {
  const route = createHistoryProxy({ base: 'https://history.example', token: 't'.repeat(64),
    fetch: async () => new Response('private response', { status: 400 }) });
  let status, data;
  await route({ method: 'GET', headers: {}, url: '/?symbols=AAPL&interval=1D&fields=PRICE' }, {
    writeHead(code) { status = code; }, end(body) { data = body; },
  });
  assert.equal(status, 400);
  assert.deepEqual(JSON.parse(data), { error: 'Invalid quote batch' });
});
