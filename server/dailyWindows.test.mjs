import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_SYMBOLS, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { projectBatchMetrics } from '../src/eagle/batchMetrics.ts';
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
    if (sqlite) assert.equal(store.info(seriesKey('MSFT', '1D')).complete, 1, 'a completed batch can seed the chart store');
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

// Synthetic sparse daily histories, including symbols with long gaps and
// short listings. Both services see exactly the same data in opposite orders.
function sparseMarket(t, { sqlite = true, failPrefix = false } = {}) {
  const store = sqlite ? openHistoryStore(':memory:') : undefined;
  const universe = ['MSGR', 'DRAM', 'PS', 'AAPL', 'IRDM'];
  const source = {
    MSGR: dates.slice(0, 360).concat(dates.slice(-22, -1)),
    DRAM: dates.slice(0, 500).concat(dates.slice(-54, -1)),
    PS: dates.slice(0, 900).concat(dates.slice(-15, -1)),
    AAPL: dates.slice(0, -1),
    IRDM: dates.slice(0, -3),
  };
  const calls = [];
  const pilots = [];
  function start() {
    const pilot = createHistoryPilot({
      store, headers: {}, now: () => Date.parse('2026-12-06T16:00:00Z'), liveIntervalMs: 0,
      fetch: async url => {
        const q = url.searchParams, symbols = q.get('symbols').split(',');
        const desc = q.get('sort') === 'desc';
        const prefix = q.get('start').startsWith('2015') && !desc;
        calls.push({ symbols, desc, prefix, end: q.get('end') });
        if (failPrefix === 'malformed' && prefix) return Response.json({ next_page_token: null });
        if (failPrefix === 'missingHead' && prefix) return Response.json({ bars: {} });
        if (failPrefix && prefix) return new Response('', { status: 503 });
        const all = symbols.flatMap(symbol => {
          const points = symbol === 'TEVA' && q.get('end') < source.TEVA[0] ? dates.slice(0, 750) : source[symbol];
          const series = points.map((t, i) => {
            const c = 100 + i % 19;
            return { symbol, t, c, o: c, h: c + 1, l: c - 1, v: i + 1 };
          }).filter(bar => bar.t >= q.get('start') && bar.t <= q.get('end'));
          return desc ? series.reverse() : series;
        });
        const offset = Number(q.get('page_token'));
        const size = Math.min(Number(q.get('limit')), prefix ? 1000 : 10_000);
        const bars = {};
        for (const bar of all.slice(offset, offset + size)) (bars[bar.symbol] ??= []).push(bar);
        return Response.json({ bars, next_page_token: offset + size < all.length ? String(offset + size) : null });
      },
    });
    pilots.push(pilot);
    return pilot;
  }
  t.after(() => { for (const pilot of pilots) pilot.close(); store?.close(); });
  return { start, universe, source, calls, store, fields: ['price', 'sma50', 'sma200', 'rsi14'] };
}

for (const sqlite of [false, true]) {
  test((sqlite ? 'SQLite' : 'memory') + ': sparse scan agrees with native candles and never enriches a stale symbol', async t => {
    const native = sparseMarket(t, { sqlite }), market = sparseMarket(t, { sqlite });
    const reference = native.start(), pilot = market.start();
    const { universe, fields, calls, store } = market;
    const result = await pilot.quotes(universe, fields);
    assert.equal(result.retry, 900_000);
    assert.deepEqual(result.rows.map(row => row.symbol), ['AAPL', 'DRAM', 'MSGR', 'PS']);
    for (const row of result.rows) {
      const { entry } = await reference.get(row.symbol, '1D');
      const input = JSON.parse(entry.json);
      assert.deepEqual(row.values, projectBatchMetrics({ ...input, asOf: date }, fields), row.symbol);
    }
    if (sqlite) {
      assert.equal(calls.length, 3, 'one initial batch and two pages of one grouped extension');
      for (const call of calls.slice(1)) {
        assert.deepEqual(call.symbols, ['DRAM', 'MSGR', 'PS']);
        assert.equal(call.end, calls[0].end, 'a ticker must be resolved at the same session as the chart');
      }
      assert.equal(store.info(seriesKey('IRDM', '1D')), undefined);
      for (const [symbol, count] of [['DRAM', 553], ['MSGR', 381]]) {
        const head = store.head(seriesKey(symbol, '1D'), 750);
        assert.equal(head.bars.length, count);
        assert.equal(head.span.start, 0);
      }
      const restarted = market.start();
      assert.deepEqual((await restarted.quotes(universe.slice(0, -1), fields)).rows, result.rows);
      assert.equal((await restarted.get('MSGR', '1D')).entry.pages, 0);
      assert.equal(calls.length, 3, 'full and provably short histories survive restart');
    } else assert.equal(calls.length, 1, 'same 1200-day floor as the in-memory chart');
  });
}

test('a symbol with an unrelated older history is never joined across a gap', async t => {
  const { start, source, store, fields, calls } = sparseMarket(t);
  source.TEVA = dates.slice(-70, -1);
  const row = (await start().quotes(['TEVA'], fields)).rows[0];
  assert.equal(calls.length, 2);
  assert.equal(calls[0].end, calls[1].end);
  assert.equal(row.values.sma200, null);
  const head = store.head(seriesKey('TEVA', '1D'), 750);
  assert.equal(head.bars.length, 69);
  assert.deepEqual(row.values, projectBatchMetrics({ symbol: 'TEVA', bars: head.bars, asOf: date }, fields));
});

