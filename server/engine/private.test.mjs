import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alertWorker, openPrivateStore } from './private/store.mjs';
import { createPrivateRoute, privateOwners } from './private/route.mjs';
import { createWebServer } from '../web.mjs';

const rule = { symbol: 'BTCUSD', direction: 'above', price: 100, id: 'my-rule' };
const workspace = (rules = [rule]) => ({ version: 4, folders: [], looseDashboards: [], assetAlerts: rules, journalTrades: [{ note: 'private' }] });
const at = Date.parse('2026-12-16T10:00:00Z');
const bar = (i, close, volume = 100) => ({ time: at / 1000 + i * 60, close, volume });
const feed = (...bars) => ({ 'BTC/USD': { bars } });

test('private workspace, conflicts, alert cursors and one-time completion survive restart and repeated bars', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'eagle-users-'));
  const path = join(dir, 'users.sqlite');
  let now = at;
  let db = openPrivateStore(path, () => now);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const a = workspace([{ ...rule, duration: 'once' }]);
  assert.equal(db.save('a', 0, a).rev, 1);
  assert.equal(db.save('a', 0, workspace([])).status, 409);
  assert.deepEqual(db.read('a').workspace, a);
  assert.deepEqual(db.read('b'), { rev: 0 });
  assert.equal(db.save('b', 0, workspace([{ ...rule, conditions: [{ field: 'VOLUME', direction: 'above', value: 120 }] }])).rev, 1);
  assert.deepEqual(db.symbols(), ['BTC/USD']);
  now += 60000;
  db.consume(feed(bar(0, 98)));
  db.close(); db = openPrivateStore(path, () => now);
  now += 300000;
  const repeated = feed(bar(0, 98), bar(1, 102), bar(2, 99), bar(3, 104, 150));
  let calls = 0;
  const worker = alertWorker(db, { live: async symbols => {
    calls++; assert.deepEqual(symbols, ['BTC/USD']); return { symbols: repeated };
  } });
  await Promise.all([worker.tick(), worker.tick()]);
  assert.equal(calls, 1);
  assert.equal(worker.stats().delivered, 2);
  assert.equal(db.read('a').workspace.assetAlerts[0].completed, true);
  assert.equal(db.read('a').rev, 2);
  assert.equal(db.events('a', 0)[0].trigger.price, 102);
  assert.equal(db.events('b', 0)[0].trigger.price, 104);
  assert.equal(db.events('a', db.events('a', 0)[0].seq).length, 0);
  db.close(); db = openPrivateStore(path, () => now, new Set(['a']));
  assert.deepEqual(db.symbols(), []);
  db.close(); db = openPrivateStore(path, () => now);
  assert.equal(db.consume(repeated), 0);
  assert.equal(db.events('a', 0).length, 1);
  assert.equal(db.events('b', 0).length, 1);
  assert.equal(db.save('b', 1, workspace([])).status, 200);
  assert.deepEqual(db.symbols(), []);
});

test('unsupported, paused and expired alerts stay out of the worker and saved rules cannot fire retroactively', t => {
  let now = at;
  const db = openPrivateStore(':memory:', () => now);
  t.after(() => db.close());
  const result = db.save('a', 0, workspace([rule, { ...rule, id: 'paused', enabled: false },
    { ...rule, id: 'expired', expiresAt: now - 1 }, { ...rule, id: 'field', conditions: [{ field: 'MA200', value: 5, direction: 'above' }] }]));
  assert.equal(result.monitoring, 1); assert.equal(result.unsupported, 1);
  assert.equal(db.consume(feed(bar(-2, 98), bar(-1, 102))), 0);
  assert.equal(db.save('a', 1, workspace([{ ...rule, price: -1 }])).status, 400);
  assert.equal(db.read('a').rev, 1);
});

async function listen(t, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
test('real web proxy requires an independent user key, scopes reads, rejects stale writes and never caches private bytes', async t => {
  const store = openPrivateStore(':memory:');
  t.after(() => store.close());
  const secret = 'a'.repeat(48), other = 'b'.repeat(48), token = 's'.repeat(48);
  const digest = s => createHash('sha256').update(s).digest('hex');
  const keys = privateOwners(JSON.stringify({ one: digest(secret), two: digest(other) }));
  const handler = createPrivateRoute({ keys, store });
  const base = await listen(t, createServer((req, res) => {
    assert.equal(req.headers.authorization, 'Bearer ' + token);
    return handler(req, res);
  }));
  const url = await listen(t, createWebServer({ base, token })) + '/api/private-workspace';
  const client = (key, body, suffix = '') => fetch(url + suffix, { method: body ? 'POST' : 'GET',
    headers: { 'X-Eagle-Private': key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  assert.equal((await client('bad')).status, 401);
  assert.equal((await client(token)).status, 401);
  const payload = { workspace: workspace(), rev: 0, owner: 'two' };
  const saved = await client(secret, payload);
  assert.equal(saved.status, 200);
  assert.match(saved.headers.get('cache-control'), /no-store/);
  assert.equal((await client(secret, payload)).status, 409);
  assert.deepEqual(await (await client(other, undefined, '?owner=one')).json(), { rev: 0 });
  assert.deepEqual((await (await client(secret)).json()).workspace, workspace());
  assert.equal((await client(secret, undefined, '?after=-1')).status, 400);
  assert.equal((await client(secret, { rev: 1, workspace: { ...workspace(), text: 'a'.repeat(3900000) } })).status, 413);
});

test('a delayed US minute is final only after the feed reaches its end, including after a cursor advance', t => {
  let now = Date.parse('2026-12-16T14:29Z');
  const db = openPrivateStore(':memory:', () => now);
  t.after(() => db.close());
  db.save('desk', 0, workspace([{ ...rule, symbol: 'AAPL' }]));
  now = Date.parse('2026-12-16T15:00Z');
  const time = Date.parse('2026-12-16T09:30Z') / 1000;
  const data = { AAPL: { through: time + 90, bars: [{ time, close: 99 }, { time: time + 60, close: 102 }] } };
  assert.equal(db.consume(data), 0);
  data.AAPL.through = time + 120;
  assert.equal(db.consume(data), 1);
  assert.equal(db.events('desk', 0)[0].trigger.at, Date.parse('2026-12-16T14:32Z'));
  assert.equal(db.consume(data), 0);
});
