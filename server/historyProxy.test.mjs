import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHistoryProxy, FORWARDED_HEADERS, historyServiceUrl } from './historyProxy.mjs';

const TOKEN = 't'.repeat(64);
const BODY = '{"AAPL":[{"time":1,"open":1,"high":2,"low":1,"close":2,"volume":3}],"MSFT":[]}';

function call(proxy, { url = '/?interval=1D', method = 'GET', headers = {} } = {}) {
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
      'X-Eagle-Alpaca-Requests': '5', 'X-Eagle-Alpaca-Requests-Interval': '1', 'Set-Cookie': 'a=b', 'X-Internal': 'secret', ...extra,
    } });
  };
  return { fetch, calls };
}

describe('history proxy', () => {
  it('forwards the interval with the token and returns the batch with the cache headers', async () => {
    const service = upstream();
    const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch: service.fetch });
    const reply = await call(proxy, { url: '/?interval=1h&extra=1' });
    assert.equal(reply.status, 200);
    assert.equal(reply.body, BODY);
    assert.equal(service.calls[0].url, 'https://history.example/api/chart-history?interval=1h');
    assert.equal(service.calls[0].init.headers.Authorization, 'Bearer ' + TOKEN);
    assert.equal(service.calls[0].init.redirect, 'error');
    for (const name of FORWARDED_HEADERS) assert.ok(reply.headers[name], name);
    assert.equal(reply.headers['X-Eagle-History-TTL'], '12345');
    assert.equal(reply.headers['Cache-Control'], 'no-store');
    assert.equal(reply.headers['Set-Cookie'], undefined);
    assert.equal(reply.headers['X-Internal'], undefined);
  });

  it('refuses other methods, cross-site requests and intervals before calling the service', async () => {
    const service = upstream();
    const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch: service.fetch });
    assert.equal((await call(proxy, { method: 'POST' })).status, 403);
    assert.equal((await call(proxy, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await call(proxy, { url: '/?interval=5m' })).status, 400);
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
    assert.deepEqual(messages, ['Chart history 1D: history service HTTP 401', 'Chart history 1D: history service HTTP 503',
      'Chart history 1D: history service unreachable (TypeError)']);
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
