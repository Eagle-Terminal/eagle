import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHistoryPilot, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { warehouseService, warehouseConfig, warehouseSettings, warehouseControl, capacityOf } from './warehouseService.mjs';
import { createWarehouseRunner } from './warehouseRunner.mjs';
import { alpacaMarket } from '../test/alpacaMarket.mjs';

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

test('a configuration that cannot be used turns only the maintenance off, with a code and no values', () => {
  for (const [extra, problem, configured] of [
    [{ EAGLE_WAREHOUSE_MODE: 'segredo-123' }, 'mode-invalid', 'invalid'], [{ EAGLE_WAREHOUSE_MODE: '' }, 'mode-invalid', 'invalid'],
    [{ EAGLE_WAREHOUSE_VOLUME_MB: undefined }, 'capacity-missing', 'recurring'], [{ EAGLE_WAREHOUSE_VOLUME_MB: ' ' }, 'capacity-missing', 'recurring'],
    [{ EAGLE_WAREHOUSE_VOLUME_MB: '5 GB' }, 'capacity-invalid', 'recurring'], [{ EAGLE_WAREHOUSE_VOLUME_MB: '-5000' }, 'capacity-invalid', 'recurring'],
    [{ EAGLE_WAREHOUSE_VOLUME_MB: '0' }, 'capacity-invalid', 'recurring'], [{ EAGLE_WAREHOUSE_PAGES_PER_MINUTE: 'x' }, 'pages-invalid', 'recurring'],
    [{ EAGLE_HISTORY_DB: undefined }, 'database-missing', 'recurring'], [{ EAGLE_HISTORY_DB: ':memory:' }, 'database-missing', 'recurring'],
    [{ EAGLE_WAREHOUSE_MODE: 'initial', EAGLE_WAREHOUSE_LOAD_ID: 'Carga 1' }, 'load-id-invalid', 'initial'],
  ]) {
    const settings = warehouseSettings({ ...env, ...extra }, 4);
    assert.deepEqual([settings.mode, settings.problem, settings.configured], ['off', problem, configured]);
    assert.doesNotMatch(JSON.stringify(settings), /segredo/);
  }
  assert.equal(warehouseSettings(env, 1).problem, 'slots-insufficient');
  assert.deepEqual([warehouseSettings(env, 4).problem, warehouseSettings(env, 4).loadId, warehouseSettings(env, 4).volume], [undefined, 'initial-1', 5_000_000_000]);
  assert.deepEqual([warehouseSettings({}, 4).mode, warehouseSettings({}, 4).problem, warehouseSettings({}, 4).configured], ['off', undefined, 'off']);
});

