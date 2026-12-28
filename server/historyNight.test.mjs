// Overnight sessions: SIP trades from 21:00 to 4:00 ET since 2026-12-06 (docs/warehouse.md, "Cobertura noturna"). The
// stored coverage may never reach past what a query could return, and what trades later must arrive with the next one.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, it } from 'node:test';
import { createHistoryPilot, CRYPTO, marketOf, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { coverageReader } from './warehouseMonitor.mjs';
import { DEFAULT_POLICY, evaluateTask, planTasks } from './warehousePolicy.mjs';
import { createWarehouseRunner } from './warehouseRunner.mjs';
import { intradayStretch } from '../src/chart/intraday.ts';
import { alpacaMarket } from '../test/alpacaMarket.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-history-night-'));
const stores = [];
after(() => {
  for (const db of stores) try { db.close(); } catch { /* Closed by its test. */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ }
});
let files = 0;
const newPath = () => join(dir, `n${++files}.sqlite`);
const et = (date, time) => { const [h, m] = time.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };
const wall = text => Date.parse(text.replace(' ', 'T') + (text.length > 10 ? ':00Z' : 'T00:00:00Z')) / 1000;
const show = time => new Date(time * 1000).toISOString().slice(0, 16).replace('T', ' ');
const LATEST = 4_102_444_799;

function setup({ at, path = newPath(), market: options } = {}) {
  const clock = { t: at };
  const market = alpacaMarket({ clock, night: true, minutesSince: '2026-12-01', ...options });
  const db = openHistoryStore(path);
  stores.push(db);
  const pilot = createHistoryPilot({ headers: {}, fetch: market.fetch, now: () => clock.t, store: db, liveIntervalMs: 0, log: () => {} });
  const times = (symbol, base, from, to) => db.edge(seriesKey(symbol, base), wall(from), wall(to), 20_000).map(bar => show(bar.time));
  const task = (symbol, base, phase = 'intraday') => [...planTasks({ now: clock.t, symbols: [symbol], mode: 'recurring', availableAfterMinutes: 30 })]
    .find(item => item.phase === phase && item.interval === base);
  /** Fills the warehouse's window of a base, block by block. */
  async function fill(symbol, base) {
    for (let i = 0; i < 20; i++) {
      const { done, block } = evaluateTask(task(symbol, base), db);
      if (done) return;
      await pilot.range(symbol, base, { ...block.options, warehouse: true });
    }
    assert.fail('the window never completed');
  }
  return { clock, market, db, pilot, times, task, fill, path };
}

