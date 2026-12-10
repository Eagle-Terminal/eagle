// Chart notices (docs/requirements.md, "Gráfico — avisos e registro"): the SQLite table, the routes, the dev-server
// proxy and the service, which keeps them across a restart.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { createHistoryPilot } from './historyPilot.mjs';
import { createHistoryProxy } from './historyProxy.mjs';
import { failureReason, historyResponse, noticeResponse, noticesResponse } from './historyRoute.mjs';
import { openHistoryStore } from './historyStore.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-notices-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} }); // Windows may still hold a WAL file.
let files = 0;
const newPath = () => join(dir, `n${++files}.sqlite`);
const TOKEN = 't'.repeat(64);
const NOTICE = { kind: 'empty', ticker: 'BRK-A', symbol: 'BRK.A', timeframe: '2W', session: 'regular', base: '1D', range: 'head', reason: 'no-bars' };
const MINUTE = 60_000;

describe('chart notices in SQLite', () => {
  it('adds an equivalent notice to its row within the window, and opens a new row after it or for another field', () => {
    const store = openHistoryStore(newPath(), { noticeWindowMs: 60 * MINUTE });
    const at = Date.parse('2026-12-09T15:00:00Z');
    assert.deepEqual(store.note(NOTICE, at), { id: 1, count: 1, repeated: false });
    assert.deepEqual(store.note(NOTICE, at + 30 * MINUTE), { id: 1, count: 2, repeated: true });
    // The window runs from the last occurrence.
    assert.deepEqual(store.note(NOTICE, at + 80 * MINUTE), { id: 1, count: 3, repeated: true });
    assert.equal(store.note(NOTICE, at + 141 * MINUTE).id, 2, 'past the window: a new row');
    for (const [field, value] of [['kind', 'failure'], ['timeframe', '1D'], ['session', 'extended'], ['range', 'before 2026-11-02'], ['reason', 'alpaca-http-429']]) {
      assert.equal(store.note({ ...NOTICE, [field]: value }, at + 142 * MINUTE).count, 1, `another ${field}`);
    }
    const [first] = store.notices({ limit: 1000 }).filter(row => row.id === 1);
    assert.deepEqual(first, { id: 1, ...NOTICE, count: 3, first: '2026-12-09T15:00:00.000Z', last: '2026-12-09T16:20:00.000Z' });
    assert.equal(store.notices({ kind: 'failure' }).length, 1);
    assert.equal(store.notices({ symbol: 'BRK.A', limit: 2 }).length, 2);
    store.close();
  });

  it('keeps at most maxNotices rows, dropping the ones seen longest ago', () => {
    const store = openHistoryStore(newPath(), { maxNotices: 100 });
    const at = Date.parse('2026-12-09T15:00:00Z');
    const numbered = i => ({ ...NOTICE, range: `head ${i}` });
    for (let i = 0; i < 100; i++) store.note(numbered(i), at + i);
    // Notice 0, seen again, is now among the most recent; 50 new ones push out 1 to 50.
    assert.equal(store.note(numbered(0), at + 200).count, 2);
    for (let i = 100; i < 150; i++) store.note(numbered(i), at + 300 + i);
    const rows = store.notices({ limit: 1000 });
    assert.equal(rows.length, 100);
    assert.equal(store.noticeSettings().rows, 100);
    const kept = new Set(rows.map(row => Number(row.range.split(' ')[1])));
    assert.ok(kept.has(0) && rows.find(row => row.range === 'head 0').count === 2);
    for (let i = 1; i <= 50; i++) assert.ok(!kept.has(i), `notice ${i} went`);
    for (let i = 51; i < 150; i++) assert.ok(kept.has(i), `notice ${i} stays`);
    store.close();
  });

  it('keeps the notices across a restart with the same file', () => {
    const path = newPath();
    const store = openHistoryStore(path);
    store.note(NOTICE, Date.parse('2026-12-09T15:00:00Z'));
    store.note({ ...NOTICE, kind: 'failure', reason: 'timeout' }, Date.parse('2026-12-09T15:01:00Z'));
    store.close();
    const again = openHistoryStore(path);
    assert.deepEqual(again.notices().map(row => [row.kind, row.reason, row.count]), [['failure', 'timeout', 1], ['empty', 'no-bars', 1]]);
    // The window goes on across the restart.
    assert.equal(again.note(NOTICE, Date.parse('2026-12-09T15:10:00Z')).count, 2);
    again.close();
  });
});

