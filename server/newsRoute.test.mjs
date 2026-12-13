import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNewsRoute } from './newsRoute.mjs';
import { createHistoryProxy } from './historyProxy.mjs';

async function get(route, url, headers = {}) {
  let response;
  await route({ method: 'GET', url, headers }, {
    writeHead(status) { response = { status }; return this; },
    end(data) { response.data = JSON.parse(data); },
  });
  return response;
}

test('company news keeps credentials at the provider boundary and shares equivalent watchlist requests', async () => {
  let calls = 0;
  const at = '2026-12-11T19:00:00Z';
  const route = createNewsRoute({ key: 'test-key', secret: 'test-secret', fetch: async (url, options) => {
    calls++;
    assert.equal(url.origin + url.pathname, 'https://data.alpaca.markets/v1beta1/news');
    assert.equal(url.searchParams.get('symbols'), 'AAPL,BF.B,BTCUSD');
    assert.equal(url.searchParams.get('include_content'), 'false');
    assert.deepEqual(options.headers, { 'APCA-API-KEY-ID': 'test-key', 'APCA-API-SECRET-KEY': 'test-secret' });
    return Response.json({ news: [
      { id: 27, headline: 'Earnings report', created_at: at, source: 'Benzinga',
        symbols: ['AAPL', 'BF.B', 'BF.B', 'BTCUSD'], url: 'https://example.com/report', content: 'Full article' },
      { id: 28, headline: 'Invalid timestamp', created_at: 'yesterday' },
      { id: 29, headline: 'Another report', created_at: at, url: 'javascript:alert(1)' },
    ] });
  } });
  assert.equal((await get(route, '/api/news?symbols=invalid')).status, 400);
  assert.equal((await get(route, '/api/news', { 'sec-fetch-site': 'cross-site' })).status, 403);
  const [first, second] = await Promise.all([
    get(route, '/api/news?symbols=BTCUSD,BF-B,AAPL'),
    get(route, '/api/news?symbols=AAPL,BF-B,BTCUSD,AAPL'),
  ]);
  assert.deepEqual(second, first);
  assert.deepEqual(first, { status: 200, data: { items: [
    { id: '27', at, title: 'Earnings report', source: 'Benzinga', feed: 'companies',
      symbols: ['AAPL', 'BF-B', 'BTCUSD'], link: 'https://example.com/report' },
    { id: '29', at, title: 'Another report', source: 'Alpaca', feed: 'companies', symbols: [] },
  ] } });
  assert.equal(calls, 1);
});

test('news proxy forwards only a validated symbols query with the server token', async () => {
  const token = 'n'.repeat(32);
  let calls = 0;
  const proxy = createHistoryProxy({ base: 'https://metrics.example.com', token, news: true, fetch: async (url, options) => {
    calls++;
    assert.equal(url.href, 'https://metrics.example.com/api/news?symbols=AAPL%2CMSFT');
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    return Response.json({ items: [] });
  } });
  assert.equal((await get(proxy, '/api/news?symbols=')).status, 400);
  assert.deepEqual(await get(proxy, '/api/news?symbols=MSFT,AAPL&ignore=this'), { status: 200, data: { items: [] } });
  assert.equal(calls, 1);
});
