import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_SYMBOLS, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { createHistoryPilot } from './historyPilot.mjs';
import { historyResponse } from './historyRoute.mjs';
import { createHistoryProxy } from './historyProxy.mjs';

const sunday = Date.parse('2026-12-06T16:00:00Z');
const candle = (day, close, crypto = false) => ({
  t: day + (crypto ? 'T00:00:00Z' : 'T05:00:00Z'), o: close - 1, h: close + 2, l: close - 2, c: close, v: 300,
});
const stocks = [candle('2026-12-03', 100), candle('2026-12-04', 125)];
const reply = (bars, next_page_token) => Response.json({ bars, next_page_token });
const batch = (symbols, fields) => new URLSearchParams({ interval: '1D', symbols, fields });

function setup(t, respond) {
  const calls = [];
  const clock = { now: sunday };
  const pilot = createHistoryPilot({
    now: () => clock.now, headers: {}, liveIntervalMs: 0, initialBars: { '1D': 2 },
    fetch: async url => {
      const request = new URL(url);
      calls.push(request);
      return respond(request.searchParams, request.pathname);
    },
  });
  t.after(() => pilot.close());
  const read = async (symbols, fields) => {
    const { status, body, headers } = await historyResponse(pilot, batch(symbols, fields));
    return { status, ...JSON.parse(body), ttl: Number(headers['X-Eagle-History-TTL']),
      retry: headers['X-Eagle-History-Retry'] === undefined ? undefined : Number(headers['X-Eagle-History-Retry']) };
  };
  return { calls, clock, pilot, read };
}

test('concurrent permutations share the same paged daily load and cache only projected columns', async t => {
  const { calls, pilot, read } = setup(t, params => params.get('symbols') === 'MSFT' ? reply({ MSFT: stocks.slice(-1) }) : params.has('page_token')
    ? reply({ MSFT: stocks.slice(-1) }) : reply({ AAPL: stocks }, 'more'));
  const [first, second] = await Promise.all([
    read('MSFT,AAPL', 'price,volume,changePct,previousClose'),
    read('AAPL,MSFT', 'previousClose,changePct,volume,price'),
  ]);
  assert.equal(first.status, 200);
  assert.deepEqual(first, second);
  assert.deepEqual(first.rows, [
    { symbol: 'AAPL', asOf: '2026-12-04', values: { price: 125, volume: 300, changePct: 25, previousClose: 100 } },
    { symbol: 'MSFT', asOf: '2026-12-04', values: { price: 125, volume: 300, changePct: null, previousClose: null } },
  ]);
  assert.ok(first.ttl > 30_000);
  assert.deepEqual((await read('AAPL', 'price')).rows[0].values, { price: 125 });
  assert.equal(calls.length, 3);
  assert.equal(pilot.stats().upstreamCalls, 3);
  assert.equal(calls[1].searchParams.get('page_token'), 'more');
  assert.equal(calls[2].searchParams.get('symbols'), 'MSFT', 'only the short series needs an extended window');
  for (const { searchParams: params } of calls.slice(0, 2)) {
    assert.equal(params.get('symbols'), 'AAPL,MSFT');
    assert.equal(params.get('timeframe'), '1Day');
    assert.equal(params.get('sort'), 'asc');
    assert.equal(params.get('feed'), 'sip');
    assert.equal(params.get('adjustment'), 'split');
  }
});

test('stocks keep the NYSE close when crypto rolls to a new UTC day', async t => {
  const { calls, clock, read } = setup(t, (params, path) => path.includes('/crypto/')
    ? reply({ 'BTC/USD': [candle(params.get('end').slice(0, 10), 50, true)] })
    : reply({ AAPL: stocks }));
  clock.now = Date.parse('2026-12-07T00:04:59Z');
  const first = await read('BTC/USD,AAPL', 'price');
  assert.deepEqual(first.rows.map(row => [row.symbol, row.asOf]), [['AAPL', '2026-12-04'], ['BTC/USD', '2026-12-05']]);
  assert.equal(first.ttl, 1_000);
  clock.now += 1_000;
  const second = await read('BTC/USD,AAPL', 'price');
  assert.deepEqual(second.rows.map(row => [row.symbol, row.asOf]), [['AAPL', '2026-12-04'], ['BTC/USD', '2026-12-06']]);
  assert.equal(calls.length, 3);
  assert.equal(calls.filter(url => url.pathname.includes('/stocks/')).length, 1);
  for (const { searchParams: params } of calls.filter(url => url.pathname.includes('/crypto/'))) {
    assert.equal(params.get('symbols'), 'BTC/USD');
    assert.equal(params.has('adjustment'), false);
    assert.equal(params.has('feed'), false);
  }
});

