import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { createHistoryPilot, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { createWarehouseRunner, readLoads } from './warehouseRunner.mjs';
import { alpacaMarket } from '../test/alpacaMarket.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-warehouse-runner-'));
const stores = [];
after(() => {
  for (const db of stores) db.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ }
});

// A small policy keeps the loads quick; its mechanics are the default one's.
const POLICY = {
  version: 't1', groups: { A: ['AAPL', 'MSFT'], B: ['BTC/USD'], C: [] },
  intraday: { stock: { '30m': 2 }, crypto: { '30m': 2 } }, dailyDepth: 30, blockBars: 5000,
};
const SYMBOLS = ['AAPL', 'MSFT'];
const et = (date, hour) => newYorkInstant(date, hour * 60);
const wallTime = date => Date.parse(date + 'T00:00:00Z') / 1000;

function setup({ market: marketOptions, pilot: pilotOptions } = {}) {
  const clock = { t: et('2026-12-03', 21) }; // Thursday, after the session is final.
  const market = alpacaMarket({ clock, minutesSince: '2026-11-02', ...marketOptions });
  const db = openHistoryStore(join(dir, `r${stores.length}.sqlite`));
  stores.push(db);
  const gate = { hold: false, calls: 0 };
  const fetch = (url, init) => {
    if (!gate.hold) return market.fetch(url, init);
    gate.calls++;
    return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
  };
  const pilot = createHistoryPilot({ headers: {}, fetch, now: () => clock.t, store: db, liveIntervalMs: 0, log: () => {}, ...pilotOptions });
  const runner = (options = {}) => createWarehouseRunner({
    store: db, pilot, now: () => clock.t, capacity: () => true, policy: POLICY, symbols: SYMBOLS, ...options,
  });
  const newest = symbol => db.head(seriesKey(symbol, '1D'), 1)?.bars.at(-1)?.time;
  return { clock, market, db, pilot, runner, gate, newest };
}

/** Ticks, moving the clock, until nothing is left or `until` holds. */
async function drive(runner, clock, until, step = 2000) {
  for (let i = 0; i < 600; i++) {
    const result = await runner.tick();
    if (until ? until(result) : !runner.status().planning.length && runner.progress().remaining === 0) return result;
    clock.t += step;
  }
  assert.fail('The warehouse did not finish: ' + JSON.stringify(runner.progress()));
}

const allDone = progress => assert.deepEqual(Object.keys(progress.byStatus), ['done'], JSON.stringify(progress));
const nextTick = () => new Promise(resolve => setTimeout(resolve, 5));