describe('chart notice routes', () => {
  const store = openHistoryStore(':memory:');
  after(() => store.close());

  it('records a valid notice and refuses one that does not match the catalog', () => {
    const accepted = noticeResponse(store, JSON.stringify(NOTICE));
    assert.equal(accepted.status, 202);
    assert.deepEqual(JSON.parse(accepted.body), { ok: true, count: 1 });
    for (const bad of [
      { ...NOTICE, kind: 'other' },
      { ...NOTICE, symbol: 'BRK-A' }, // the queried symbol is BRK.A
      { ...NOTICE, ticker: 'BRK.B' }, // another ticker
      { ...NOTICE, ticker: 'XXXX', symbol: 'XXXX' }, // out of the catalog
      { ...NOTICE, timeframe: '7m' },
      { ...NOTICE, base: '30m' }, // 2W is grouped from 1D
      { ...NOTICE, session: 'night' },
      { ...NOTICE, range: 'x'.repeat(81) },
      { ...NOTICE, reason: '<script>' },
      { ...NOTICE, count: undefined, reason: undefined },
    ]) assert.equal(noticeResponse(store, JSON.stringify(bad)).status, 400, JSON.stringify(bad));
    assert.equal(noticeResponse(store, '{').status, 400);
    assert.equal(noticeResponse(undefined, JSON.stringify(NOTICE)).status, 404);
    // Each of the 20 timeframes with its base.
    for (const [timeframe, base] of [['1m', '1m'], ['15m', '5m'], ['4h', '30m'], ['12M', '1D']]) {
      assert.equal(noticeResponse(store, JSON.stringify({ ...NOTICE, ticker: 'ZTS', symbol: 'ZTS', timeframe, base })).status, 202, timeframe);
    }
  });

  it('lists the notices by kind and symbol, newest first, and refuses invalid filters', () => {
    const answer = noticesResponse(store, new URLSearchParams('symbol=BRK.A&limit=5'));
    assert.equal(answer.status, 200);
    const body = JSON.parse(answer.body);
    assert.equal(body.notices[0].ticker, 'BRK-A');
    assert.equal(body.maxRows, 2000);
    assert.equal(body.windowMinutes, 60);
    assert.deepEqual(JSON.parse(noticesResponse(store, new URLSearchParams('kind=failure')).body).notices, []);
    for (const query of ['kind=x', 'symbol=XXXX', 'limit=0', 'limit=5000', 'limit=a']) {
      assert.equal(noticesResponse(store, new URLSearchParams(query)).status, 400, query);
    }
    assert.equal(noticesResponse(undefined, new URLSearchParams()).status, 404);
  });

  it('answers a series without bars with 404 no-bars, and a failure with 502 and its reason only', async () => {
    const state = { status: 200 };
    const fetch = async () => state.status === 200 ?
      new Response(JSON.stringify({ bars: [], next_page_token: null }), { status: 200 }) :
      new Response('{"message":"secret detail"}', { status: state.status });
    const pilot = createHistoryPilot({ headers: {}, fetch, now: () => Date.parse('2026-12-09T20:00:00Z') });
    const empty = await historyResponse(pilot, new URLSearchParams('symbol=ZTS&interval=1D'));
    assert.equal(empty.status, 404);
    assert.deepEqual(JSON.parse(empty.body), { error: 'No chart history', reason: 'no-bars' });
    assert.ok(Number(empty.headers['X-Eagle-History-TTL']) > 0);
    state.status = 403;
    const failed = await historyResponse(pilot, new URLSearchParams('symbol=AAPL&interval=1D'));
    assert.equal(failed.status, 502);
    assert.deepEqual(JSON.parse(failed.body), { error: 'Chart history unavailable', reason: 'alpaca-http-403' });
    pilot.close?.();
    assert.equal(failureReason(new Error('Alpaca HTTP 429')), 'alpaca-http-429');
    assert.equal(failureReason(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'timeout');
    assert.equal(failureReason(new Error('History exceeded the page limit')), 'page-limit');
    assert.equal(failureReason(new Error('Invalid chart history')), 'invalid-response');
    assert.equal(failureReason(new Error('Chart history adjustment keeps changing')), 'adjustment');
    assert.equal(failureReason(new Error('anything else')), 'unavailable');
  });
});

/** Calls a proxy middleware with a request whose body is `body`. */
function call(proxy, { url = '/?symbol=ZTS&interval=1D', method = 'GET', headers = {}, body } = {}) {
  return new Promise(resolve => {
    const chunks = body === undefined ? [] : [Buffer.from(body)];
    const req = { url, method, headers, async *[Symbol.asyncIterator]() { yield* chunks; } };
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
      end(text) { resolve({ status: this.status, headers: this.headers, body: text }); },
    };
    proxy(req, res);
  });
}

