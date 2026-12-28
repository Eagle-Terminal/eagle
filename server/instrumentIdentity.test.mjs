// Tickers that belonged to another instrument (instrumentIdentity.mjs): what the registry says, how the store keeps the
// older bars without serving them, and what happens to a ticker nobody has reviewed.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, it } from 'node:test';
import { createHistoryPilot, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { identityBreak, lastSession, LISTINGS, listingEnd, listingStart, LONG_GAP_DAYS, PLACEHOLDER_RUN, reviewed } from './instrumentIdentity.mjs';
import { evaluateTask, nyClose, planTasks } from './warehousePolicy.mjs';
import { createWarehouseRunner } from './warehouseRunner.mjs';
import { HISTORY_SYMBOLS } from '../src/chart/historyUniverse.ts';
import { alpacaMarket } from '../test/alpacaMarket.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-identity-'));
const stores = [];
after(() => {
  for (const db of stores) try { db.close(); } catch { /* Closed by its test. */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ }
});
let files = 0;
const newPath = () => join(dir, `i${++files}.sqlite`);
const wall = date => Date.parse(date + 'T00:00:00Z') / 1000;
const dateOf = time => new Date(time * 1000).toISOString().slice(0, 10);
const LATEST = 4_102_444_799;

function setup({ path = newPath(), at = newYorkInstant('2026-12-28', 21 * 60), store = true, market: options } = {}) {
  const clock = { t: at };
  const market = alpacaMarket({ clock, ...options });
  const db = store ? openHistoryStore(path) : undefined;
  if (db) stores.push(db);
  const pilot = createHistoryPilot({ headers: {}, fetch: market.fetch, now: () => clock.t, store: db, liveIntervalMs: 0, log: () => {} });
  const range = async (symbol, bars = 5000, options) =>
    JSON.parse((await pilot.range(symbol, '1D', { before: LATEST, bars, ...options })).entry.json);
  const runner = symbols => createWarehouseRunner({ store: db, pilot, now: () => clock.t, capacity: () => true, symbols, initialLoad: true, availableAfterMinutes: 30 });
  return { clock, market, db, pilot, range, runner, path };
}
const total = (path, symbol) => {
  const raw = new DatabaseSync(path, { readOnly: true });
  try { return raw.prepare('SELECT count(*) AS n, min(time) AS first FROM bars WHERE series = ?').get(seriesKey(symbol, '1D')); }
  finally { raw.close(); }
};
async function drive(runner, clock) {
  for (let i = 0; i < 400; i++) {
    await runner.tick();
    const { total, remaining } = runner.progress();
    if (!runner.status().planning.length && total && !remaining) return runner.progress();
    clock.t += 5000;
  }
  assert.fail(JSON.stringify(runner.progress()));
}

describe('registry of listings', () => {
  it('holds only catalog tickers and trading days', () => {
    for (const [symbol, entry] of Object.entries(LISTINGS)) {
      assert.ok(HISTORY_SYMBOLS.includes(symbol), symbol);
      assert.ok(['reused', 'relisted', 'continuous', 'delisted'].includes(entry.kind), symbol);
      assert.equal(['reused', 'relisted'].includes(entry.kind), entry.since !== undefined, symbol);
      for (const date of [entry.since, entry.last].filter(Boolean)) {
        assert.equal(new Date(date).toISOString().slice(0, 10), date);
        if (date >= '2025') assert.notEqual(nyClose(date), null, `${symbol} ${date} is a session`);
      }
    }
    assert.equal(listingStart('DRAM'), wall('2026-04-02'));
    assert.deepEqual([listingStart('AAPL'), listingStart('NBIS'), listingStart('BTC/USD'), listingStart(undefined)], [0, 0, 0, 0]);
    assert.deepEqual([listingEnd('IRDM'), lastSession('IRDM', '2026-12-28'), lastSession('IRDM', '2026-12-01'), lastSession('AAPL', '2026-12-28')],
      ['2026-12-16', '2026-12-16', '2026-12-01', '2026-12-28']);
    assert.deepEqual(['NBIS', 'NESR', 'PS', 'IRDM', 'AAPL', 'constructor'].map(reviewed), [true, true, true, false, false, false]);
  });

  it('finds a break by a long gap or a long run of placeholder bars, never by a price jump', () => {
    const series = (from, count, price = 10, volume = 5) => Array.from({ length: count }, (_, i) =>
      ({ time: wall(from) + i * 86_400, open: price, high: volume ? price + 1 : price, low: price, close: price, volume }));
    assert.equal(identityBreak('AAPL', []), undefined);
    assert.equal(identityBreak('AAPL', [...series('2020-01-01', 30), ...series('2020-01-31', 30, 5000)]), undefined, 'a jump alone');
    const gap = days => identityBreak('AAPL', [...series('2020-01-01', 1), ...series(dateOf(wall('2020-01-01') + days * 86_400), 3)]);
    assert.equal(gap(LONG_GAP_DAYS), undefined);
    assert.deepEqual([gap(LONG_GAP_DAYS + 1).kind, gap(LONG_GAP_DAYS + 1).index], ['long-gap', 1]);
    const run = (count, tail) => [...series('2020-01-01', 5), ...series('2020-01-06', count, 7, 0), ...series('2021-01-01', tail).map(b => ({ ...b, time: b.time - 366 * 86_400 + (5 + count) * 86_400 }))];
    assert.equal(identityBreak('AAPL', run(PLACEHOLDER_RUN - 1, 3)), undefined);
    const found = identityBreak('AAPL', run(PLACEHOLDER_RUN, 3));
    assert.deepEqual([found.kind, found.index], ['placeholders', 5 + PLACEHOLDER_RUN]);
    assert.equal(identityBreak('AAPL', run(PLACEHOLDER_RUN, 0)), undefined, 'a halt still going on is not a change of hands');
    assert.equal(identityBreak('AAPL', run(PLACEHOLDER_RUN, 0), true).index, 5 + PLACEHOLDER_RUN);
    assert.equal(identityBreak('NBIS', run(200, 3)), undefined, 'already reviewed');
    // The newest break wins.
    assert.equal(identityBreak('AAPL', [...run(40, 3), ...series('2024-01-01', 2)]).kind, 'long-gap');
  });
});