describe('overnight coverage', () => {
  it('covers an evening load only to the end of the post-market and gets the whole night the next day', async () => {
    for (const base of ['1m', '5m', '30m']) {
      const { clock, db, times, fill } = setup({ at: et('2026-12-28', '21:01') });
      await fill('AAPL', base);
      assert.equal(show(db.spans(seriesKey('AAPL', base)).at(-1).end), '2026-12-28 20:00', base);
      clock.t = et('2026-12-29', '21:01');
      await fill('AAPL', base);
      const size = Number.parseInt(base, 10);
      assert.equal(times('AAPL', base, '2026-12-28 21:00', '2026-12-29').length, 180 / size, `${base}: 21:00-24:00`);
      assert.equal(times('AAPL', base, '2026-12-29', '2026-12-29 04:00').length, 240 / size, `${base}: 0:00-4:00`);
      assert.equal(times('AAPL', base, '2026-12-28 20:00', '2026-12-28 21:00').length, 0, 'nothing trades in the pause');
    }
  });

  it('gives the same bars and coverage whatever the time of the load', async () => {
    const results = [];
    for (const [date, time] of [['2026-12-28', '20:31'], ['2026-12-28', '23:59'], ['2026-12-29', '00:20'], ['2026-12-29', '11:00']]) {
      const { clock, db, times, fill } = setup({ at: et(date, time) });
      await fill('AAPL', '1m');
      const evening = [db.spans(seriesKey('AAPL', '1m')), times('AAPL', '1m', '2026-12-20', '2027-01-01').length];
      clock.t = et('2026-12-30', '01:00');
      await fill('AAPL', '1m');
      results.push(JSON.stringify([evening, db.spans(seriesKey('AAPL', '1m')), times('AAPL', '1m', '2026-12-28', '2027-01-01')]));
    }
    assert.equal(new Set(results).size, 1);
  });

  it('never asks again for the same closed session as the night goes on, on every base', async () => {
    const { clock, market, pilot } = setup({ at: et('2026-12-28', '20:31') });
    for (const base of ['1m', '5m', '30m', '1D']) await pilot.get('AAPL', base);
    const calls = market.calls.length;
    for (const [date, time] of [['2026-12-28', '21:30'], ['2026-12-28', '23:59'], ['2026-12-29', '00:20'], ['2026-12-29', '09:00']]) {
      clock.t = et(date, time);
      for (const base of ['1m', '5m', '30m', '1D']) {
        const { bars } = JSON.parse((await pilot.range('AAPL', base, { before: LATEST, bars: 50 })).entry.json);
        assert.equal(show(bars.at(-1).time).slice(0, 10), '2026-12-28');
      }
      assert.equal(market.calls.length, calls, `${date} ${time}`);
    }
  });

  it('joins the night across weekends, holidays, early closes and the change of clocks', async () => {
    // [load, next load, first night minute expected, last one]
    for (const [first, second, from, to, minutes] of [
      ['2026-12-11 21:00', '2026-12-14 21:00', '2026-12-13 21:00', '2026-12-14 04:00', 420], // Friday to Monday.
      ['2026-12-24 17:31', '2026-12-28 21:00', '2026-12-27 21:00', '2026-12-28 04:00', 420], // Early close, Christmas, weekend.
    ]) {
      const { clock, db, times, fill } = setup({ at: et(...first.split(' ')) });
      await fill('AAPL', '1m');
      const close = first.startsWith('2026-12-24') ? '2026-12-24 17:00' : '2026-12-11 20:00';
      assert.equal(show(db.spans(seriesKey('AAPL', '1m')).at(-1).end), close);
      clock.t = et(...second.split(' '));
      await fill('AAPL', '1m');
      assert.equal(times('AAPL', '1m', close, second.slice(0, 10)).length, 180);
      assert.equal(times('AAPL', '1m', from, to).length, minutes);
      assert.equal(db.spans(seriesKey('AAPL', '1m')).length, 1, 'one continuous stretch');
    }
    // The end of a session on the exchange's clock, on both sides of the change of clocks, at an early close, and before
    // its post-market is over for the feed's delay.
    const { end } = marketOf('AAPL');
    for (const [session, now, expected] of [
      ['2026-03-06', '2026-03-09T12:00:00Z', '2026-03-07T00:59:59.000Z'], // EST: 20:00 is 01:00 UTC.
      ['2026-03-09', '2026-03-10T02:00:00Z', '2026-03-09T23:59:59.000Z'], // EDT: 20:00 is 00:00 UTC.
      ['2026-10-30', '2026-10-31T02:00:00Z', '2026-10-30T23:59:59.000Z'],
      ['2026-11-02', '2026-11-03T02:00:00Z', '2026-11-03T00:59:59.000Z'],
      ['2026-11-27', '2026-11-28T02:00:00Z', '2026-11-27T21:59:59.000Z'], // Closed at 13:00: 17:00 ET.
      ['2026-12-28', '2026-12-29T01:05:00Z', '2026-12-29T00:49:00.000Z'], // 20:05 ET: only what the feed already serves.
    ]) assert.equal(new Date(end(session, Date.parse(now))).toISOString(), expected, session);
  });

  it('leaves crypto days whole, weekends included', async () => {
    const { clock, db, pilot, times } = setup({ at: Date.parse('2026-12-27T00:06:00Z') });
    await pilot.get('BTC/USD', '1m');
    assert.equal(show(db.spans(seriesKey('BTC/USD', '1m')).at(-1).end), '2026-12-27 00:00');
    clock.t = Date.parse('2026-12-28T00:06:00Z');
    await pilot.range('BTC/USD', '1m', { before: LATEST, bars: 2880 });
    assert.equal(times('BTC/USD', '1m', '2026-12-26', '2026-12-28').length, 2880);
    assert.equal(new Date(CRYPTO.end('2026-12-26', clock.t)).toISOString(), '2026-12-26T23:59:59.000Z');
  });

  it('derived bases inherit the coverage of the finer one, never more', async () => {
    const { clock, market, db, fill, times } = setup({ at: et('2026-12-28', '21:30') });
    await fill('AAPL', '1m');
    const calls = market.calls.length;
    const key = seriesKey('AAPL', '5m');
    const pilot = createHistoryPilot({ headers: {}, fetch: market.fetch, now: () => clock.t, store: db, liveIntervalMs: 0 });
    await pilot.range('AAPL', '5m', { before: LATEST, bars: 50 });
    assert.equal(market.calls.length, calls, 'built from the stored minutes');
    assert.equal(show(db.spans(key).at(-1).end), '2026-12-28 20:00');
    clock.t = et('2026-12-29', '21:30');
    await fill('AAPL', '5m');
    assert.equal(times('AAPL', '5m', '2026-12-28 21:00', '2026-12-29 04:00').length, 84);
  });

  it('fills a cold window from the first night of its oldest session, in every base, before calling it complete', async () => {
    // Smaller windows than the real ones, over the usual nights, a holiday and the first overnight session.
    const policy = { ...DEFAULT_POLICY, intraday: { ...DEFAULT_POLICY.intraday, stock: { '1m': 2, '5m': 3, '30m': 4 } } };
    const opens = { '2026-12-29': ['2026-12-27 21:00', '2026-12-23 21:00', '2026-12-22 21:00'],
      '2026-12-08': ['2026-12-06 21:00', '2026-12-04 04:00', '2026-12-03 04:00'] };
    for (const [session, starts] of Object.entries(opens)) {
      const { clock, db, pilot, times } = setup({ at: et(session, '21:01') });
      const worker = createWarehouseRunner({ store: db, pilot, now: () => clock.t, capacity: () => true, initialLoad: true, policy, symbols: ['AAPL'], availableAfterMinutes: 30 });
      for (let i = 0; i < 400 && (await worker.tick()).status !== 'complete'; i++) clock.t += 2000;
      assert.deepEqual([worker.status().load.state, worker.status().load.unresolved], ['complete', 0]);
      for (const [i, base] of ['1m', '5m', '30m'].entries()) {
        const direct = setup({ at: et(session, '21:01') });
        await direct.pilot.range('AAPL', base, { before: wall(session + ' 20:00'), after: wall(starts[i]) - 1, bars: 5000, warehouse: true });
        const expected = direct.times('AAPL', base, starts[i], session + ' 20:00');
        assert.equal(expected[0], starts[i]);
        assert.deepEqual(times('AAPL', base, starts[i], session + ' 20:00'), expected, `${session} ${base}`);
      }
    }
  });

  it('does not take a window without its first night for complete, in the validation or in the inventory', async () => {
    const { clock, db, pilot, task, fill } = setup({ at: et('2026-12-29', '21:01') });
    await pilot.range('AAPL', '1m', { before: wall('2026-12-29 20:00'), after: wall('2026-12-28 04:00') - 1, bars: 5000, warehouse: true });
    const missing = async () => (await coverageReader(db, { availableAfterMinutes: 30, now: () => clock.t, symbols: ['AAPL'] }).read()).items[0].missing;
    assert.equal(evaluateTask(task('AAPL', '1m', 'validate-recent'), db).done, false);
    assert.ok((await missing()).includes('1m'));
    await fill('AAPL', '1m');
    assert.equal(evaluateTask(task('AAPL', '1m', 'validate-recent'), db).done, true);
    assert.ok(!(await missing()).includes('1m'));
  });

  it('keeps the night out of the chart sessions', async () => {
    const { market, pilot } = setup({ at: et('2026-12-29', '21:00') });
    const { bars } = JSON.parse((await pilot.range('AAPL', '30m', { before: LATEST, after: wall('2026-12-28') - 1, bars: 200 })).entry.json);
    assert.ok(bars.some(bar => show(bar.time) === '2026-12-29 02:00'), 'the night is stored');
    for (const mode of ['regular', 'extended']) for (const minutes of [30, 60, 240]) {
      const from = wall('2026-12-28'), shown = intradayStretch(bars, minutes, mode, from, Infinity);
      const day = intradayStretch(market.chartBars('AAPL', '30Min', '2026-12-28', '2026-12-29'), minutes, mode, from, Infinity);
      assert.deepEqual(shown, day);
    }
  });
});

