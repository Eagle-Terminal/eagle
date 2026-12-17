import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketReferenceRoute } from './marketReferenceRoute.mjs';

const at = Date.parse('2026-12-17T02:00:00Z');
const time = Date.parse('2026-12-16T14:30:00Z') / 1000;
const routeWith = data => createMarketReferenceRoute({ now: () => at, fetch: async () => Response.json({ data }) });
async function read(route, feed, headers = {}) {
  const result = {};
  await route({ method: 'GET', url: '/?feed=' + feed, headers }, {
    writeHead(status) { result.status = status; return this; },
    end(body) { Object.assign(result, JSON.parse(body)); },
  });
  return result;
}

test('world feed identifies real index instruments, rejects stale readings and shares one request', async () => {
  let calls = 0;
  const route = createMarketReferenceRoute({ now: () => at, fetch: async (_url, init) => {
    calls++;
    assert.ok(JSON.parse(init.body).symbols.tickers.includes('SP:SPX'));
    return Response.json({ data: [
      { s: 'SP:SPX', d: ['index', time, 0, null, 2, -1] },
      { s: 'DJ:DJI', d: ['index', time - 86400 * 6, 3] },
      { s: 'NASDAQ:NDX', d: ['cfd', time, 2, 1, 0] },
      { s: 'FTSE:UKX', d: ['index', time, null, null, null, null] },
    ] });
  } });
  const results = await Promise.all([read(route, 'world'), read(route, 'world')]);
  assert.equal(calls, 1);
  assert.deepEqual(results[0].data, { SPX: { time, '1D': 0, '1M': 2, YTD: -1 } });
  assert.equal((await read(route, 'other')).status, 400);
  assert.equal((await read(route, 'companies', { 'sec-fetch-site': 'cross-site' })).status, 403);
});

test('company feed preserves zero yield, uses session-aligned references and recognizes ticker aliases', async () => {
  const row = ['stock', time, 'USD', 'Technology', 'Hardware', 1000, -1, 0, time - 4 * 3600, -2, 98, time + 7 * 3600, 104, 103];
  const result = await read(routeWith([
    { s: 'NASDAQ:AAPL', d: row }, { s: 'NYSE:BF.B', d: [...row.slice(0, 8), time - 86400, 1, 90, time - 86400, 103, 99] },
    { s: 'FOREX:AAPL', d: row }, { s: 'NYSE:UNKNOWN', d: row },
  ]), 'companies');
  assert.deepEqual(Object.keys(result.data), ['AAPL', 'BF-B']);
  assert.deepEqual(result.data.AAPL.metrics, {
    EPS: -1, DIVIDEND_YIELD: 0, MARKET_CAP: 1000, CHANGE_PRE_MARKET: -2,
    PRE_DATE: 20261216, PRE_PRICE: 98, PRE_REFERENCE: 100, POST_DATE: 20261216, POST_PRICE: 104, POST_REFERENCE: 103,
  });
  assert.equal(result.data['BF-B'].metrics.PRE_PRICE, undefined);
  assert.equal(result.data['BF-B'].metrics.POST_PRICE, undefined);
});

test('empty or invalid HTTP 200 payloads do not constitute reference coverage', async () => {
  assert.equal((await read(routeWith([]), 'world')).status, 503);
  assert.equal((await read(routeWith([{ s: 'AMEX:SPY', d: ['fund', time, 'USD'] }]), 'companies')).status, 503);
});
test('index composition uses memberships, rejects truncated payloads and distinguishes index ids from ETFs', async () => {
  const members = 'AAPL AMGN AMZN AXP BA CAT CRM CSCO CVX DIS GS HD HON IBM JNJ JPM KO MCD MMM MRK MSFT NKE NVDA PG SHW TRV UNH V VZ WMT'.split(' ');
  const data = members.map(symbol => ({ d: [symbol, [{ proname: 'DJ:DJI' }]] }));
  data.push({ d: ['DIA', []] });
  const reply = totalCount => createMarketReferenceRoute({ fetch: async () => Response.json({ totalCount, data }) });
  const result = await read(reply(data.length), 'indices');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.DIA, { symbols: members.sort(), total: 30 });
  assert.equal((await read(reply(data.length + 1), 'indices')).status, 503);
});