test('a completed native chart answers its part of the batch and survives the cold scan', async t => {
  const { calls, pilot, read } = setup(t, params => params.get('sort') === 'desc'
    ? reply({ AAPL: [...stocks].reverse() }) : reply({ MSFT: stocks }));
  const chart = await pilot.get('AAPL', '1D');
  assert.equal(chart.entry.complete, true);
  const result = await read('AAPL,MSFT', 'open,high,low,change');
  assert.equal(result.rows.length, 2);
  for (const row of result.rows) assert.deepEqual(row.values, { open: 124, high: 127, low: 123, change: 25 });
  assert.deepEqual(calls.map(url => url.searchParams.get('symbols')), ['AAPL', 'MSFT']);
  assert.equal((await pilot.get('AAPL', '1D')).state, 'hit');
  assert.equal(calls.length, 2);
});

test('daily rows and their cached columns expire together at the next NYSE close cutoff', async t => {
  const { calls, clock, read } = setup(t, params => reply({
    AAPL: params.get('end').startsWith('2026-12-08')
      ? [stocks.at(-1), candle('2026-12-07', 150)] : stocks,
  }));
  clock.now = Date.parse('2026-12-08T01:29:59Z');
  const friday = await read('AAPL', 'price,previousClose');
  assert.equal(friday.ttl, 1_000);
  assert.equal(friday.rows[0].values.previousClose, 100);
  clock.now += 1_000;
  assert.deepEqual((await read('AAPL', 'price')).rows,
    [{ symbol: 'AAPL', asOf: '2026-12-07', values: { price: 150 } }]);
  assert.equal((await read('AAPL', 'previousClose')).rows[0].values.previousClose, 125);
  assert.equal((await read('AAPL', 'price')).rows[0].values.price, 150);
  assert.equal(calls.length, 3);
});

test('a full 100-symbol batch shares a warm-up and rejects oversized requests before fetch', async t => {
  const symbols = HISTORY_SYMBOLS.filter(symbol => !isCryptoSymbol(symbol)).slice(0, 101);
  const days = [];
  for (let ms = Date.parse('2026-12-04'); days.length < 20; ms -= 86_400_000) {
    const day = new Date(ms).toISOString().slice(0, 10);
    if (![0, 6].includes(new Date(ms).getUTCDay()) && day !== '2026-11-26') days.unshift(candle(day, 100 + days.length));
  }
  const { calls, read } = setup(t, params => reply(Object.fromEntries(params.get('symbols').split(',').map(s => [s, days]))));
  const result = await read(symbols.slice(0, 100).join(','), 'sma20');
  assert.equal(result.status, 200);
  assert.equal(result.rows.length, 100);
  assert.ok(result.rows.every(row => row.values.sma20 === 109.5));
  assert.equal((await read(symbols.join(','), 'sma20')).status, 400);
  assert.equal(calls.length, 1);
});

test('adding a field shares recent bars, then only fetches the incremental input once the window expires', async t => {
  const { calls, read, clock } = setup(t, params => reply({ AAPL: params.get('start').startsWith('2026-12-04') ? stocks.slice(-1) : stocks }));
  const first = await read('AAPL', 'changePct');
  assert.equal(first.rows[0].values.changePct, 25);
  const extended = await read('AAPL', 'changePct,volume');
  assert.deepEqual(extended.rows[0].values, { changePct: 25, volume: 300 });
  assert.equal(calls.length, 1);
  clock.now += 300_001;
  assert.deepEqual((await read('AAPL', 'changePct,open')).rows[0].values, { changePct: 25, open: 124 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].searchParams.get('start'), '2026-12-04T05:00:00.000Z');
  assert.equal((await read('AAPL', 'PRICE')).status, 400);
  assert.equal(calls.length, 2);
});

test('stale and missing tickers are omitted, a failed market does not hide available rows', async t => {
  const { calls, read } = setup(t, (params, path) => path.includes('/crypto/')
    ? new Response('private response', { status: 429 }) : reply({ AAPL: stocks, MSFT: stocks.slice(0, 1) }));
  const partial = await read('NVDA,MSFT,AAPL,BTC/USD', 'price');
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.rows, [{ symbol: 'AAPL', asOf: '2026-12-04', values: { price: 125 } }]);
  assert.ok(partial.ttl > 900_000);
  assert.equal(partial.retry, 30_000);
  const failed = await read('BTC/USD', 'price');
  assert.equal(failed.status, 502);
  assert.equal(failed.reason, 'alpaca-http-429');
  assert.doesNotMatch(JSON.stringify(failed), /private response/);
  assert.equal(calls.length, 3);
});

test('a same-market failure keeps warm rows available and clears the pending load for retry', async t => {
  let outage = true;
  const { calls, read } = setup(t, params => {
    if (params.get('symbols') === 'AAPL') return reply({ AAPL: stocks });
    if (outage) { outage = false; throw Error('private upstream detail'); }
    return reply({ MSFT: stocks });
  });
  await read('AAPL', 'price');
  const partial = await read('AAPL,MSFT', 'price');
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.rows.map(row => row.symbol), ['AAPL']);
  assert.ok(partial.ttl > 900_000);
  assert.equal(partial.retry, 30_000);
  const recovered = await read('AAPL,MSFT', 'price');
  assert.deepEqual(recovered.rows.map(row => row.symbol).sort(), ['AAPL', 'MSFT']);
  assert.deepEqual(calls.map(url => url.searchParams.get('symbols')), ['AAPL', 'MSFT', 'MSFT']);
});

