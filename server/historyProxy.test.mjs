import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { historyResponse } from './historyRoute.mjs';
import { createHistoryProxy, HISTORY_HEADERS, historyServiceUrl } from './historyProxy.mjs';

const TOKEN = 't'.repeat(64);
const BODY = '{"symbol":"NVDA","interval":"1D","session":"2026-12-02","complete":true,"bars":[{"time":1,"open":1,"high":2,"low":1,"close":2,"volume":3}]}';

function call(proxy, { url = '/?symbol=NVDA&interval=1D', method = 'GET', headers = {} } = {}) {
  return new Promise(resolve => {
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
      end(body) { resolve({ status: this.status, headers: this.headers, body }); },
    };
    proxy({ url, method, headers }, res);
  });
}

function upstream(status = 200, extra = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(status === 200 ? BODY : '{"error":"Unauthorized"}', { status, headers: {
      'Content-Type': 'application/json', 'X-Eagle-History-Cache': 'hit', 'X-Eagle-History-TTL': '12345',
      'X-Eagle-History-Session': '2026-12-02', 'X-Eagle-History-Complete': 'true', 'X-Eagle-History-Attempts': '1',
      'X-Eagle-History-Symbol': 'NVDA', 'X-Eagle-History-Interval': '1D', 'X-Eagle-History-Bars': '750',
      'X-Eagle-Alpaca-Requests': '5', 'X-Eagle-Alpaca-Requests-Series': '1', 'X-Eagle-Alpaca-Pages': '1',
      'Server-Timing': 'cache;desc="hit", total;dur=0.2', 'Set-Cookie': 'a=b', 'X-Internal': 'secret', ...extra,
    } });
  };
  return { fetch, calls };
}

describe('history proxy', () => {
  it('forwards the series with the token and returns it with the cache headers', async () => {
    const service = upstream();
    const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch: service.fetch });
    const reply = await call(proxy, { url: '/?symbol=NVDA&interval=1h&extra=1' });
    assert.equal(reply.status, 200);
    assert.equal(reply.body, BODY);
    assert.equal(service.calls[0].url, 'https://history.example/api/chart-history?symbol=NVDA&interval=1h');
    assert.equal(service.calls[0].init.headers.Authorization, 'Bearer ' + TOKEN);
    assert.equal(service.calls[0].init.redirect, 'error');
    for (const name of HISTORY_HEADERS) {
      if (name === 'X-Eagle-History-Retry') assert.equal(reply.headers[name], undefined);
      else assert.ok(reply.headers[name], name);
    }
    assert.equal(reply.headers['X-Eagle-History-TTL'], '12345');
    assert.equal(reply.headers['Cache-Control'], 'no-store');
    assert.equal(reply.headers['Set-Cookie'], undefined);
    assert.equal(reply.headers['X-Internal'], undefined);
  });

  it('keeps the session TTL of valid quotes separate from the retry for missing symbols', async () => {
    const rows = [{ symbol: 'AAPL', asOf: '2026-12-18', values: { price: 100 } }];
    const pilot = { quotes: async () => ({ rows, ttl: 3_600_000, retry: 900_000 }) };
    const proxy = createHistoryProxy({
      base: 'https://history.example', token: TOKEN,
      async fetch(url) {
        const { body, status, headers } = await historyResponse(pilot, url.searchParams);
        return new Response(body, { status, headers });
      },
    });
    const reply = await call(proxy, { url: '/?symbols=AAPL,MSFT&interval=1D&fields=price' });
    assert.equal(reply.status, 200);
    assert.deepEqual(JSON.parse(reply.body), { rows });
    assert.equal(reply.headers['X-Eagle-History-TTL'], '3600000');
    assert.equal(reply.headers['X-Eagle-History-Retry'], '900000');
  });

  it('forwards the range parameters and leaves their validation to the service', async () => {
    const service = upstream();
    const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch: service.fetch });
    await call(proxy, { url: '/?symbol=SPY&interval=1D&before=1593129601&bars=323&after=1590000000&extra=1' });
    assert.equal(service.calls[0].url, 'https://history.example/api/chart-history?symbol=SPY&interval=1D&before=1593129601&after=1590000000&bars=323');
  });

  it('refuses other methods, cross-site requests, symbols and intervals before calling the service', async () => {
    const service = upstream();
    const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch: service.fetch });
    assert.equal((await call(proxy, { method: 'POST' })).status, 403);
    assert.equal((await call(proxy, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await call(proxy, { url: '/?symbol=NVDA&interval=15m' })).status, 400);
    for (const url of ['/?interval=1D', '/?symbol=BRK.C&interval=1D', '/?symbol=nvda&interval=1D', '/?symbol=..%2Fstats&interval=1D']) {
      assert.equal((await call(proxy, { url })).status, 400, url);
    }
    assert.equal(service.calls.length, 0);
  });

  it('turns service errors and outages into 502 without exposing the token', async () => {
    const messages = [];
    for (const fetch of [upstream(401).fetch, upstream(503).fetch, async () => { throw new TypeError('fetch failed ' + TOKEN); }]) {
      const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch, log: message => messages.push(message) });
      const reply = await call(proxy);
      assert.equal(reply.status, 502);
      assert.equal(reply.body, '{"error":"Chart history unavailable"}');
      assert.equal(reply.headers['X-Eagle-History-Cache'], undefined);
    }
    assert.deepEqual(messages, ['Chart history NVDA 1D: history service HTTP 401', 'Chart history NVDA 1D: history service HTTP 503',
      'Chart history NVDA 1D: history service unreachable (TypeError)']);
  });

  it('handles a notice whose request stream ends with an error', async () => {
    const service = upstream();
    const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, notice: true, fetch: service.fetch });
    const req = {
      method: 'POST', headers: {},
      async *[Symbol.asyncIterator]() {
        yield Buffer.from('{');
        throw new Error('request interrupted');
      },
    };
    const res = { destroyed: true, writeHead: () => assert.fail('response is closed') };
    await proxy(req, res);
    assert.equal(service.calls.length, 0);
  });

  it('accepts only an HTTPS origin, or HTTP on loopback, and requires a token', () => {
    assert.equal(historyServiceUrl('https://history.example').origin, 'https://history.example');
    assert.equal(historyServiceUrl('http://127.0.0.1:8790').port, '8790');
    for (const bad of ['http://history.example', 'https://history.example/api', 'https://u:p@history.example', 'https://history.example/?a=1', 'nope']) {
      assert.throws(() => historyServiceUrl(bad), /EAGLE_HISTORY_REMOTE_URL/, bad);
    }
    assert.throws(() => createHistoryProxy({ base: 'https://history.example', token: 'short' }), /EAGLE_HISTORY_TOKEN/);
  });
});