test('a short native history already reaching the SQLite floor needs no extra warm-up', async t => {
  const { start, calls, fields, store } = sparseMarket(t);
  const pilot = start();
  const chart = await pilot.get('MSGR', '1D');
  assert.equal(chart.entry.reachedStart, true);
  assert.equal(chart.entry.bars, 381);
  const row = (await start().quotes(['MSGR'], fields)).rows[0];
  assert.equal(calls.length, 1);
  assert.deepEqual(row.values, projectBatchMetrics({ ...JSON.parse(chart.entry.json), asOf: date }, fields));
  assert.equal(store.stats().writes, 1);
});

test('an unavailable older page never certifies a short listing, and complete rows still work', async t => {
  const { start, store, fields } = sparseMarket(t, { failPrefix: true });
  const result = await start().quotes(['MSGR', 'AAPL'], fields);
  assert.deepEqual(result.rows.map(row => row.symbol), ['AAPL']);
  assert.equal(result.retry, 30_000);
  assert.equal(store.info(seriesKey('MSGR', '1D')), undefined);
  assert.equal(store.info(seriesKey('AAPL', '1D')).complete, 1);
});

test('an extension missing its original head cannot certify history', async t => {
  const { start, fields, store } = sparseMarket(t, { failPrefix: 'missingHead' });
  await assert.rejects(start().quotes(['MSGR'], fields), /Invalid chart history response/);
  assert.equal(store.stats().writes, 0);
});

test('a malformed older page cannot certify an empty prefix in SQLite', async t => {
  const { start, store, fields } = sparseMarket(t, { failPrefix: 'malformed' });
  await assert.rejects(start().quotes(['MSGR'], fields), /Invalid chart history response/);
  assert.equal(store.info(seriesKey('MSGR', '1D')), undefined);
  assert.equal(store.stats().writes, 0);
});

test('an incomplete chart suppresses the matching batch until a revision or a new close', async t => {
  const { start, calls, store, fields, source } = sparseMarket(t);
  const pilot = start();
  const { entry } = await pilot.get('IRDM', '1D');
  assert.equal(entry.bars, 750);
  assert.equal(entry.complete, false);
  const missing = await pilot.quotes(['IRDM'], fields);
  assert.equal(missing.retry, 900_000);
  assert.equal(missing.rows.length, 0);
  assert.equal(calls.length, 1);
  store.reset(seriesKey('IRDM', '1D'));
  source.IRDM = source.AAPL;
  const fresh = await pilot.quotes(['IRDM'], fields);
  assert.equal(fresh.rows[0].revision, 1);
  assert.equal(calls.length, 2);
});

test('a later native window invalidates a short-series projection even if the latest candle did not change', async t => {
  const { start, source, fields, store } = sparseMarket(t);
  const pilot = start(), key = seriesKey('PS', '1D');
  source.PS = source.PS.slice(-10);
  const first = await pilot.quotes(['PS'], fields);
  assert.equal(first.rows[0].values.rsi14, null);
  assert.equal(first.rows[0].values.sma200, null);
  const prefix = dates.slice(-751, -11).map((stamp, i) => ({
    time: Date.parse(stamp.slice(0, 10)) / 1000, open: 100, close: 100 + i % 2, high: 102, low: 99, volume: 300,
  }));
  store.write(key, prefix, 0, prefix.at(-1).time + 1);
  const { entry } = await pilot.get('PS', '1D');
  assert.equal(entry.bars, 750);
  assert.equal(entry.pages, 0);
  const latest = await pilot.quotes(['PS'], fields);
  assert.equal(latest.rows[0].values.price, first.rows[0].values.price);
  assert.ok(Number.isFinite(latest.rows[0].values.sma200));
  assert.ok(Number.isFinite(latest.rows[0].values.rsi14));
});

test('a scan never overwrites a conflicting adjustment or invents continuity for non-overlapping data', async t => {
  const { pilot, store, split, clock } = fixture(t, { sqlite: true });
  const key = seriesKey('AAPL', '1D');
  await pilot.quotes(['AAPL'], ['sma50']);
  const old = store.head(key, 500);
  split();
  await assert.rejects(pilot.quotes(['AAPL'], long), /adjustment/);
  assert.deepEqual(store.head(key, 500), old);
  assert.equal(store.revision(key), 0);
  clock.now = Date.parse('2026-12-08T03:00:00Z');
  const next = await pilot.quotes(['AAPL'], ['price']);
  assert.equal(next.rows[0].asOf, '2026-12-07');
  assert.deepEqual(store.head(key, 500), old);
});

test('a delayed response after a newer session has persisted cannot regress SQLite', async t => {
  const { pilot, store, clock, pause } = fixture(t, { sqlite: true });
  clock.now = Date.parse('2026-12-08T01:29:59Z');
  const first = pause();
  const earlier = pilot.quotes(['AAPL'], ['price']);
  await first.started;
  clock.now += 1000;
  await pilot.quotes(['AAPL'], ['price']);
  first.release();
  await earlier;
  const key = seriesKey('AAPL', '1D');
  assert.equal(store.info(key).session, '2026-12-07');
  assert.equal(store.head(key, 1).bars[0].close, 150);
  assert.equal(store.stats().writes, 1);
});