describe('warehouse runner', () => {
  it('runs the recurring plan once per session and counts its pages once', async () => {
    const { clock, market, pilot, runner, newest } = setup();
    const worker = runner();
    await drive(worker, clock);
    const progress = worker.progress();
    allDone(progress);
    assert.deepEqual(Object.keys(progress.byPhase).sort(), ['daily-close', 'intraday', 'validate-recent']);
    assert.equal(progress.pages, pilot.warehouseTraffic().pagesByPriority.warehouse.pages);
    for (const symbol of SYMBOLS) assert.equal(newest(symbol), wallTime('2026-12-03'));

    const calls = market.calls.length;
    await drive(worker, clock, result => result.status === 'idle');
    const again = runner();
    await drive(again, clock, result => result.status === 'idle');
    assert.equal(market.calls.length, calls);
    assert.equal(again.progress().total, progress.total);
    assert.equal(again.status().nextSession.stock, et('2026-12-04', 20.5));
    assert.equal(again.status().wakeAt, et('2026-12-04', 20.5));
  });

  it('catches up after a weekend with one daily batch', async () => {
    const { clock, market, db, runner, newest } = setup();
    const worker = runner();
    await drive(worker, clock);
    clock.t = et('2026-12-07', 21);
    const calls = market.calls.length;
    await drive(worker, clock);
    allDone(worker.progress());
    assert.ok(market.calls.slice(calls).some(url => url.searchParams.get('symbols') === 'AAPL,MSFT'));
    for (const symbol of SYMBOLS) {
      assert.equal(newest(symbol), wallTime('2026-12-07'));
      assert.ok(db.head(seriesKey(symbol, '1D'), 10).bars.some(bar => bar.time === wallTime('2026-12-04')));
    }
  });

  it('follows each market boundary independently', async () => {
    const { clock, runner, newest } = setup();
    const symbols = ['AAPL', 'BTC/USD'];
    const worker = runner({ symbols });
    await drive(worker, clock);
    clock.t = Date.parse('2026-12-05T00:10:00Z'); // Friday's UTC day has closed; Friday's stock session is not final.
    await drive(worker, clock);
    assert.equal(newest('BTC/USD'), wallTime('2026-12-04'));
    assert.equal(newest('AAPL'), wallTime('2026-12-03'));
  });

  it('runs the authorized initial load once, records its end and never starts the recurring plan', async () => {
    const { clock, market, db, pilot, runner } = setup();
    const worker = runner({ initialLoad: true, symbols: ['AAPL'] });
    await drive(worker, clock);
    allDone(worker.progress());
    assert.ok(worker.progress().byPhase['daily-full']);
    assert.equal(worker.progress().byPhase['validate-recent'], undefined);
    assert.equal(db.spans(seriesKey('AAPL', '1D'))[0].start, 0);
    assert.equal(worker.status().state, 'running', 'the end is recorded by the next look at the queue');
    assert.equal((await worker.tick()).status, 'complete');
    const { load } = worker.status();
    assert.deepEqual([load.id, load.state, load.unresolved, load.finishedAt, load.sessions.stock], ['initial-1', 'complete', 0, clock.t, '2026-12-03']);
    assert.equal(load.pages, pilot.warehouseTraffic().pagesByPriority.warehouse.pages);
    // Neither a restart, a new session, a new policy version nor start() runs it again.
    const calls = market.calls.length, total = worker.progress().total;
    for (const [date, options] of [['2026-12-03', {}], ['2026-12-04', {}], ['2026-12-28', { policy: { ...POLICY, version: 't2' } }]]) {
      clock.t = et(date, 23);
      const again = runner({ initialLoad: true, symbols: ['AAPL'], tickMs: 1, ...options });
      again.start();
      await nextTick();
      assert.equal(again.status().running, false, 'no timer is left');
      assert.equal((await again.tick()).status, 'complete');
      assert.equal(again.progress().total, total);
    }
    assert.equal(market.calls.length, calls);
  });

  it('stops by itself on its own timer when the initial load ends', async () => {
    const { runner } = setup();
    const worker = runner({ symbols: ['AAPL'], initialLoad: true, tickMs: 1 });
    worker.start();
    for (let i = 0; i < 600 && worker.status().running; i++) await nextTick();
    assert.deepEqual([worker.status().running, worker.status().state], [false, 'complete']);
    allDone(worker.progress());
  });

  it('only a new load id runs the load again, retrying what the first one could not solve', async () => {
    const { clock, market, runner } = setup({ market: { empty: ['MSFT'] } });
    const symbols = ['AAPL', 'MSFT'];
    const first = runner({ initialLoad: true, symbols });
    await drive(first, clock, result => result.status === 'complete', 120_000);
    const { unresolved } = first.status().load;
    assert.ok(unresolved > 0 && first.progress().failed.every(task => task.symbol === 'MSFT'));
    const calls = market.calls.length;
    const second = runner({ initialLoad: true, symbols, loadId: 'initial-2' });
    await drive(second, clock, result => result.status === 'complete', 120_000);
    assert.equal(second.status().load.id, 'initial-2');
    assert.ok(market.calls.length > calls);
    assert.ok(market.calls.slice(calls).every(url => url.searchParams.get('symbols').includes('MSFT')), 'nothing complete is asked again');
    assert.throws(() => runner({ initialLoad: true, loadId: 'Carga 1' }), /Invalid warehouse load id/);
  });

  it('an initial load that crosses a session boundary ends on the new session', async () => {
    const { clock, runner, newest } = setup();
    const worker = runner({ initialLoad: true, symbols: ['AAPL', 'BTC/USD'] });
    for (let i = 0; i < 8; i++) { await worker.tick(); clock.t += 2000; }
    clock.t = et('2026-12-04', 21);
    await drive(worker, clock, result => result.status === 'complete');
    allDone(worker.progress());
    assert.deepEqual(worker.status().load.sessions, { stock: '2026-12-04', crypto: '2026-12-04' });
    assert.equal(newest('AAPL'), wallTime('2026-12-04'));
  });

  it('the recurring maintenance neither continues nor waits for an interrupted initial load', async () => {
    const { clock, market, runner } = setup();
    const symbols = ['AAPL'];
    const load = runner({ initialLoad: true, symbols });
    await drive(load, clock, result => result.status === 'worked');
    await load.stop();
    const recurring = runner({ symbols });
    await drive(recurring, clock);
    const { byPhase, held, remaining } = recurring.progress();
    assert.equal(remaining, 0);
    assert.deepEqual([byPhase['daily-depth'], byPhase['daily-full'], byPhase['validate-recent']], [{ pending: 1 }, { pending: 1 }, { done: 2 }]);
    assert.ok(held >= 3);
    assert.ok(market.calls.every(url => Number(url.searchParams.get('limit')) < 10_000));
    clock.t = et('2026-12-04', 21);
    await drive(recurring, clock);
    assert.deepEqual(recurring.progress().byPhase['daily-depth'], { pending: 1 });
    await recurring.stop();
    // Authorized again, the load continues where it was and ends.
    const resumed = runner({ initialLoad: true, symbols });
    assert.equal(resumed.status().load.startedAt, load.status().load.startedAt);
    await drive(resumed, clock, result => result.status === 'complete');
    allDone(resumed.progress());
  });

  it('adopts the markers of earlier versions', async () => {
    for (const ended of [true, false]) {
      const { clock, market, db, runner } = setup();
      db.attach(sql => {
        sql.exec('CREATE TABLE warehouse_runner (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
        const add = sql.prepare('INSERT INTO warehouse_runner VALUES (?, ?)');
        for (const market of ['stock', 'crypto']) {
          add.run(`grant|w1|${market}|*`, '1');
          if (ended) add.run(`initial|w1|${market}|*`, '2026-12-02');
        }
      });
      assert.deepEqual(readLoads(db), []);
      const worker = runner({ initialLoad: true, symbols: undefined });
      assert.equal(worker.status().state, ended ? 'complete' : 'running');
      assert.deepEqual(readLoads(db).map(item => [item.id, item.state]), [['initial-1', ended ? 'complete' : 'active']]);
      if (ended) assert.equal((await worker.tick()).status, 'complete');
      assert.equal(market.calls.length, 0);
      clock.t += 1;
    }
  });

  it('keeps a partly queued initial load across a restart', async () => {
    const { clock, runner } = setup();
    const settings = { queueSettings: { chunk: 2 }, symbols: ['AAPL'] };
    const first = runner({ ...settings, initialLoad: true });
    assert.equal((await first.tick()).status, 'planned');
    assert.deepEqual(first.status().planning, ['stock']);
    await first.stop();
    const second = runner({ ...settings, initialLoad: true });
    await drive(second, clock);
    allDone(second.progress());
    assert.ok(second.progress().byPhase.validate);
    assert.equal(second.status().load.startedAt, first.status().load.startedAt, 'the same load');
  });

  it('plans no deep work without authorization', async () => {
    const { clock, runner } = setup();
    const worker = runner({ symbols: ['AAPL'] });
    await drive(worker, clock);
    for (const phase of ['daily-depth', 'daily-full', 'validate']) assert.equal(worker.progress().byPhase[phase], undefined);
  });

  it('does nothing without safe capacity or while users are waiting', async () => {
    const { market, pilot, runner } = setup();
    for (const capacity of [undefined, () => false, () => 'yes', () => { throw new Error('unknown'); }]) {
      assert.equal((await runner({ capacity }).tick()).status, 'busy');
    }
    const busy = { ...pilot, warehouseTraffic: () => ({ ...pilot.warehouseTraffic(), waiting: 1 }) };
    const worker = runner({ pilot: busy });
    assert.equal((await worker.tick()).status, 'busy');
    assert.equal(worker.progress().total, 0);
    assert.equal(worker.progress().leased, false);
    assert.equal(market.calls.length, 0);
  });

  it('does not repeat work committed before a crash', async () => {
    const { clock, market, pilot, runner } = setup();
    let commit;
    const committed = new Promise(resolve => { commit = resolve; });
    const crashing = runner({ symbols: ['AAPL'], pilot: { ...pilot, async range(...args) {
      await pilot.range(...args);
      commit();
      return new Promise(() => {}); // The process dies before settling.
    } } });
    for (let i = 0; i < 50; i++) {
      if (await Promise.race([crashing.tick().then(() => false), committed.then(() => true)])) break;
      assert.ok(i < 49, 'crash point not reached');
    }
    const calls = market.calls.length;
    clock.t += 61_000;
    const second = runner({ symbols: ['AAPL'] });
    await drive(second, clock, undefined, 10_000);
    allDone(second.progress());
    const daily = market.calls.slice(calls).filter(url => url.searchParams.get('timeframe') === '1Day');
    assert.equal(daily.length, 0);
  });

  it('charges a provider refusal and backs the whole worker off on HTTP 429', async () => {
    const { clock, market, runner } = setup();
    const worker = runner();
    market.state.failWith = 429;
    const result = await drive(worker, clock, item => item.error !== undefined);
    assert.equal(result.error, 'http-429');
    assert.ok(worker.status().wakeAt >= clock.t + 60_000);
    assert.equal(worker.progress().failed[0].attempts, 1);
    const calls = market.calls.length;
    clock.t += 30_000;
    assert.equal((await worker.tick()).status, 'idle');
    assert.equal(market.calls.length, calls);
    market.state.failWith = undefined;
    clock.t = worker.status().wakeAt + 1;
    await drive(worker, clock);
    allDone(worker.progress());
  });

  it('waits for the page budget instead of spinning', async () => {
    const { clock, market, runner } = setup({ pilot: { maxWarehousePagesPerMinute: 0 } });
    const worker = runner();
    const result = await drive(worker, clock, item => item.error !== undefined);
    assert.equal(result.error, 'deferred');
    assert.ok(worker.status().wakeAt >= clock.t + 60_000);
    assert.equal(worker.progress().failed.length, 0);
    assert.equal((await worker.tick()).status, 'idle');
    assert.equal(market.calls.length, 0);
  });

  it('keeps the pages of a block larger than the budget, with the same result as an ample one', async () => {
    const results = [];
    for (const maxWarehousePagesPerMinute of [2, 90]) {
      const { clock, market, db, runner, pilot } = setup({ pilot: { maxWarehousePagesPerMinute, fetch: undefined } });
      // Alpaca may split an answer in more pages than its limit suggests.
      const paged = createHistoryPilot({ headers: {}, now: () => clock.t, store: db, liveIntervalMs: 0, log: () => {}, maxWarehousePagesPerMinute,
        fetch: async (url, init) => {
          const small = new URL(url);
          small.searchParams.set('limit', String(Math.min(400, Number(small.searchParams.get('limit')))));
          return market.fetch(small, init);
        } });
      const worker = runner({ initialLoad: true, symbols: ['AAPL'], pilot: paged });
      await drive(worker, clock, result => result.status === 'complete', 10_000);
      allDone(worker.progress());
      const key = seriesKey('AAPL', '1D');
      results.push([JSON.stringify([db.spans(key), db.head(key, 5000).bars]), market.calls.length]);
      pilot.close();
    }
    assert.equal(results[0][0], results[1][0]);
    // Continuing a block repeats its overlap, never its pages.
    assert.ok(results[0][1] <= results[1][1] + 4, results.map(item => item[1]).join(' × '));
  });

  it('pauses on a refused credential, from individual loads and from batches', async () => {
    const { clock, market, runner } = setup();
    const worker = runner();
    await drive(worker, clock);
    clock.t = et('2026-12-07', 21);
    market.state.failWith = 401;
    const calls = market.calls.length;
    await drive(worker, clock, () => worker.status().state === 'paused', 10_000);
    assert.equal(market.calls.length - calls, 1); // No credential probe.
    assert.equal((await worker.tick()).status, 'paused');
    market.state.failWith = undefined;
    worker.resume();
    await drive(worker, clock, undefined, 10_000);
    allDone(worker.progress());

    const fresh = setup({ market: { state: { failWith: 403 } } });
    const other = fresh.runner();
    await drive(other, fresh.clock, () => other.status().state === 'paused');
    assert.equal(fresh.market.calls.length, 1);
  });

  it('never completes a symbol the provider does not have, and gives up after bounded attempts', async () => {
    const { clock, market, runner } = setup({ market: { empty: ['MSFT'] } });
    const worker = runner();
    await drive(worker, clock, undefined, 120_000);
    const progress = worker.progress();
    assert.ok(progress.byStatus.exhausted > 0);
    assert.ok(progress.failed.every(task => task.symbol === 'MSFT'));
    const asked = market.calls.filter(url => url.searchParams.get('symbols') === 'MSFT').length;
    assert.ok(asked <= progress.byStatus.exhausted * 5, String(asked));
  });

  it('runs one tick at a time and aborts it on stop and cancel', async () => {
    const { clock, runner, gate } = setup();
    const worker = runner({ symbols: ['AAPL'] });
    gate.hold = true;
    const hang = async () => {
      const before = gate.calls;
      for (let i = 0; i < 50; i++) {
        const job = worker.tick();
        assert.equal(worker.tick(), job);
        await nextTick();
        if (gate.calls > before) return { job };
        await job;
        clock.t += 2000;
      }
    };
    let { job } = await hang();
    await worker.stop();
    assert.equal((await job).status, 'aborted');
    assert.equal(worker.progress().leased, false);
    assert.equal(worker.progress().byStatus.running, undefined);
    assert.equal(worker.progress().failed.length, 0);

    clock.t += 2000;
    ({ job } = await hang());
    worker.cancel();
    assert.equal((await job).status, 'aborted');
    assert.ok(worker.progress().byStatus.cancelled > 0);
    assert.equal((await worker.tick()).status, 'cancelled');

    gate.hold = false;
    worker.resume();
    await drive(worker, clock);
    allDone(worker.progress());
  });

  it('persists Retry-After, doubles subsequent waits and limits repeated rejections', async () => {
    let calls = 0;
    const { runner, clock } = setup({ pilot: { fetch: async () => ({
      ok: false, status: 429, headers: new Headers({ 'Retry-After': ++calls === 1 ? '240' : '5' }),
    }) } });
    const opts = { symbols: ['AAPL'], queueSettings: { maxAttempts: 2 } };
    const first = runner(opts);
    await drive(first, clock, item => item.error === 'http-429');
    assert.equal(first.progress().cooldownMs, 240_000);
    clock.t += 61_000;
    const second = runner(opts);
    assert.equal((await second.tick()).status, 'idle');
    assert.equal(calls, 1);
    clock.t += 179_000;
    assert.equal((await second.tick()).error, 'http-429');
    assert.ok(second.progress().cooldownMs >= 120_000);
    assert.equal(second.progress().byStatus.exhausted, 1);
  });

  for (const [name, symbols, granted] of [
    ['does not extend an initial grant to another symbol', ['MSFT'], false],
    ['does not extend an initial grant to a larger subset', ['AAPL', 'MSFT'], false],
    ['does not extend an initial grant to the recurring mode', ['AAPL'], false],
    ['resumes an initial grant for the same subset after a restart', ['AAPL'], true],
  ]) {
    it(name, async () => {
      const { clock, runner } = setup();
      runner({ symbols: ['AAPL'], initialLoad: true });
      const restarted = runner({ symbols, initialLoad: granted });
      await drive(restarted, clock);
      const progress = restarted.progress();
      allDone(progress);
      assert.ok(progress.total > 0);
      if (granted) assert.ok(progress.byPhase['daily-full']);
      else for (const phase of ['daily-depth', 'daily-full', 'validate']) assert.equal(progress.byPhase[phase], undefined);
    });
  }

  it('keeps a pause across a restart', async () => {
    const { market, runner } = setup();
    const first = runner();
    first.pause();
    assert.equal((await first.tick()).status, 'paused');
    const second = runner();
    for (let i = 0; i < 5 && second.status().state !== 'paused'; i++) await second.tick();
    assert.equal(second.status().state, 'paused');
    assert.equal(market.calls.length, 0);
  });

  it('works on its own timer between start and stop', async () => {
    const { runner } = setup();
    const worker = runner({ symbols: ['AAPL'], tickMs: 1 });
    worker.start();
    worker.start();
    for (let i = 0; i < 400 && !(worker.progress().total && !worker.progress().remaining); i++) await nextTick();
    await worker.stop();
    allDone(worker.progress());
    assert.equal(worker.status().running, false);
  });
});
