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
  let scale = 1, chartScale = 1, volume = 300, gate;
  const pilot = createHistoryPilot({
    headers: {}, store, now: () => clock.now, liveIntervalMs: 0, ...overrides,
    fetch: async (url, { signal }) => {
      const q = url.searchParams, symbols = q.get('symbols').split(',');
      const entries = dates.filter(d => d >= q.get('start') && d <= q.get('end'));
      const desc = q.get('sort') === 'desc';
      if (desc) entries.reverse();
      const offset = Number(q.get('page_token')), limit = Number(q.get('limit'));
      const total = entries.length * symbols.length;
      const end = Math.min(total, offset + limit);
      const bars = {};
      for (let index = offset; index < end; index++) {
        const symbol = symbols[Math.floor(index / entries.length)];
        const stamp = entries[index % entries.length];
        const c = (stamp.startsWith('2026-12-07') ? 150 : stamp.startsWith(date) ? 100 : 80) * (desc ? chartScale : scale);
        (bars[symbol] ??= []).push({ t: stamp, c, o: c, h: c + 1, l: c - 1, v: stamp.startsWith(date) ? volume : 300 });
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
  return { pilot, calls, clock, store, correctVolume() { volume = 700; },
    split({ confirmed = true } = {}) { scale = 0.5; if (confirmed) chartScale = scale; }, pause() {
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
    assert.equal(pilot.stats().quoteWindows.series, sqlite ? 0 : 2);
    assert.equal((await pilot.get('MSFT', '1D')).entry.bars, 750);
    assert.equal((await pilot.quotes(['MSFT'], ['price'])).rows[0].values.price, 100);
    assert.equal(calls.length, 3, 'a full daily window does not need another page');
  });
}

test('a deep quote reads SQLite without decoding the shorter chart or repeating metadata reads', async t => {
  const { pilot, store, calls } = fixture(t, { sqlite: true });
  const { entry } = await pilot.get('AAPL', '1D');
  const range = await pilot.range('AAPL', '1D', recent);
  const json = entry.json;
  const readChart = t.mock.fn(() => json);
  Object.defineProperty(entry, 'json', { get: readChart });
  const info = t.mock.method(store, 'info');
  const revision = t.mock.method(store, 'revision');
  const fields = ['price', 'atr14'];
  const { rows } = await pilot.quotes(['AAPL'], fields);
  assert.deepEqual(rows[0].values, projectBatchMetrics({ ...JSON.parse(range.entry.json), asOf: date }, fields));
  assert.equal(readChart.mock.callCount(), 0);
  // Initial version, queued work, resolved acquisition and final publication.
  assert.ok(info.mock.callCount() + revision.mock.callCount() <= 4);
  assert.equal(calls.length, 2);
});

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
  const clock = { now: Date.parse('2026-12-06T16:00:00Z') };
  const pilots = [];
  function start() {
    const pilot = createHistoryPilot({
      store, headers: {}, now: () => clock.now, liveIntervalMs: 0,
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
  return { start, universe, source, calls, clock, store, fields: ['price', 'sma50', 'sma200', 'rsi14'] };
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
      // Bars of the companies that held these tickers before are not theirs (instrumentIdentity.mjs).
      for (const [symbol, count] of [['DRAM', 53], ['MSGR', 21]]) {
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
  assert.equal(chart.entry.bars, 21, 'only the current listing (instrumentIdentity.mjs)');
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
  const pilot = start(), key = seriesKey('KO', '1D');
  source.KO = source.PS.slice(-10);
  const first = await pilot.quotes(['KO'], fields);
  assert.equal(first.rows[0].values.rsi14, null);
  assert.equal(first.rows[0].values.sma200, null);
  const prefix = dates.slice(-751, -11).map((stamp, i) => ({
    time: Date.parse(stamp.slice(0, 10)) / 1000, open: 100, close: 100 + i % 2, high: 102, low: 99, volume: 300,
  }));
  store.write(key, prefix, 0, prefix.at(-1).time + 1);
  const { entry } = await pilot.get('KO', '1D');
  assert.equal(entry.bars, 750);
  assert.equal(entry.pages, 0);
  const latest = await pilot.quotes(['KO'], fields);
  assert.equal(latest.rows[0].values.price, first.rows[0].values.price);
  assert.ok(Number.isFinite(latest.rows[0].values.sma200));
  assert.ok(Number.isFinite(latest.rows[0].values.rsi14));
});

test('a batch cannot replace an adjustment on a single conflicting reading', async t => {
  const { pilot, store, split, calls } = fixture(t, { sqlite: true });
  const key = seriesKey('AAPL', '1D');
  await pilot.quotes(['AAPL'], ['sma50']);
  const old = store.head(key, 500);
  split({ confirmed: false });
  await assert.rejects(pilot.quotes(['AAPL'], long), /adjustment/);
  assert.deepEqual(store.head(key, 500), old);
  assert.equal(store.revision(key), 0);
  assert.equal(calls.at(-1).sort, 'desc');
  split();
  const result = await pilot.quotes(['AAPL'], long);
  assert.deepEqual(result.rows[0].values, { price: 50, sma200: 40.05 });
  assert.equal(result.rows[0].revision, 1);
  assert.equal(store.revision(key), 1);
  assert.equal(store.stats().resets, 1);
  assert.ok(store.head(key, 500).bars.every(bar => bar.close <= 50));
  assert.equal((await pilot.quotes(['AAPL'], ['sma50'])).rows[0].values.sma50, 40.2);
});

test('a scan never invents continuity for non-overlapping data', async t => {
  const { pilot, store, calls } = fixture(t, { sqlite: true });
  const key = seriesKey('AAPL', '1D');
  const time = day - 120 * 86400;
  store.write(key, [{ time, open: 8, high: 9, low: 7, close: 8, volume: 300 }], time, time + 86400);
  const old = store.head(key, 500);
  const next = await pilot.quotes(['AAPL'], ['price']);
  assert.equal(next.rows[0].asOf, date);
  assert.deepEqual(store.head(key, 500), old);
  assert.equal(pilot.stats().quoteWindows.series, 1, 'an uncommitted window is still reusable');
  assert.equal((await pilot.quotes(['AAPL'], ['volume'])).rows[0].values.volume, 300);
  assert.equal(calls.length, 1);
});

test('SQLite renews the next session in one batch, checking only five bars per symbol', async t => {
  const { pilot, calls, store, clock } = fixture(t, { sqlite: true });
  const fields = [...long, 'rsi14', 'sma50'];
  const symbols = ['AAPL', 'MSFT', 'TSLA'];
  await pilot.quotes(symbols, fields);
  const before = store.stats();
  clock.now = Date.parse('2026-12-08T03:00:00Z');
  const next = await pilot.quotes(symbols, fields);
  assert.equal(next.rows.length, symbols.length);
  assert.equal(store.stats().writtenRows - before.writtenRows, symbols.length * 6);
  assert.equal(pilot.stats().quoteWindows.bytes, 0);
  assert.deepEqual(calls.slice(1).map(call => call.count), [symbols.length * 6]);
  for (const row of next.rows) {
    const { entry } = await pilot.get(row.symbol, '1D');
    assert.equal(entry.pages, 0);
    assert.deepEqual(row.values, projectBatchMetrics({ ...JSON.parse(entry.json), asOf: '2026-12-07' }, fields));
  }
  assert.deepEqual(await pilot.quotes(symbols, fields), next);
  assert.equal(calls.length, 2);
});

test('daily batch reconciles volume corrections across sessions and invalidates chart caches', async t => {
  const { pilot, store, calls, clock, correctVolume } = fixture(t, { sqlite: true });
  const symbols = ['AAPL', 'MSFT'];
  await Promise.all(symbols.map(symbol => pilot.get(symbol, '1D')));
  const fields = [...long, 'avgVolume20', 'rsi14'];
  const friday = await pilot.quotes(symbols, fields);
  assert.equal(friday.rows[0].values.avgVolume20, 300);
  correctVolume();
  clock.now = Date.parse('2026-12-08T03:00:00Z');
  const monday = await pilot.quotes(symbols, fields);
  assert.equal(monday.rows.length, 2);
  assert.equal(calls.at(-1).count, 12);
  for (const row of monday.rows) {
    assert.equal(row.revision, 1);
    assert.equal(row.values.price, 150);
    assert.equal(row.values.avgVolume20, 320);
    const { entry } = await pilot.get(row.symbol, '1D');
    assert.equal(entry.pages, 0);
    assert.equal(entry.revision, 1);
    const bars = JSON.parse(entry.json).bars;
    assert.equal(bars.at(-2).volume, 700);
    assert.deepEqual(row.values, projectBatchMetrics({ symbol: row.symbol, asOf: row.asOf, bars }, fields));
    const key = seriesKey(row.symbol, '1D');
    assert.equal(store.head(key, 1000).bars.length, 751);
    assert.equal(pilot.stats().series[key].corrections, 1);
  }
  assert.equal(store.stats().resets, 0);
  assert.equal(calls.length, 3);
});

test('a same-session volume correction refreshes a shallow chart and existing projections', async t => {
  const { pilot, store, correctVolume } = fixture(t, { sqlite: true, initialBars: { '1D': 2 } });
  await pilot.get('AAPL', '1D');
  assert.equal((await pilot.quotes(['AAPL'], ['volume'])).rows[0].values.volume, 300);
  correctVolume();
  const after = await pilot.quotes(['AAPL'], ['volume', 'sma50']);
  assert.equal(after.rows[0].revision, 1);
  assert.equal(after.rows[0].values.volume, 700);
  const chart = await pilot.get('AAPL', '1D');
  assert.equal(chart.entry.pages, 0);
  assert.equal(JSON.parse(chart.entry.json).bars.at(-1).volume, 700);
  assert.equal(store.stats().resets, 0);
});

test('a native chart correction invalidates the batch and the cached head without another page', async t => {
  const { pilot, calls, correctVolume } = fixture(t, { sqlite: true, initialBars: { '1D': 2 } });
  await pilot.get('AAPL', '1D');
  assert.equal((await pilot.quotes(['AAPL'], ['volume'])).rows[0].values.volume, 300);
  correctVolume();
  const older = await pilot.range('AAPL', '1D', { before: day - 86400, bars: 2 });
  assert.equal(JSON.parse(older.entry.json).revision, 1);
  const updated = (await pilot.quotes(['AAPL'], ['volume'])).rows[0];
  assert.equal(updated.revision, 1);
  assert.equal(updated.values.volume, 700);
  const chart = await pilot.get('AAPL', '1D');
  assert.equal(chart.entry.revision, 1);
  assert.equal(JSON.parse(chart.entry.json).bars.at(-1).volume, 700);
  assert.equal(calls.length, 2);
});

test('one-bar listings renew from the floor and a missing close leaves the previous session intact', async t => {
  const { start, calls, clock, source, store, fields } = sparseMarket(t);
  const symbols = ['MSGR', 'PS'];
  for (const symbol of symbols) source[symbol] = dates.slice(-2, -1);
  const prior = await start().quotes(symbols, fields);
  assert.equal(prior.rows.length, 2);
  assert.equal(calls.length, 2);
  source.MSGR.push(dates.at(-1));
  clock.now = Date.parse('2026-12-08T03:00:00Z');
  const current = await start().quotes(symbols, fields);
  assert.deepEqual(current.rows.map(row => row.symbol), ['MSGR']);
  assert.equal(current.rows[0].values.sma50, null);
  assert.equal(current.rows[0].values.price, 101);
  assert.equal(current.retry, 900_000);
  assert.equal(store.info(seriesKey('PS', '1D')).session, date);
  const head = store.head(seriesKey('MSGR', '1D'), 100);
  assert.equal(head.span.start, 0);
  assert.equal(head.bars.length, 2);
  assert.equal(calls.length, 3);
  assert.equal((await start().quotes(['MSGR'], fields)).rows.length, 1);
  assert.equal(calls.length, 3);
});

test('a disjoint new listing never overwrites a previous range, even if both reach the floor', async t => {
  const { start, clock, source, store, fields } = sparseMarket(t);
  const key = seriesKey('PS', '1D');
  source.PS = dates.slice(-4, -1);
  await start().quotes(['PS'], fields);
  const old = store.head(key, 500);
  source.PS = dates.slice(-1);
  clock.now = Date.parse('2026-12-08T03:00:00Z');
  const result = await start().quotes(['PS'], fields);
  assert.equal(result.rows[0].asOf, '2026-12-07');
  assert.equal(result.rows[0].values.sma50, null);
  assert.deepEqual(store.head(key, 500), old);
  assert.equal(store.stats().resets, 0);
});

test('an overnight split requires a clean read and a separate confirmation, never a splice', async t => {
  const { pilot, calls, store, clock, split } = fixture(t, { sqlite: true });
  const symbol = 'AAPL';
  const key = seriesKey(symbol, '1D');
  await pilot.get(symbol, '1D');
  clock.now = Date.parse('2026-12-08T03:00:00Z');
  split();
  const next = await pilot.quotes([symbol], [...long, 'previousClose']);
  assert.equal(next.rows[0].revision, 1);
  assert.equal(next.rows[0].values.price, 75);
  assert.equal(next.rows[0].values.previousClose, 50);
  assert.equal(next.rows[0].values.sma200, 40.225);
  assert.deepEqual(calls.map(c => c.sort), ['desc', 'asc', 'asc', 'desc']);
  assert.equal(calls[1].count, 6);
  assert.ok(store.head(key, 1000).bars.every(bar => bar.close <= 75));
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