describe('a reused ticker', () => {
  const PS = { listed: { PS: '2019-01-02' }, halted: { PS: ['2021-04-06', '2026-04-29'] } };

  it('never asks for or serves the older instrument, on charts, batches and the initial load', async () => {
    for (const store of [true, false]) {
      const { market, range, pilot, db } = setup({ store, market: PS });
      const { bars, reachedStart } = await range('PS', 750);
      assert.deepEqual([dateOf(bars[0].time), reachedStart], ['2026-04-29', true]);
      const head = JSON.parse((await pilot.get('PS', '1D')).entry.json);
      assert.deepEqual([dateOf(head.bars[0].time), head.reachedStart], ['2026-04-29', true]);
      const { rows } = await pilot.quotes(['PS', 'AAPL'], ['price', 'sma200']);
      assert.equal(rows.find(row => row.symbol === 'PS').values.sma200, null, 'too few bars of its own for the average');
      assert.notEqual(rows.find(row => row.symbol === 'AAPL').values.sma200, null);
      for (const url of market.calls.filter(url => url.searchParams.get('symbols') === 'PS')) {
        assert.ok(Date.parse(url.searchParams.get('start')) >= newYorkInstant('2026-04-29', 0));
      }
      if (!db) continue;
      const calls = market.calls.length;
      await range('PS', 5000);
      assert.equal(market.calls.length, calls, 'the start of the listing is known: nothing older is asked');
      for (const phase of ['daily-depth', 'daily-full', 'validate']) {
        const task = [...planTasks({ now: newYorkInstant('2026-12-28', 21 * 60), symbols: ['PS'] })].find(item => item.phase === phase);
        assert.equal(evaluateTask(task, db).done, true, phase);
      }
      assert.deepEqual(db.review(), []);
    }
  });

  it('keeps the bars an earlier version stored in the file, recoverable, and stops serving them', async () => {
    const path = newPath(), key = seriesKey('PS', '1D');
    openHistoryStore(path).close();
    const raw = new DatabaseSync(path);
    const add = raw.prepare('INSERT INTO bars VALUES (?, ?, 20, 21, 19, 20, 100)');
    for (const date of ['2021-04-01', '2021-04-05', '2026-04-29', '2026-04-30']) add.run(key, wall(date));
    raw.prepare('INSERT INTO spans VALUES (?, 0, ?)').run(key, wall('2026-05-01'));
    raw.close();
    const { db } = setup({ path });
    const own = [wall('2026-04-29'), wall('2026-04-30')];
    assert.deepEqual(db.read(key, wall('2026-05-01'), undefined, 10).bars.map(bar => bar.time), own);
    assert.deepEqual(db.head(key, 10).bars.map(bar => bar.time), own);
    assert.deepEqual(db.edge(key, 0, LATEST, 10, true).map(bar => bar.time), own);
    assert.deepEqual(db.storedBars([key]).map(row => [row.bars, row.first]), [[2, own[0]]]);
    assert.deepEqual(db.read(key, wall('2021-05-01'), undefined, 10), { span: { start: 0, end: wall('2021-05-01') }, bars: [], low: 0 });
    // A write of the older instrument is refused; the four stored bars remain.
    db.write(key, [{ time: wall('2020-01-02'), open: 1, high: 1, low: 1, close: 1, volume: 1 }], 0, wall('2021-01-01'));
    assert.deepEqual({ ...total(path, 'PS') }, { n: 4, first: wall('2021-04-01') });
  });

  it('a delisted instrument is complete at its last session', async () => {
    const { market, db, clock, range, runner } = setup({ market: { halted: { IRDM: ['2026-12-17', '2027-12-31'] } } });
    assert.equal((await range('IRDM', 5)).bars.at(-1).time, wall('2026-12-16'));
    const progress = await drive(runner(['IRDM']), clock);
    assert.deepEqual(progress.byStatus, { done: 4 }, JSON.stringify(progress.failed));
    assert.equal(db.info(seriesKey('IRDM', '1D')).complete, 1);
    const calls = market.calls.length;
    clock.t = newYorkInstant('2026-12-29', 21 * 60);
    const task = [...planTasks({ now: clock.t, symbols: ['IRDM'], mode: 'recurring' })];
    assert.ok(task.every(item => evaluateTask(item, db).done), 'the maintenance asks nothing more');
    assert.equal(market.calls.length, calls);
  });

  it('a reviewed halt keeps one continuous history', async () => {
    const { db, range } = setup({ market: { listed: { NBIS: '2020-01-02' }, halted: { NBIS: ['2023-10-24', '2024-10-21', 18.94] } } });
    const { bars } = await range('NBIS');
    assert.equal(dateOf(bars[0].time), '2020-01-02');
    assert.ok(bars.some(bar => bar.volume === 0));
    assert.deepEqual(db.review(), []);
  });
});

