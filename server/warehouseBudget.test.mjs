import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { PRIORITY, WarehouseDeferred, addDays, createHistoryPilot, limiter, newYork, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';

const MINUTE = 60_000;
const dir = mkdtempSync(join(tmpdir(), 'eagle-warehouse-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ } });
let files = 0;

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const wallTime = date => Date.parse(date + 'T00:00:00Z') / 1000;
const deferred = retryAfterMs => error => error instanceof WarehouseDeferred && error.code === 'WAREHOUSE_DEFERRED' &&
  error.retryable === true && (retryAfterMs === undefined ? error.retryAfterMs > 0 : error.retryAfterMs === retryAfterMs);
const takePages = async (run, count, priority = PRIORITY.warehouse) => { for (let i = 0; i < count; i++) await run.page(priority); };

/** Daily bars of every weekday in the asked window, newest first, `pageSize` per page. `hold()` stops the next answers. */
function dailyFetch({ pageSize = Infinity } = {}) {
  const calls = [];
  let gate;
  async function fetch(url, { signal }) {
    calls.push(new URL(url));
    const p = new URL(url).searchParams;
    if (gate) {
      await new Promise((resolve, reject) => {
        gate.then(resolve);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
    const all = [];
    for (let day = newYork(end).date; newYorkInstant(day, 0) >= start; day = addDays(day, -1)) {
      const instant = newYorkInstant(day, 0);
      if (instant <= end && new Date(day + 'T12:00:00Z').getUTCDay() % 6) {
        all.push({ t: new Date(instant).toISOString(), o: 10, h: 11, l: 9, c: 10, v: 1 });
      }
      if (all.length > 100) break;
    }
    const offset = Number(p.get('page_token') ?? 0);
    const size = Math.min(Number(p.get('limit')), pageSize);
    const bars = { [p.get('symbols')]: all.slice(offset, offset + size) };
    return { ok: true, status: 200, json: async () => ({ bars, next_page_token: offset + size < all.length ? String(offset + size) : null }) };
  }
  const hold = () => {
    let release;
    gate = new Promise(resolve => { release = resolve; });
    return () => { gate = undefined; release(); };
  };
  return { fetch, calls, hold };
}

function setup({ pageSize, store = true, ...options } = {}) {
  const clock = { t: newYorkInstant('2026-12-03', 17 * 60) };
  const alpaca = dailyFetch({ pageSize });
  const db = store ? openHistoryStore(join(dir, `w${++files}.sqlite`)) : undefined;
  const pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, store: db, liveIntervalMs: 0, ...options });
  return { pilot, clock, alpaca, db };
}
const query = { before: wallTime('2024-01-02'), bars: 6 };
const warehouse = { ...query, warehouse: true };

describe('warehouse page budget', () => {
  it('allows 60 pages a minute by default and never more than 90', async () => {
    for (const [configured, expected] of [[undefined, 60], [500, 90], [3, 3]]) {
      const run = limiter(4, 180, () => 0, 10, configured);
      await takePages(run, expected);
      await assert.rejects(run.page(PRIORITY.warehouse), deferred(MINUTE));
      assert.equal(run.stats().warehouse.perMinute, expected);
      assert.equal(run.stats().warehouse.pagesLastMinute, expected);
      assert.equal(run.stats().warehouse.deferredPages, 1);
      await run.page(PRIORITY.chart); // Only the warehouse is out of budget.
    }
  });

  it('rolls over one page at a time and tells when to retry', async () => {
    const clock = { t: 0 };
    const run = limiter(4, 180, () => clock.t, 10, 2);
    await run.page(PRIORITY.warehouse);
    clock.t = 20_000;
    await run.page(PRIORITY.warehouse);
    clock.t = 45_000;
    await assert.rejects(run.page(PRIORITY.warehouse), deferred(15_000));
    clock.t = MINUTE;
    await run.page(PRIORITY.warehouse);
    await assert.rejects(run.page(PRIORITY.warehouse), deferred(20_000));
  });

  it('is part of the global minute and leaves the live reserve alone', async () => {
    const clock = { t: 0 };
    const run = limiter(4, 5, () => clock.t, 2, 90);
    await run.page(PRIORITY.chart);
    await takePages(run, 2);
    await assert.rejects(run.page(PRIORITY.warehouse), deferred(MINUTE));
    await takePages(run, 2, PRIORITY.live);
    assert.equal(run.stats().pagesLastMinute, 5);
  });

  it('goes after every waiting page of a higher priority', async () => {
    const clock = { t: 0 };
    const run = limiter(4, 1, () => clock.t);
    await run.page(PRIORITY.chart);
    const background = run.page(PRIORITY.background);
    clock.t = MINUTE;
    await assert.rejects(run.page(PRIORITY.warehouse), deferred(MINUTE), 'the waiting page took the new minute');
    await background;
    assert.ok(PRIORITY.warehouse > PRIORITY.background && PRIORITY.background > PRIORITY.chart && PRIORITY.chart > PRIORITY.live);
  });

  it('never waits for a load place', async () => {
    const run = limiter(1);
    let release;
    const first = run(() => new Promise(resolve => { release = resolve; }));
    await tick();
    const chart = run(async () => 'chart');
    let started = false;
    await assert.rejects(run(async () => { started = true; }, PRIORITY.warehouse), deferred(1000));
    assert.equal(run.waiting(), 1);
    release();
    await Promise.all([first, chart]);
    assert.equal(started, false);
    await run(async () => {}, PRIORITY.warehouse);
    await run(async () => {}, PRIORITY.warehouse); // The place is free as soon as a load resolves.
    assert.equal(run.stats().warehouse.deferredLoads, 1);
  });

  it('spends nothing for an aborted caller', async () => {
    const run = limiter(1, 180, () => 0, 0, 1);
    const signal = AbortSignal.abort(new Error('gone'));
    await assert.rejects(run.page(PRIORITY.warehouse, { signal }), /gone/);
    await assert.rejects(run(async () => {}, PRIORITY.warehouse, { signal }), /gone/);
    await run.page(PRIORITY.warehouse);
  });
});

describe('warehouse ranges', () => {
  it('defers without a failure while a chart of the same range is served', async () => {
    const { pilot, alpaca, db } = setup({ maxWarehousePagesPerMinute: 0 });
    const background = pilot.range('AAPL', '1D', warehouse);
    const chart = pilot.range('AAPL', '1D', query);
    await assert.rejects(background, deferred(MINUTE));
    const served = await chart;
    assert.equal(served.state, 'range', 'the chart does not join the warehouse load');
    assert.equal(served.entry.bars, 6);
    assert.equal(alpaca.calls.length, 1);
    const stats = pilot.stats();
    assert.equal(stats.totals.failures, 0);
    assert.equal(stats.alpaca.warehouse.deferredLoads, 1);
    db.close();
  });

  it('does not answer with stored bars only when the rest is deferred', async () => {
    const { pilot, db } = setup({ maxWarehousePagesPerMinute: 0 });
    await pilot.range('AAPL', '1D', query);
    await assert.rejects(pilot.range('AAPL', '1D', { ...warehouse, bars: 10 }), deferred(MINUTE));
    assert.equal(pilot.stats().totals.partial, 0);
    // What is stored needs no budget.
    assert.equal((await pilot.range('AAPL', '1D', warehouse)).entry.bars, 6);
    db.close();
  });

  it('propagates a rate limit to the warehouse while a chart keeps the stored bars', async () => {
    let limited = false;
    const upstream = dailyFetch();
    const { pilot, db } = setup({
      fetch: async (url, init) => limited ? { ok: false, status: 429 } : upstream.fetch(url, init),
      log: () => {},
    });
    await pilot.range('AAPL', '1D', query);
    limited = true;
    await assert.rejects(pilot.range('AAPL', '1D', { ...warehouse, bars: 10 }), /Alpaca HTTP 429/);
    assert.equal(pilot.stats().totals.partial, 0);
    assert.equal((await pilot.range('AAPL', '1D', { ...query, bars: 10 })).entry.bars, 6);
    assert.equal(pilot.stats().totals.partial, 1);
    db.close();
  });

  it('defers instead of waiting for a fetch of the same series', async () => {
    const { pilot, alpaca, db } = setup();
    const release = alpaca.hold();
    const chart = pilot.range('AAPL', '1D', query);
    await tick();
    await assert.rejects(pilot.range('AAPL', '1D', warehouse), deferred(1000));
    assert.equal(alpaca.calls.length, 1);
    release();
    assert.equal((await chart).entry.bars, 6);
    db.close();
  });

  it('exposes the limiter counters alone', async () => {
    const { pilot, db } = setup();
    await pilot.range('AAPL', '1D', warehouse);
    assert.deepEqual(pilot.warehouseTraffic(), pilot.stats().alpaca);
    assert.equal(pilot.warehouseTraffic().warehouse.pagesLastMinute, 1);
    db.close();
  });

  for (const store of [true, false]) {
    it(`counts every page of a load ${store ? 'with' : 'without'} a store`, async () => {
      const { pilot, alpaca, db } = setup({ pageSize: 2, store, maxWarehousePagesPerMinute: 2 });
      await assert.rejects(pilot.range('AAPL', '1D', warehouse), deferred(MINUTE));
      assert.equal(alpaca.calls.length, 2);
      assert.equal(pilot.stats().alpaca.warehouse.pagesLastMinute, 2);
      assert.equal(pilot.stats().alpaca.running, 0);
      db?.close();
    });
  }

  it('stores the pages already paid for when the budget ends, and continues below them', async () => {
    const { pilot, clock, alpaca, db } = setup({ pageSize: 5, maxWarehousePagesPerMinute: 2 });
    const key = seriesKey('AAPL', '1D'), block = { ...warehouse, bars: 14 };
    await assert.rejects(pilot.range('AAPL', '1D', block), deferred(MINUTE));
    const [span] = db.spans(key), kept = db.head(key, 20).bars;
    assert.deepEqual([kept.length, span.start], [10, kept[0].time], 'covered only from its oldest bar');
    clock.t += MINUTE;
    assert.equal((await pilot.range('AAPL', '1D', block)).entry.bars, 14);
    assert.equal(alpaca.calls.length, 4, 'two pages for the four bars left and their overlap, none repeated');
    assert.equal(db.spans(key).length, 1);
    assert.deepEqual(db.head(key, 20).bars.slice(-10), kept);
    db.close();
  });

  it('lets a chart waiting for the same series continue when the warehouse runs out', async () => {
    const { pilot, alpaca, db } = setup({ pageSize: 2, maxWarehousePagesPerMinute: 1 });
    const release = alpaca.hold();
    const background = assert.rejects(pilot.range('AAPL', '1D', warehouse), deferred(MINUTE));
    await tick();
    const chart = pilot.range('AAPL', '1D', query);
    await tick();
    assert.equal(alpaca.calls.length, 1, 'the chart waits for the fetch in flight');
    release();
    await background;
    assert.equal((await chart).entry.bars, 6);
    assert.equal(db.spans(seriesKey('AAPL', '1D')).length, 1);
    db.close();
  });

  it('never queues behind full load places holding its series', async () => {
    const { pilot, alpaca, db } = setup({ maxConcurrentLoads: 1 });
    const release = alpaca.hold();
    const other = pilot.range('MSFT', '1D', query);
    await tick();
    await assert.rejects(pilot.range('AAPL', '1D', warehouse), deferred(1000));
    const chart = pilot.range('AAPL', '1D', query);
    release();
    await other;
    assert.equal((await chart).entry.bars, 6);
    db.close();
  });

  for (const store of [true, false]) {
    it(`cancels only its own load ${store ? 'with' : 'without'} a store`, async () => {
      const { pilot, alpaca, db } = setup({ store });
      const release = alpaca.hold();
      const cancel = new AbortController();
      const background = assert.rejects(pilot.range('AAPL', '1D', { ...warehouse, signal: cancel.signal }), /no longer wanted/);
      await tick();
      const chart = pilot.range('AAPL', '1D', query);
      await tick();
      cancel.abort();
      await background;
      release();
      assert.equal((await chart).entry.bars, 6);
      assert.equal(pilot.stats().totals.failures, 0);
      db?.close();
    });
  }
});