// A stored file, a simulated provider and a clock: the charts must work whatever happens to the warehouse.
const dir = mkdtempSync(join(tmpdir(), 'eagle-warehouse-service-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ } });
let files = 0;
function setup(t, { prepare } = {}) {
  const clock = { t: newYorkInstant('2026-12-03', 21 * 60) };
  const market = alpacaMarket({ clock, minutesSince: '2026-11-02' });
  const store = openHistoryStore(join(dir, `s${++files}.sqlite`));
  prepare?.(store);
  const pilot = createHistoryPilot({ headers: {}, fetch: market.fetch, now: () => clock.t, store, liveIntervalMs: 0, log: () => {} });
  t.after(() => { pilot.close(); store.close(); });
  const logs = [];
  const service = (config = {}, options = {}) => warehouseService({ store, pilot, availableAfterMinutes: 30, log: line => logs.push(line),
    config: { ...warehouseConfig(env, 4), ...config }, capacity: () => ({ level: 'normal', bytes: 1 }), ...options });
  const chartWorks = async symbol => {
    for (const interval of ['1D', '30m']) assert.ok((await pilot.get(symbol, interval)).entry.bars > 0);
    assert.equal((await pilot.quotes([symbol], ['price'])).rows.length, 1);
  };
  return { clock, market, store, pilot, service, logs, chartWorks };
}

test('charts keep working through every failure of the warehouse, which never starts and says why', async t => {
  const broken = store => store.attach(db => db.exec('CREATE TABLE warehouse_tasks (id TEXT)'));
  for (const [name, options, problem] of [
    ['configuration', { settings: warehouseSettings({ ...env, EAGLE_WAREHOUSE_VOLUME_MB: '' }, 4) }, 'capacity-missing'],
    ['queue', { prepare: broken }, 'queue-unavailable'],
    ['capacity read', { capacity: () => { throw new Error('EACCES /secret/path'); } }, 'capacity-unread'],
    ['capacity answer', { capacity: () => undefined }, 'capacity-unread'],
    ['capacity full', { capacity: () => ({ level: 'suspend', percent: 91 }) }, 'capacity-full'],
  ]) {
    const { market, service, chartWorks, logs } = setup(t, options);
    const warehouse = service(options.settings, options.capacity && { capacity: options.capacity });
    warehouse.start();
    await sleep(40);
    const snapshot = warehouse.snapshot();
    assert.deepEqual([snapshot.problem, snapshot.activity], [problem, 'suspended'], name);
    assert.equal(market.calls.length, 0, name + ': no load without a confirmed place for it');
    assert.equal(snapshot.progress?.total ?? 0, 0);
    await chartWorks('AAPL');
    assert.doesNotMatch(JSON.stringify([snapshot, logs]), /secret|EACCES/);
    await warehouse.stop();
  }
});

test('repeated internal errors stop the worker, not the process, and a restart tries again', async t => {
  const { store, pilot, clock, chartWorks } = setup(t);
  const logs = [];
  const options = { pilot, now: () => clock.t, capacity: () => true, symbols: ['AAPL'], availableAfterMinutes: 30, errorMs: 1, log: line => logs.push(line) };
  // Plans are stored, but every claim fails.
  const queueless = { ...store, attach: factory => store.attach(db => {
    const queue = factory(db);
    return queue.claim ? { ...queue, claim() { throw Object.assign(new Error('disk I/O error at /secret/path'), { errcode: 778 }); } } : queue;
  }) };
  const worker = createWarehouseRunner({ ...options, store: queueless });
  let result;
  for (let i = 0; i < 20 && result?.status !== 'failed'; i++) { result = await worker.tick(); clock.t += 60_000; }
  assert.deepEqual([result.status, result.error, worker.status().state, worker.status().failure], ['failed', 'sqlite-10', 'failed', 'sqlite-10']);
  assert.equal(logs.length, 5);
  assert.doesNotMatch(logs.join(), /secret/);
  worker.start();
  await sleep(20);
  assert.equal((await worker.tick()).status, 'failed');
  await chartWorks('MSFT');
  const restarted = createWarehouseRunner({ ...options, store });
  assert.notEqual((await restarted.tick()).status, 'failed');
  await restarted.stop();
});

test('the snapshot tells the mode, the activity and the load apart', async t => {
  const { service, store, clock, pilot } = setup(t);
  const off = service({ mode: 'off' });
  assert.deepEqual([off.snapshot().configured, off.snapshot().activity, off.snapshot().problem, off.snapshot().load], ['off', 'off', null, null]);
  const initial = service({ mode: 'initial' });
  assert.deepEqual([initial.snapshot().activity, initial.snapshot().load.state], ['off', 'interrupted'], 'authorized, not started');
  initial.start();
  for (let i = 0; i < 100 && !initial.snapshot().progress.total; i++) await sleep(5);
  assert.deepEqual([initial.snapshot().configured, initial.snapshot().activity, initial.snapshot().load.state], ['initial', 'working', 'active']);
  await initial.stop();
  // Its own mode is gone, so the load shows as interrupted: with the maintenance off, and while the recurring one works.
  assert.deepEqual([off.snapshot().activity, off.snapshot().load.state, off.snapshot().load.id], ['off', 'interrupted', 'initial-1']);
  const recurring = service();
  recurring.start();
  await sleep(20);
  assert.deepEqual([recurring.snapshot().load.state, recurring.snapshot().mode], ['interrupted', 'recurring']);
  assert.ok(['working', 'yielding'].includes(recurring.snapshot().activity));
  await recurring.stop();
  // The whole catalog in one database is a simulation; here only the recorded end matters.
  store.attach(db => db.exec(`UPDATE warehouse_runner SET value = json_set(value, '$.state', 'complete', '$.finishedAt', json_extract(value, '$.startedAt') + 5,
    '$.unresolved', 2, '$.sessions', json('{"stock":"2026-12-03","crypto":"2026-12-03"}')) WHERE key LIKE 'load|%'`));
  const ended = service({ mode: 'initial' });
  ended.start();
  assert.deepEqual([ended.snapshot().activity, ended.snapshot().load.state, ended.snapshot().load.unresolved, ended.snapshot().runner.running],
    ['complete', 'complete', 2, false]);
  assert.equal(off.snapshot().load.state, 'complete');
  assert.ok(clock && pilot);
});

test('a missing, damaged and valid load record are told apart, and damage alone is not a suspension', async t => {
  const valid = { id: 'initial-1', version: 'w1', state: 'complete', startedAt: 5, finishedAt: 9, unresolved: 0, pages: 3,
    sessions: { stock: '2026-12-02', crypto: '2026-12-02' } };
  const put = (store, value) => store.attach(db => {
    db.exec('CREATE TABLE IF NOT EXISTS warehouse_runner (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    db.prepare('INSERT OR REPLACE INTO warehouse_runner VALUES (?, ?)').run('load|initial-1|*', value);
  });
  const brief = ({ activity, problem, load, loadUnavailable }) => [activity, problem, load?.state ?? null, loadUnavailable];
  const { store, service, chartWorks } = setup(t);
  const off = service({ mode: 'off' });
  assert.deepEqual(brief(off.snapshot()), ['off', null, null, false], 'no record');
  for (const damaged of ['', '{bad-json', 'null', '{}', '"x"', ...[{ state: 'other' }, { sessions: null }, { sessions: [] }, { pages: undefined },
    { finishedAt: null }, { id: 'other' }].map(change => JSON.stringify({ ...valid, ...change }))]) {
    put(store, damaged);
    assert.deepEqual(brief(off.snapshot()), ['off', 'load-unread', null, true], damaged);
    assert.doesNotMatch(JSON.stringify(off.snapshot()), /bad-json/);
  }
  put(store, JSON.stringify({ ...valid, pages: 'segredo-123' }));
  assert.doesNotMatch(JSON.stringify(off.snapshot()), /segredo/);
  put(store, JSON.stringify({ ...valid, note: 'segredo-123' }));
  assert.deepEqual([off.snapshot().load.state, JSON.stringify(off.snapshot()).includes('segredo')], ['complete', false], 'only known fields leave');
  put(store, '');
  // The maintenance does not need that record and goes on; the initial load does, and never writes over it.
  const recurring = service();
  recurring.start();
  for (let i = 0; i < 100 && !recurring.snapshot().progress.total; i++) await sleep(5);
  assert.deepEqual(brief(recurring.snapshot()).slice(1), ['load-unread', null, true]);
  assert.ok(['working', 'yielding'].includes(recurring.snapshot().activity));
  await recurring.stop();
  const initial = service({ mode: 'initial' });
  initial.start();
  assert.deepEqual(brief(initial.snapshot()), ['suspended', 'load-unread', null, true]);
  assert.equal(store.attach(db => db.prepare('SELECT value FROM warehouse_runner WHERE key = ?').get('load|initial-1|*').value), '');
  await chartWorks('AAPL');
  put(store, JSON.stringify(valid));
  assert.deepEqual(brief(off.snapshot()), ['off', null, 'complete', false]);
});

test('a load whose record changes under it stops at once, says why and leaves the record as it is', async t => {
  const { store, pilot, service, market, chartWorks } = setup(t);
  // The plan of the stocks, which the service would spread over many ticks, is already queued.
  const planner = createWarehouseRunner({ store, pilot, capacity: () => true, initialLoad: true, availableAfterMinutes: 30 });
  while (!planner.status().load.sessions.stock) assert.equal((await planner.tick()).status, 'planned');
  const initial = service({ mode: 'initial' });
  store.attach(db => db.exec("UPDATE warehouse_runner SET value = '' WHERE key LIKE 'load|%'"));
  initial.start();
  for (let i = 0; i < 400 && initial.snapshot().activity !== 'failed'; i++) await sleep(5);
  const { activity, problem, load, loadUnavailable, runner } = initial.snapshot();
  assert.deepEqual([activity, problem, load, loadUnavailable, runner.running], ['failed', 'load-unread', null, true, false]);
  assert.equal(store.attach(db => db.prepare("SELECT value FROM warehouse_runner WHERE key LIKE 'load|%'").get().value), '');
  assert.equal(market.calls.length, 0);
  await initial.stop();
  await chartWorks('AAPL');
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

test('the real process serves stored charts with an invalid warehouse, and still refuses a bad main configuration', { timeout: 30_000 }, async t => {
  const token = 'local-only'.repeat(4), path = join(dir, 'process.sqlite');
  const store = openHistoryStore(path), time = Date.parse('2026-12-24T00:00:00Z') / 1000;
  store.write(seriesKey('CVX', '1D'), [{ time, open: 1, high: 1, low: 1, close: 1, volume: 5 }], 0, time + 86400, { date: '2026-12-24', complete: true });
  store.close();
  const run = extra => {
    const child = spawn(process.execPath, ['server/history-service.mjs'], { windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot, PORT: '0', HOST: '127.0.0.1', EAGLE_HISTORY_DB: path,
        ALPACA_API_KEY_ID: 'dummy', ALPACA_API_SECRET: 'fake-secret', EAGLE_HISTORY_TOKEN: token, ...extra } });
    t.after(() => child.kill());
    return child;
  };
  for (const [extra, problem] of [[{ EAGLE_WAREHOUSE_MODE: 'initial' }, 'capacity-missing'],
    [{ EAGLE_WAREHOUSE_MODE: 'fake-secret', EAGLE_WAREHOUSE_VOLUME_MB: '5000' }, 'mode-invalid']]) {
    const child = run(extra);
    const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10_000) });
    const origin = 'http://' + String(line).trim().split(' ').at(-1);
    const headers = { Authorization: 'Bearer ' + token };
    const chart = await fetch(origin + `/api/chart-history?symbol=CVX&interval=1D&before=${time + 86400}&bars=5&source=stored`, { headers });
    assert.equal((await chart.json()).bars.length, 1);
    const data = await (await fetch(origin + '/stats/warehouse', { headers })).json();
    assert.deepEqual([data.mode, data.activity, data.problem, data.traffic.pages], ['off', 'suspended', problem, 0]);
    assert.ok(data.inventory.series > 0);
    assert.doesNotMatch(JSON.stringify(data), /dummy|fake-secret|local-only/);
    child.kill();
    await once(child, 'exit');
  }
  const [code] = await once(run({ EAGLE_HISTORY_TOKEN: 'short' }), 'exit', { signal: AbortSignal.timeout(10_000) });
  assert.equal(code, 1);
  // A main database that is not one still stops the service: it must not hide behind the warehouse.
  const [broken] = await once(run({ EAGLE_HISTORY_DB: dir }), 'exit', { signal: AbortSignal.timeout(10_000) });
  assert.notEqual(broken, 0);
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