describe('a ticker nobody reviewed', () => {
  for (const [name, price, kind] of [['a long gap', undefined, 'long-gap'], ['placeholder bars', 9.5, 'placeholders']]) {
    const options = { listed: { CVX: '2018-01-02' }, halted: { CVX: ['2022-03-01', '2025-03-03', price] } };

    it(`${name}: only its own growth stops, and the rest of the plan completes`, async () => {
      const { clock, market, db, runner, range, path } = setup({ market: options });
      const progress = await drive(runner(['CVX', 'A', 'MMM']), clock);
      assert.deepEqual(progress.failed.map(task => [task.symbol, task.phase, task.reason]).sort(),
        ['daily-depth', 'daily-full', 'validate'].map(phase => ['CVX', phase, 'identity-review']).sort());
      const [review] = db.review();
      assert.deepEqual([review.symbol, review.kind, dateOf(review.at), review.cut], ['CVX', kind, '2025-03-03', 1]);
      assert.equal(total(path, 'CVX').first, wall('2025-03-03'), 'nothing of the older instrument was stored');
      const calls = market.calls.length;
      const { bars, reachedStart } = await range('CVX');
      assert.deepEqual([dateOf(bars[0].time), reachedStart, market.calls.length], ['2025-03-03', true, calls]);
      assert.equal(dateOf((await range('A')).bars[0].time), '2016-01-04');
    });

    it(`${name}: charts and quote batches stop at the break too, with and without a store`, async () => {
      for (const store of [true, false]) {
        const { pilot, db, range } = setup({ store, market: options });
        const { rows } = await pilot.quotes(['CVX', 'A'], ['price', 'sma200']);
        assert.equal(rows.length, 2);
        assert.equal(dateOf((await range('CVX')).bars[0].time), '2025-03-03');
        if (db) assert.equal(db.review('CVX').cut, 1);
        const other = setup({ store, market: options });
        const head = JSON.parse((await other.pilot.get('CVX', '1D')).entry.json);
        assert.deepEqual([dateOf(head.bars[0].time), head.reachedStart], ['2025-03-03', true]);
      }
    });
  }

  it('a company back from a long halt keeps the history already stored, and waits for review', async () => {
    for (const price of [undefined, 9.5]) {
      const market = { halted: { CVX: ['2026-06-01', '2026-11-02', price] } };
      const first = setup({ at: newYorkInstant('2026-10-30', 21 * 60), market });
      const before = (await first.range('CVX', 300)).bars;
      const count = total(first.path, 'CVX').n;
      first.db.close();
      const { db, range, path, clock, runner } = setup({ path: first.path, market });
      const { bars } = await range('CVX', 300);
      assert.ok(bars.some(bar => bar.time <= before.at(-1).time) && bars.at(-1).time === wall('2026-12-28'), 'one history');
      assert.ok(total(path, 'CVX').n > count, 'nothing removed');
      assert.equal(db.review('CVX')?.cut, 0, 'recorded for review');
      const progress = await drive(runner(['CVX']), clock);
      assert.ok(progress.failed.some(task => task.reason === 'identity-review'));
    }
  });
});