describe('coverage declared by earlier versions', () => {
  /** A file as an earlier version left it: Monday's evening load covered to midnight, without the night. */
  async function legacy() {
    const path = newPath();
    const first = setup({ at: et('2026-12-28', '21:01'), path });
    await first.fill('AAPL', '1m');
    await first.fill('AAPL', '5m');
    await first.pilot.get('AAPL', '1D');
    await first.pilot.get('BTC/USD', '1m');
    first.db.close();
    const raw = new DatabaseSync(path);
    raw.prepare('UPDATE spans SET end = ? WHERE end = ?').run(wall('2026-12-29'), wall('2026-12-28 20:00'));
    raw.exec('DROP TABLE IF EXISTS unverified; DROP TABLE IF EXISTS history_marks');
    const count = raw.prepare('SELECT count(*) AS n FROM bars').get().n;
    raw.close();
    return { path, count };
  }

  it('is asked again by the maintenance only, keeps every bar and does not touch the charts', async () => {
    const { path, count } = await legacy();
    const { clock, market, db, pilot, fill, times, task } = setup({ at: et('2026-12-29', '10:00'), path });
    assert.equal(db.unverified().length, 2, 'the two stock intraday series');
    for (const base of ['1m', '5m', '1D']) await pilot.range('AAPL', base, { before: LATEST, bars: 100 });
    assert.equal(market.calls.length, 0, 'an open chart asks for nothing');
    assert.equal(evaluateTask(task('AAPL', '1D', 'daily-close'), db).done, true);
    assert.equal(evaluateTask(task('AAPL', '1m'), db).done, false);
    const raw = new DatabaseSync(path, { readOnly: true });
    assert.equal(raw.prepare('SELECT count(*) AS n FROM bars').get().n, count, 'nothing removed');
    raw.close();
    clock.t = et('2026-12-29', '21:00');
    for (const base of ['1m', '5m']) await fill('AAPL', base);
    assert.equal(times('AAPL', '1m', '2026-12-28 21:00', '2026-12-29 04:00').length, 420);
    assert.equal(times('AAPL', '5m', '2026-12-28 21:00', '2026-12-29 04:00').length, 84);
    // Only what lies below the maintenance window of the minutes stays marked; nobody needs it.
    const left = db.unverified();
    assert.deepEqual(left.map(row => [row.series, show(row.end)]), [[seriesKey('AAPL', '1m'), '2026-12-27 21:00']]);
    assert.equal(db.revision(seriesKey('AAPL', '1m')), 0, 'the same prices: no new revision');
    db.close();
    const again = setup({ at: clock.t, path });
    assert.deepEqual(again.db.unverified(), left, 'marked once only');
  });

  it('is asked again in every stretch of a fragmented series, also in a file that took the first version of the mark', async () => {
    for (const marked of [false, true]) {
      const path = newPath(), key = seriesKey('AAPL', '5m');
      const old = setup({ at: et('2026-12-29', '21:00'), path });
      // Three separate stretches; the last two are within the suspect period and lost a night each.
      for (const [from, to] of [['2026-12-02', '2026-12-03'], ['2026-12-10', '2026-12-11'], ['2026-12-22', '2026-12-23']]) {
        await old.pilot.range('AAPL', '5m', { before: wall(to + ' 20:00'), after: wall(from + ' 04:00') - 1, bars: 2000, warehouse: true });
      }
      old.db.close();
      const raw = new DatabaseSync(path);
      const all = () => JSON.stringify(raw.prepare('SELECT * FROM bars ORDER BY series, time').all());
      const lose = raw.prepare('DELETE FROM bars WHERE series = ? AND time >= ? AND time < ?');
      for (const day of ['2026-12-10', '2026-12-22']) lose.run(key, wall(day + ' 21:00'), wall(day + ' 21:00') + 3 * 3600);
      raw.exec('DELETE FROM history_marks; DELETE FROM unverified');
      if (marked) {
        raw.prepare('INSERT INTO unverified VALUES (?, ?, ?)').run(key, wall('2026-12-22 04:00'), wall('2026-12-23 20:00'));
        raw.prepare('INSERT INTO history_marks VALUES (?, ?)').run('evening-coverage-2026-12-07', 'before');
      }
      const bars = all(), spans = raw.prepare('SELECT * FROM spans ORDER BY start').all();
      const first = setup({ at: et('2026-12-29', '21:00'), path });
      assert.deepEqual([all(), raw.prepare('SELECT * FROM spans ORDER BY start').all()], [bars, spans], 'marking changes no bar and no stretch');
      assert.deepEqual(first.db.unverified().map(row => [show(row.start), show(row.end)]), [['2026-12-10 04:00', '2026-12-23 20:00']]);
      assert.deepEqual(first.db.spans(key).map(span => show(span.end)), ['2026-12-03 20:00'], 'only what precedes the period is certain; the holes stay holes');
      // A chart reads the marked stretches from the file.
      for (const day of ['2026-12-11', '2026-12-23']) await first.pilot.range('AAPL', '5m', { before: wall(day + ' 16:00'), after: wall(day + ' 09:30'), bars: 50 });
      assert.equal(first.market.calls.length, 0);
      first.db.close();
      const { db, fill, task, times } = setup({ at: et('2026-12-29', '21:00'), path });
      assert.equal(db.unverified().length, 1, 'still pending after a restart');
      await fill('AAPL', '5m');
      assert.equal(evaluateTask(task('AAPL', '5m', 'validate-recent'), db).done, true);
      for (const day of ['2026-12-10', '2026-12-22']) assert.equal(times('AAPL', '5m', day + ' 21:00', show(wall(day + ' 21:00') + 7 * 3600)).length, 84, day);
      assert.equal(db.revision(key), 0, 'the same prices: no new revision');
      assert.deepEqual(db.unverified(), []);
      db.close();
      assert.deepEqual(setup({ at: et('2026-12-29', '21:00'), path }).db.unverified(), [], 'marked once only');
      raw.close();
    }
  });

  it('a stored price that differs in the stretch asked again is confirmed twice before anything changes', async () => {
    const { path } = await legacy();
    const raw = new DatabaseSync(path);
    raw.prepare("UPDATE bars SET close = close + 0.0001, high = high + 1 WHERE series = ? AND time = ?").run(seriesKey('AAPL', '1m'), wall('2026-12-28 12:00'));
    raw.close();
    const { market, db, fill } = setup({ at: et('2026-12-29', '21:00'), path });
    await fill('AAPL', '1m');
    assert.equal(db.revision(seriesKey('AAPL', '1m')), 1);
    assert.ok(db.generations().some(row => row.series === seriesKey('AAPL', '1m')), 'the replaced bars are archived');
    assert.ok(market.calls.length >= 2);
  });

  it('completes through the maintenance worker, across a restart', async () => {
    const { path } = await legacy();
    const { clock, db, pilot, times } = setup({ at: et('2026-12-29', '21:00'), path });
    const worker = () => createWarehouseRunner({ store: db, pilot, now: () => clock.t, capacity: () => true, symbols: ['AAPL'], availableAfterMinutes: 30 });
    let runner = worker();
    for (let i = 0; i < 400; i++) {
      if (i === 5) { await runner.stop(); runner = worker(); }
      await runner.tick();
      if (!runner.status().planning.length && runner.progress().total && !runner.progress().remaining) break;
      clock.t += 2000;
    }
    assert.deepEqual(Object.keys(runner.progress().byStatus), ['done'], JSON.stringify(runner.progress().failed));
    for (const [base, count] of [['1m', 180], ['5m', 36], ['30m', 6]]) {
      assert.equal(times('AAPL', base, '2026-12-28 21:00', '2026-12-29').length, count, base);
    }
  });
});