describe('chart notices through the dev-server proxy', () => {
  it('passes a series without bars through as 404, and a failure with its reason code only', async () => {
    const answers = [
      new Response('{"error":"No chart history","reason":"no-bars"}', { status: 404, headers: { 'X-Eagle-History-TTL': '600000' } }),
      new Response('{"error":"Chart history unavailable","reason":"alpaca-http-429"}', { status: 502 }),
      new Response('{"error":"x","reason":"<b>not a code</b>"}', { status: 502 }),
      new Response('{"error":"Unauthorized"}', { status: 401 }),
    ];
    const proxy = createHistoryProxy({ base: 'http://127.0.0.1:1', token: TOKEN, fetch: async () => answers.shift() });
    const empty = await call(proxy);
    assert.equal(empty.status, 404);
    assert.deepEqual(JSON.parse(empty.body), { error: 'No chart history', reason: 'no-bars' });
    assert.equal(empty.headers['X-Eagle-History-TTL'], '600000');
    assert.deepEqual(JSON.parse((await call(proxy)).body), { error: 'Chart history unavailable', reason: 'alpaca-http-429' });
    assert.deepEqual(JSON.parse((await call(proxy)).body), { error: 'Chart history unavailable' });
    const refused = await call(proxy);
    assert.equal(refused.status, 502);
    assert.deepEqual(JSON.parse(refused.body), { error: 'Chart history unavailable' });
  });

  it('forwards a notice with the token, and refuses other methods, other sites and a large body', async () => {
    const calls = [];
    const proxy = createHistoryProxy({ base: 'http://127.0.0.1:1', token: TOKEN, notice: true, fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response('{"ok":true,"count":1}', { status: 202 });
    } });
    const sent = await call(proxy, { url: '/', method: 'POST', body: JSON.stringify(NOTICE) });
    assert.equal(sent.status, 202);
    assert.equal(calls[0].url, 'http://127.0.0.1:1/api/chart-notice');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer ' + TOKEN);
    assert.deepEqual(JSON.parse(Buffer.from(calls[0].init.body).toString()), NOTICE);
    assert.equal((await call(proxy, { url: '/', method: 'GET' })).status, 403);
    assert.equal((await call(proxy, { url: '/', method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: '{}' })).status, 403);
    assert.equal((await call(proxy, { url: '/', method: 'POST', body: 'x'.repeat(3000) })).status, 413);
    assert.equal(calls.length, 1);
  });
});

/** A free local port. */
const freePort = () => new Promise(resolve => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** Starts the service on a file, with stand-in credentials: notices never reach Alpaca. */
async function startService(db) {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', './test/register-tsx.mjs', 'server/history-service.mjs'], {
    env: { ...process.env, ALPACA_API_KEY_ID: 'stand-in', ALPACA_API_SECRET: 'stand-in', EAGLE_HISTORY_TOKEN: TOKEN,
      EAGLE_HISTORY_DB: db, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    child.once('exit', code => reject(new Error(`service exited with ${code}`)));
    child.stdout.on('data', chunk => { if (String(chunk).includes('listening')) resolve(); });
  });
  const url = path => `http://127.0.0.1:${port}${path}`;
  const stop = () => new Promise(resolve => { child.removeAllListeners('exit'); child.once('exit', resolve); child.kill(); });
  return { url, stop };
}

describe('chart notices on the service', () => {
  it('records a notice behind the token and lists it on /stats/notices, after a restart too', async () => {
    const db = newPath();
    const auth = { Authorization: 'Bearer ' + TOKEN };
    let service = await startService(db);
    try {
      assert.equal((await fetch(service.url('/api/chart-notice'), { method: 'POST', body: JSON.stringify(NOTICE) })).status, 401);
      assert.equal((await fetch(service.url('/stats/notices'))).status, 401);
      assert.equal((await fetch(service.url('/api/chart-notice'), { headers: auth })).status, 405);
      for (let i = 0; i < 2; i++) {
        assert.equal((await fetch(service.url('/api/chart-notice'), { method: 'POST', headers: auth, body: JSON.stringify(NOTICE) })).status, 202);
      }
      assert.equal((await fetch(service.url('/api/chart-notice'), { method: 'POST', headers: auth, body: 'x'.repeat(3000) })).status, 413);
    } finally {
      await service.stop();
    }
    service = await startService(db);
    try {
      const answer = await fetch(service.url('/stats/notices?kind=empty'), { headers: auth });
      assert.equal(answer.status, 200);
      const { notices } = await answer.json();
      assert.equal(notices.length, 1);
      assert.equal(notices[0].count, 2);
      assert.equal(notices[0].ticker, 'BRK-A');
      assert.equal(notices[0].symbol, 'BRK.A');
    } finally {
      await service.stop();
    }
  });
});
