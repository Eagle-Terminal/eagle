import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createHistoryPilot } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { warehouseService, warehouseConfig, warehouseControl, capacityOf } from './warehouseService.mjs';

const env = { EAGLE_WAREHOUSE_MODE: 'recurring', EAGLE_WAREHOUSE_VOLUME_MB: '5000', EAGLE_HISTORY_DB: 'local.sqlite' };

test('maintenance is opt-in and does not create schema when off', async () => {
  const store = openHistoryStore(':memory:');
  const pilot = createHistoryPilot({ headers: {}, store, liveIntervalMs: 0 });
  const service = warehouseService({ store, pilot, config: warehouseConfig({}, 4) });
  service.start();
  assert.equal(service.snapshot().mode, 'off');
  assert.equal(store.attach(db => db.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'warehouse%'").get().n), 0);
  await service.stop();
  pilot.close();
  store.close();
  for (const extra of [{ EAGLE_WAREHOUSE_MODE: 'on' }, { EAGLE_WAREHOUSE_VOLUME_MB: '' }, { EAGLE_HISTORY_DB: ':memory:' },
    { EAGLE_WAREHOUSE_PAGES_PER_MINUTE: '99' }, { EAGLE_WAREHOUSE_PAGES_PER_MINUTE: '0' }]) {
    assert.throws(() => warehouseConfig({ ...env, ...extra }, 4));
  }
  assert.throws(() => warehouseConfig(env, 1));
  assert.equal(warehouseConfig(env, 4).pages, 60);
});

test('both filesystem usage and file quota constrain maintenance, including WAL and SHM', () => {
  const check = (used, free = 100) => capacityOf({ path: 'db', volume: 100 },
    file => ({ size: file === 'db' ? used - 2 : 1 }), () => ({ blocks: 100, bsize: 1, bavail: free }));
  for (const [percent, level] of [[60,'normal'], [61,'alert'], [75,'alert'], [76,'review'], [85,'review'], [86,'suspend']]) {
    assert.equal(check(percent).level, level);
    assert.equal(check(3, 100 - percent).level, level);
  }
  assert.equal(check(80, 10).free, 10);
  assert.equal(capacityOf({ path: 'db' }, undefined, () => { throw Error('private path'); }).level, 'unknown');
});

test('offline controls persist and capacity suspends an enabled runner before scheduling', async () => {
  const store = openHistoryStore(':memory:');
  let calls = 0;
  const pilot = createHistoryPilot({ headers: {}, fetch: () => { calls++; throw Error(); }, store, liveIntervalMs: 0 });
  const config = warehouseConfig(env, 4);
  const service = warehouseService({ store, pilot, config, capacity: () => ({ level: 'suspend' }) });
  service.start();
  await sleep(30);
  assert.equal(service.snapshot().progress.total, 0);
  await service.stop();
  assert.equal(warehouseControl(store, 'pause').state, 'paused');
  const restart = warehouseService({ store, pilot, config, capacity: () => ({ level: 'normal' }) });
  restart.start();
  await sleep(40);
  assert.equal(restart.snapshot().progress.state, 'paused');
  assert.equal(restart.snapshot().progress.total, 0, 'a persisted pause also prevents new plans');
  await restart.stop();
  assert.equal(warehouseControl(store, 'cancel').state, 'cancelled');
  assert.equal(warehouseControl(store, 'resume').state, 'running');
  assert.throws(() => warehouseControl(store, 'remove'));
  assert.equal(calls, 0);
  pilot.close();
  store.close();
});

test('real local HTTP listener protects diagnostics and exposes no write controls', { timeout: 20_000 }, async t => {
  const token = 'local-only'.repeat(4);
  const child = spawn(process.execPath, ['server/history-service.mjs'], { windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot, PORT: '0', HOST: '127.0.0.1',
      ALPACA_API_KEY_ID: 'dummy', ALPACA_API_SECRET: 'fake-secret', EAGLE_HISTORY_TOKEN: token } });
  t.after(() => child.kill());
  const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10_000) });
  const origin = 'http://' + String(line).trim().split(' ').at(-1);
  const url = origin + '/stats/warehouse';
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json();
  assert.equal(data.mode, 'off');
  assert.equal(data.traffic.pages, 0);
  assert.doesNotMatch(JSON.stringify(data), /dummy|fake-secret|local-only/);
  assert.deepEqual(await (await fetch(origin + '/health')).json(), { ok: true });
});