test('one absent close has its own cooldown and never shortens a good row’s lifetime', async t => {
  let published = false;
  const { calls, clock, read } = setup(t, params => reply(Object.fromEntries(
    params.get('symbols').split(',').map(s => [s, s === 'IRDM' && !published ? stocks.slice(0, 1) : stocks]))));
  const first = await read('AAPL,IRDM', 'price');
  assert.equal(first.status, 200);
  assert.deepEqual(first.rows.map(row => row.symbol), ['AAPL']);
  assert.equal(first.ttl, (await read('AAPL', 'price')).ttl);
  assert.equal(first.retry, 900_000);
  clock.now += 899_000;
  assert.equal((await read('IRDM', 'volume')).retry, 1000);
  assert.equal(calls.length, 1);
  published = true;
  clock.now += 1000;
  const second = await read('AAPL,IRDM', 'price');
  assert.equal(second.rows.length, 2);
  assert.equal(second.retry, undefined);
  assert.equal(calls[1].searchParams.get('symbols'), 'IRDM');
});

test('a session change releases missing symbols and only the missing market sets the retry deadline', async t => {
  const { calls, clock, read } = setup(t, (params, path) => path.includes('/crypto/')
    ? reply({ 'BTC/USD': [candle('2026-12-06', 90, true)] }) : reply({ AAPL: stocks }));
  clock.now = Date.parse('2026-12-07T00:04:59Z');
  const first = await read('BTC/USD,AAPL', 'price');
  assert.equal(first.retry, 1000);
  assert.ok(first.ttl > 1000);
  clock.now += 1000;
  const second = await read('BTC/USD,AAPL', 'price');
  assert.equal(second.rows.length, 2);
  assert.equal(second.retry, undefined);
  assert.equal(calls.length, 3);
});

function proxy(metrics, calls) {
  const route = createHistoryProxy({
    base: 'https://history.example', token: 't'.repeat(64), metrics,
    fetch: async (url, init) => {
      calls.push({ url: new URL(url), init });
      return Response.json(metrics ? { AAPL: { sp500: 1 } } : { rows: [] }, { headers: { 'X-Eagle-History-TTL': '45000' } });
    },
  });
  return async query => {
    const response = { headers: {} };
    await route({ method: 'GET', headers: {}, url: '/?' + query }, {
      setHeader(key, value) { response.headers[key] = value; },
      writeHead(status) { response.status = status; },
      end(body) { response.data = JSON.parse(body); },
    });
    return response;
  };
}

test('proxies only the batch parameters or the compact universe to their respective routes', async () => {
  const calls = [];
  const quotes = proxy(false, calls), metrics = proxy(true, calls);
  const query = batch('AAPL,BTC/USD', 'price,changePct');
  const result = await quotes(query);
  assert.equal(result.status, 200);
  assert.equal(result.headers['X-Eagle-History-TTL'], '45000');
  assert.equal(calls[0].url.pathname, '/api/chart-history');
  assert.equal(calls[0].url.search, '?' + query);
  assert.deepEqual((await metrics('universe=1')).data, { AAPL: { sp500: 1 } });
  assert.equal(calls[1].url.pathname + calls[1].url.search, '/api/metric-inputs?universe=1');
  for (const { init } of calls) assert.equal(init.headers.Authorization, 'Bearer ' + 't'.repeat(64));
  for (const invalid of ['universe=0', 'universe=1&symbol=AAPL', 'universe=1&universe=1']) {
    assert.equal((await metrics(invalid)).status, 400, invalid);
  }
  assert.equal(calls.length, 2);
});

test('malformed batches are rejected at both boundaries before any upstream call', async t => {
  const { calls, pilot, read } = setup(t, () => reply({}));
  const quotes = proxy(false, calls);
  for (const query of [
    batch('AAPL,AAPL', 'price'), batch('UNKNOWN_TICKER', 'price'), batch('BTCUSD', 'price'),
    batch('AAPL', 'price,price'), batch('AAPL', 'sector'), batch('AAPL', 'symbol'), batch('AAPL', ''),
    batch('AAPL', Array.from({ length: 33 }, (_, i) => 'm' + i).join(',')),
    new URLSearchParams('symbols=AAPL&interval=1m&fields=price'),
    new URLSearchParams('symbols=AAPL&interval=1D&fields=price&before=1'),
  ]) {
    assert.equal((await historyResponse(pilot, query)).status, 400, String(query));
    assert.equal((await quotes(query)).status, 400, String(query));
  }
  // The SDK resolves aliases before this boundary. Cache keys only accept canonical fields.
  for (const fields of ['unknownColumn', 'pRiCe', 'LAB-3', 'price,PRICE']) {
    assert.equal((await read('AAPL', fields)).status, 400, fields);
  }
  assert.equal(calls.length, 0);
});
