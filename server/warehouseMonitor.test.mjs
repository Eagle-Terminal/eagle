import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openHistoryStore } from './historyStore.mjs';
import { coverageReader, historyMeasurements } from './warehouseMonitor.mjs';
import { historyEnvironment } from './historyProxy.mjs';
import { warehouseAdmin } from './warehouseAdmin.mjs';
import { seriesKey } from './historyPilot.mjs';

test('traffic is scoped, bounded and never treats replayed page headers as external calls', () => {
  const meter = historyMeasurements();
  function observe(scope, state, time, query = '', pages = 0) {
    meter.observe(scope, new URL('http://localhost/api/chart-history?symbol=CVX&interval=30m' + query), {
      status: 200, headers: { 'X-Eagle-History-Cache': state, 'X-Eagle-Alpaca-Pages': String(pages),
        'X-Eagle-History-Bars': '640', 'X-Eagle-History-Complete': 'true', 'Server-Timing': 'sqlite;dur=1' },
    }, time);
  }
  observe('production', 'hit', 1, '', 2);
  observe('production', 'miss', 2);
  observe('production', 'joined', 3, '', 1);
  observe('production', 'miss', 4, '', 1);
  observe('production', 'stored', 1, '&source=stored');
  observe('production', 'range', 1, '&priority=background');
  observe('test', 'hit', 1);
  for (let i = 0; i < 520; i++) observe('staging', 'hit', i);
  const production = meter.report('production');
  const [head, stored, background] = production.rows;
  assert.deepEqual([head.count, head.hits, head.sqlite, head.joined, head.external], [4,1,1,1,1]);
  assert.deepEqual([head.p50, head.p75, head.p95, head.max], [2,3,4,4]);
  assert.equal(stored.sqlite, 1);
  assert.equal(background.purpose, 'background');
  assert.equal(meter.report('test').rows[0].count, 1);
  assert.equal(meter.report('staging').rows[0].samples, 512);
  assert.equal(meter.report('unknown').rows.length, 0);
  assert.doesNotMatch(JSON.stringify(production), /CVX|localhost/);
  assert.equal(historyEnvironment({ VERCEL_ENV: 'preview', EAGLE_ACCESS_ENV: 'production' }), 'staging');
  assert.equal(historyEnvironment({ NODE_ENV: 'test', EAGLE_ACCESS_ENV: 'production' }), 'test');
  assert.equal(historyEnvironment({}), 'unknown');
});

test('coverage reads active policy rows in pages, shares refreshes, never writes and stops', async () => {
  const store = openHistoryStore(':memory:');
  const at = Date.parse('2026-12-26T14:00:00Z'), time = Date.parse('2026-12-24T00:00:00Z') / 1000;
  store.write(seriesKey('CVX','1D'), [{ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }],
    time, time + 86400, { date: '2026-12-24', complete: true });
  const reader = coverageReader(store, { now: () => at });
  try {
    const [first, second] = await Promise.all([reader.read(), reader.read(50)]);
    assert.equal(first.instruments, 2017);
    assert.equal(first.series, 2215);
    assert.equal(first.items.length, 50);
    assert.equal(second.offset, 50);
    assert.equal(first.dailyCurrent, 1);
    assert.equal(first.bars, 1);
    assert.deepEqual(first.items.find(row => row.symbol === 'CVX').missing, ['1m','5m','30m']);
    assert.equal(store.stats().writes, 1);
    await reader.stop();
    assert.equal(await reader.read(), null);
  } finally { store.close(); }
});

test('the administrator gate forwards only the known fields of the snapshot, with or without the newer ones', async () => {
  const env = { EAGLE_HISTORY_TOKEN: 'local-only'.repeat(4), EAGLE_HISTORY_REMOTE_URL: 'https://history.example.test', NODE_ENV: 'test' };
  const old = { now: 1, mode: 'off', capacity: {}, traffic: {}, rows: [], environment: 'test', inventory: null, growth: null };
  const ask = data => warehouseAdmin(env, 0, async () => Response.json(data));
  assert.equal((await ask(old)).mode, 'off');
  const load = { id: 'initial-1', state: 'complete' };
  const answer = await ask({ ...old, configured: 'initial', activity: 'suspended', problem: 'capacity-missing', load, loadUnavailable: false, reviews: [], unverified: 2, secret: 'x' });
  assert.deepEqual([answer.configured, answer.activity, answer.problem, answer.load, answer.loadUnavailable, answer.unverified, answer.secret],
    ['initial', 'suspended', 'capacity-missing', load, false, 2, undefined]);
  await assert.rejects(ask({ ...old, mode: 'other' }), /Invalid warehouse snapshot/);
});
