import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { createHistoryPilot, newYork, seriesKey } from './historyPilot.mjs';
import { historyResponse } from './historyRoute.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { dailyAlpaca, et, wallTime } from '../test/dailyAlpaca.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-store-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} }); // Windows may still hold a WAL file.
let files = 0;
const newPath = () => join(dir, `h${++files}.sqlite`);

function pilotWith(alpaca, clock, store) {
  return createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, store, initialBars: { '1D': 300 } });
}
const body = result => JSON.parse(result.entry.json);
// The body without `revision`, which only the stored service adds.
const plain = json => { const { revision, ...rest } = JSON.parse(json); return rest; };
const window = url => [newYork(Date.parse(url.searchParams.get('start'))).date, newYork(Date.parse(url.searchParams.get('end'))).date];

describe('history store', () => {
  it('serves a stored range from SQLite with the same body as Alpaca, after a restart too', async () => {
    const path = newPath();
    const clock = { t: et('2026-12-03', '17:00') };
    const alpaca = dailyAlpaca();
    const store = openHistoryStore(path);
    const pilot = pilotWith(alpaca, clock, store);
    const reference = pilotWith(dailyAlpaca(), clock);
    const query = { before: wallTime('2023-12-07'), bars: 178 };
    const first = await pilot.range('AAPL', '1D', query);
    assert.equal(alpaca.calls.length, 1);
    assert.deepEqual(plain(first.entry.json), plain((await reference.range('AAPL', '1D', query)).entry.json), 'same contract and bars as without the store');
    assert.equal(body(first).revision, 0);
    const again = await pilot.range('AAPL', '1D', query);
    assert.equal(alpaca.calls.length, 1, 'read from SQLite');
    assert.equal(again.entry.json, first.entry.json);
    assert.equal(again.entry.pages, 0);
    store.close();

    const reopened = openHistoryStore(path);
    const restarted = pilotWith(alpaca, clock, reopened);
    const afterRestart = await restarted.range('AAPL', '1D', query);
    assert.equal(alpaca.calls.length, 1, 'the bars persist in the file');
    assert.equal(afterRestart.entry.json, first.entry.json);
    const stats = restarted.stats().series[seriesKey('AAPL', '1D')];
    assert.deepEqual([stats.upstreamCalls, stats.populatePages, stats.renewalPages], [0, 0, 0]);
    reopened.close();
  });

  it('fetches only the missing stretch below the stored bars and joins them', async () => {
    const clock = { t: et('2026-12-03', '17:00') };
    const alpaca = dailyAlpaca();
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    const reference = pilotWith(dailyAlpaca(), clock);
    await pilot.range('MSFT', '1D', { before: wallTime('2024-01-02'), bars: 100 });
    // Asks 200 before the same date: 100 are stored, the older 100 come from Alpaca with the stored overlap.
    const query = { before: wallTime('2024-01-02'), bars: 200 };
    const wider = await pilot.range('MSFT', '1D', query);
    assert.deepEqual(plain(wider.entry.json), plain((await reference.range('MSFT', '1D', query)).entry.json));
    assert.equal(alpaca.calls.length, 2);
    const [, end] = window(alpaca.calls[1]);
    assert.ok(end < '2023-08-25', 'the second fetch stops at the overlap with the stored bars, not at the request');
    assert.equal(Number(alpaca.calls[1].searchParams.get('limit')), 105, '100 missing bars plus 5 of overlap');
    assert.equal(store.spans(seriesKey('MSFT', '1D')).length, 1, 'one complete stretch');
    store.close();
  });

  it('renews a series with the new sessions only and keeps it after a restart', async () => {
    const path = newPath();
    const clock = { t: et('2026-12-02', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-02' });
    let store = openHistoryStore(path);
    let pilot = pilotWith(alpaca, clock, store);
    const first = body(await pilot.get('AAPL', '1D'));
    assert.equal(first.session, '2026-12-02');
    assert.equal(first.bars.at(-1).time, wallTime('2026-12-02'));
    const populate = pilot.stats().series[seriesKey('AAPL', '1D')].populatePages;

    clock.t = et('2026-12-04', '21:00');
    alpaca.state.published = '2026-12-04';
    const renewed = await pilot.get('AAPL', '1D');
    const bars = body(renewed).bars;
    assert.deepEqual([body(renewed).session, bars.at(-1).time, bars.length], ['2026-12-04', wallTime('2026-12-04'), 300]);
    const renewal = alpaca.calls.at(-1);
    assert.deepEqual(window(renewal), ['2026-11-25', '2026-12-04'], 'the two new sessions and five stored bars of overlap');
    assert.equal(Number(renewal.searchParams.get('limit')), 305);
    const reference = body(await pilotWith(dailyAlpaca({ published: '2026-12-04' }), clock).get('AAPL', '1D'));
    assert.deepEqual(bars, reference.bars, 'the renewed series equals a fresh load');
    const count = pilot.stats().series[seriesKey('AAPL', '1D')];
    assert.deepEqual([count.populatePages, count.renewalPages, count.resets], [populate, 1, 0]);
    store.close();

    store = openHistoryStore(path);
    const calls = alpaca.calls.length;
    pilot = pilotWith(alpaca, clock, store);
    assert.deepEqual(body(await pilot.get('AAPL', '1D')).bars, reference.bars);
    assert.equal(alpaca.calls.length, calls, 'after a restart, the newest bars come from the file');
    store.close();
  });

  it('drops the stored bars when a split adjusts the history and never mixes the two adjustments', async () => {
    const clock = { t: et('2026-12-02', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-02', split: { date: '2026-12-04', factor: 4 } });
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    const old = body(await pilot.get('MSFT', '1D'));
    await pilot.range('MSFT', '1D', { before: old.bars[0].time, bars: 1000 });
    const key = seriesKey('MSFT', '1D');
    assert.equal(store.stats().series[key], 1300);

    // The split takes effect on 2026-12-04: Alpaca now divides every older price by 4.
    clock.t = et('2026-12-04', '21:00');
    Object.assign(alpaca.state, { published: '2026-12-04' });
    alpaca.state.split.on = true;
    const fresh = dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-04', factor: 4, on: true } });
    const reference = pilotWith(fresh, clock);
    const head = body(await pilot.get('MSFT', '1D'));
    assert.deepEqual(head.bars, body(await reference.get('MSFT', '1D')).bars, 'only reajusted bars');
    const count = pilot.stats().series[key];
    assert.equal(count.resets, 1);
    assert.equal(store.info(key).resets, 1);
    assert.equal(store.stats().series[key], 300, 'the old adjustment is gone from the file');
    // Older history is loaded again, already adjusted.
    const query = { before: head.bars[0].time, bars: 1000 };
    assert.deepEqual(plain((await pilot.range('MSFT', '1D', query)).entry.json), plain((await reference.range('MSFT', '1D', query)).entry.json));
    store.close();
  });

  it('detects the split from the stored bars above a missing stretch too', async () => {
    const clock = { t: et('2026-12-04', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-04', factor: 2 } });
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    await pilot.range('AAPL', '1D', { before: wallTime('2024-01-02'), bars: 50 });
    alpaca.state.split.on = true;
    // An older range: the stored stretch above it no longer matches Alpaca.
    const query = { before: wallTime('2024-01-02'), bars: 120 };
    const result = await pilot.range('AAPL', '1D', query);
    const reference = pilotWith(dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-04', factor: 2, on: true } }), clock);
    assert.deepEqual(plain(result.entry.json), plain((await reference.range('AAPL', '1D', query)).entry.json));
    assert.equal(pilot.stats().series[seriesKey('AAPL', '1D')].resets, 1);
    store.close();
  });

  it('detects a split from a range just before the cached head and drops the head from RAM too', async () => {
    const clock = { t: et('2026-12-04', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-01', factor: 3 } });
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    const head = await pilot.get('MSFT', '1D');
    assert.equal((await pilot.get('MSFT', '1D')).state, 'hit', 'the head is cached in RAM');
    alpaca.state.split.on = true;
    // The browser asks for the bars before the oldest one it holds: where the stored stretch starts.
    const query = { before: body(head).bars[0].time, bars: 100 };
    const older = await pilot.range('MSFT', '1D', query);
    const reference = pilotWith(dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-01', factor: 3, on: true } }), clock);
    assert.deepEqual(plain(older.entry.json), plain((await reference.range('MSFT', '1D', query)).entry.json), 'adjusted bars only');
    assert.deepEqual([body(head).revision, body(older).revision], [0, 1], 'the revision tells the browser to drop what it holds');
    const again = await pilot.get('MSFT', '1D');
    assert.notEqual(again.state, 'hit', 'the old head is no longer served from RAM');
    assert.deepEqual(body(again).bars, body(await reference.get('MSFT', '1D')).bars);
    assert.equal(body(again).revision, 1);
    store.close();
  });

  it('never joins bars loaded before a concurrent reset with the reloaded ones', async () => {
    const clock = { t: et('2026-12-04', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-01', factor: 2 } });
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    const head = body(await pilot.get('AAPL', '1D'));
    await pilot.range('AAPL', '1D', { before: wallTime('2020-01-02'), bars: 50 });
    alpaca.state.split.on = true;
    // Two loads at once: one meets the stored head (and resets), the other an older stretch.
    const [near, far] = await Promise.all([
      pilot.range('AAPL', '1D', { before: head.bars[0].time, bars: 100 }),
      pilot.range('AAPL', '1D', { before: wallTime('2020-01-02'), bars: 120 }),
    ]);
    const fresh = pilotWith(dailyAlpaca({ published: '2026-12-04', split: { date: '2026-12-01', factor: 2, on: true } }), clock);
    assert.deepEqual(body(near).bars, body(await fresh.range('AAPL', '1D', { before: head.bars[0].time, bars: 100 })).bars);
    assert.deepEqual(body(far).bars, body(await fresh.range('AAPL', '1D', { before: wallTime('2020-01-02'), bars: 120 })).bars);
    assert.deepEqual([body(near).revision, body(far).revision], [1, 1]);
    store.close();
  });

  it('keeps the stored bars when Alpaca fails during a renewal and renews once it answers', async () => {
    const path = newPath();
    const clock = { t: et('2026-12-02', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-02' });
    let store = openHistoryStore(path);
    let pilot = pilotWith(alpaca, clock, store);
    const before = body(await pilot.get('AAPL', '1D'));
    await pilot.range('AAPL', '1D', { before: before.bars[0].time, bars: 200 });
    const key = seriesKey('AAPL', '1D');
    const stored = [store.stats().series[key], JSON.stringify(store.spans(key))];
    store.close();

    // Restarted on a new session while Alpaca fails: the cache is empty, the file still serves.
    clock.t = et('2026-12-03', '21:00');
    Object.assign(alpaca.state, { published: '2026-12-03', fail: true });
    store = openHistoryStore(path);
    pilot = pilotWith(alpaca, clock, store);
    const stale = await pilot.get('AAPL', '1D');
    assert.equal(stale.state, 'stale');
    assert.deepEqual(body(stale).bars, before.bars, 'the previous session, from the file');
    assert.deepEqual([store.stats().series[key], JSON.stringify(store.spans(key))], stored, 'nothing written or lost');
    const inside = await pilot.range('AAPL', '1D', { before: before.bars[100].time, bars: 50 });
    assert.equal(body(inside).bars.length, 50, 'stored ranges keep answering');
    const cut = await pilot.range('AAPL', '1D', { before: before.bars[0].time, bars: 400 });
    assert.deepEqual([body(cut).bars.length, body(cut).reachedStart], [200, false], 'the stored bars, cut short, so the browser asks again');
    await assert.rejects(pilot.range('AAPL', '1D', { before: wallTime('2018-01-02'), bars: 50 }), /HTTP 500/);
    assert.equal(pilot.stats().series[key].partial, 1);

    alpaca.state.fail = false;
    clock.t += 31_000;
    const renewed = body(await pilot.get('AAPL', '1D'));
    assert.deepEqual([renewed.session, renewed.bars.at(-1).time], ['2026-12-03', wallTime('2026-12-03')]);
    assert.equal(pilot.stats().series[key].renewalPages, 2, 'the failed call and the renewal');
    store.close();
  });

  it('takes a volume correction in the overlap without dropping the series', async () => {
    const clock = { t: et('2026-12-02', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-02' });
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    await pilot.get('AAPL', '1D');
    clock.t = et('2026-12-03', '21:00');
    Object.assign(alpaca.state, { published: '2026-12-03', volume: { date: '2026-12-02', value: 777 } });
    const bars = body(await pilot.get('AAPL', '1D')).bars;
    assert.equal(bars.find(bar => bar.time === wallTime('2026-12-02')).volume, 777);
    const count = pilot.stats().series[seriesKey('AAPL', '1D')];
    assert.deepEqual([count.corrections, count.resets], [1, 0]);
    store.close();
  });

  it('covers a renewed session to the end of its day while the clock runs from 20:30 to past midnight ET', async () => {
    const path = newPath();
    const clock = { t: et('2026-12-03', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-03' });
    let store = openHistoryStore(path);
    let pilot = pilotWith(alpaca, clock, store);
    await pilot.get('AAPL', '1D');
    // The 2026-12-04 session becomes eligible at 20:30 ET; Alpaca already holds its bar.
    clock.t = et('2026-12-04', '20:31');
    alpaca.state.published = '2026-12-04';
    const renewed = body(await pilot.get('AAPL', '1D'));
    assert.deepEqual([renewed.session, renewed.bars.at(-1).time], ['2026-12-04', wallTime('2026-12-04')]);
    const calls = alpaca.calls.length;
    const sinceEnd = alpaca.calls.at(-1).searchParams.get('end');
    assert.ok(Date.parse(sinceEnd) <= clock.t - 16 * 60_000, 'Alpaca is still asked at least 16 minutes in the past');
    const newest = { before: 4_102_444_799, bars: 5 };
    const nextDay = { before: wallTime('2026-12-05'), bars: 5 };
    for (const time of ['20:32', '20:47', '21:30', '23:15', '23:59']) {
      clock.t = et('2026-12-04', time);
      for (const query of [newest, nextDay]) {
        const range = body(await pilot.range('AAPL', '1D', query));
        assert.equal(range.bars.at(-1).time, wallTime('2026-12-04'), time);
      }
      assert.equal(alpaca.calls.length, calls, `no Alpaca call for the stored session at ${time} ET`);
    }
    store.close();
    // Reopened before midnight, then after it: the newest stretch still comes from the file.
    for (const [date, time] of [['2026-12-04', '23:30'], ['2026-12-05', '01:00']]) {
      clock.t = et(date, time);
      store = openHistoryStore(path);
      pilot = pilotWith(alpaca, clock, store);
      assert.equal(body(await pilot.get('AAPL', '1D')).bars.at(-1).time, wallTime('2026-12-04'));
      assert.equal(body(await pilot.range('AAPL', '1D', newest)).bars.at(-1).time, wallTime('2026-12-04'));
      assert.equal(alpaca.calls.length, calls, `no Alpaca call after reopening at ${date} ${time} ET`);
      store.close();
    }
  });

  it('keeps a session whose last bar is missing eligible for new attempts until the bar arrives', async () => {
    const clock = { t: et('2026-12-03', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-03' });
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    await pilot.get('MSFT', '1D');
    clock.t = et('2026-12-04', '20:31'); // The 2026-12-04 bar is late.
    const first = body(await pilot.get('MSFT', '1D'));
    assert.deepEqual([first.complete, first.bars.at(-1).time], [false, wallTime('2026-12-03')]);
    const key = seriesKey('MSFT', '1D');
    assert.ok(store.spans(key).at(-1).end < wallTime('2026-12-05'), 'not covered to the end of the day');
    // Ranges at the top keep asking Alpaca while the bar is missing.
    let calls = alpaca.calls.length;
    clock.t = et('2026-12-04', '20:40');
    await pilot.range('MSFT', '1D', { before: 4_102_444_799, bars: 5 });
    assert.equal(alpaca.calls.length, calls + 1, 'still missing: asked again');
    // The cached incomplete head is retried after 15 minutes and completes once Alpaca publishes the bar.
    alpaca.state.published = '2026-12-04';
    clock.t = et('2026-12-04', '20:47');
    const retried = body(await pilot.get('MSFT', '1D'));
    assert.deepEqual([retried.complete, retried.bars.at(-1).time], [true, wallTime('2026-12-04')]);
    calls = alpaca.calls.length;
    clock.t = et('2026-12-04', '22:00');
    await pilot.range('MSFT', '1D', { before: 4_102_444_799, bars: 5 });
    assert.equal(alpaca.calls.length, calls, 'complete: no further call');
    store.close();
  });

  it('stores an incomplete newest session only up to its newest bar', async () => {
    const clock = { t: et('2026-12-03', '21:00') };
    const alpaca = dailyAlpaca({ published: '2026-12-02' }); // The 2026-12-03 bar is late.
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(alpaca, clock, store);
    const first = await pilot.get('AAPL', '1D');
    assert.equal(body(first).complete, false);
    const key = seriesKey('AAPL', '1D');
    assert.equal(store.spans(key).at(-1).end, wallTime('2026-12-02') + 1);
    alpaca.state.published = '2026-12-03';
    clock.t += 16 * 60_000;
    const later = body(await pilot.get('AAPL', '1D'));
    assert.deepEqual([later.complete, later.bars.at(-1).time], [true, wallTime('2026-12-03')]);
    store.close();
  });

  it('adds the SQLite time to the route timing', async () => {
    const clock = { t: et('2026-12-03', '17:00') };
    const store = openHistoryStore(newPath());
    const pilot = pilotWith(dailyAlpaca(), clock, store);
    const params = new URLSearchParams({ symbol: 'AAPL', interval: '1D', before: String(wallTime('2023-12-07')), bars: '178' });
    await historyResponse(pilot, params);
    const { status, headers } = await historyResponse(pilot, params);
    assert.equal(status, 200);
    assert.match(headers['Server-Timing'], /cache;desc="range", total;dur=[\d.]+, alpaca;dur=0\.0, sqlite;dur=[\d.]+/);
    assert.equal(headers['X-Eagle-Alpaca-Pages'], '0');
    store.close();
  });
});
