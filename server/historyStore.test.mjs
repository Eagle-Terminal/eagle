import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { addDays, createHistoryPilot, newYork, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { historyResponse } from './historyRoute.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

const et = (date, clock) => { const [h, m] = clock.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };
const wallTime = date => Date.parse(`${date}T00:00:00Z`) / 1000;
const dir = mkdtempSync(join(tmpdir(), 'eagle-store-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} }); // Windows may still hold a WAL file.
let files = 0;
const newPath = () => join(dir, `h${++files}.sqlite`);

const DAYS = [];
// Outside the NYSE calendar, any weekday is a session.
for (let day = '2016-01-04'; day <= '2026-12-31'; day = addDays(day, 1)) {
  const close = usRegularClose(day); // null on a holiday, undefined outside the calendar.
  if (close === undefined ? new Date(day + 'T12:00:00Z').getUTCDay() % 6 !== 0 : close !== null) DAYS.push(day);
}

/**
 * Daily Alpaca stand-in with prices that differ every day. `split` ({ date, factor }) adjusts every bar before `date`
 * once `split.on` is set: prices divided and volume multiplied, as Alpaca's split adjustment does. `published` is the
 * newest day it holds, `fail` answers HTTP 500, `volume` overrides the volume of one day ({ date, value }).
 */
function dailyAlpaca(state = {}) {
  const calls = [];
  async function fetch(url) {
    calls.push(url);
    if (state.fail) return { ok: false, status: 500, json: async () => ({}) };
    const p = url.searchParams;
    const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
    const symbol = p.get('symbols');
    const all = [];
    DAYS.forEach((day, i) => {
      const t = et(day, '00:00');
      if (t < start || t > end || day > (state.published ?? '2099-01-01')) return;
      const factor = state.split?.on && day < state.split.date ? state.split.factor : 1;
      const base = (symbol === 'MSFT' ? 200 : 100) + i * 0.25;
      const price = x => Math.round(x / factor * 1e4) / 1e4;
      const volume = state.volume?.date === day ? state.volume.value : 1000 + i;
      all.push({ t: new Date(t).toISOString(), o: price(base), h: price(base + 2), l: price(base - 2), c: price(base + 1), v: volume * factor });
    });
    all.reverse();
    const offset = Number(p.get('page_token') ?? 0);
    const size = Math.min(10_000, Number(p.get('limit')));
    const next = offset + size < all.length ? String(offset + size) : null;
    return { ok: true, status: 200, json: async () => ({ bars: { [symbol]: all.slice(offset, offset + size) }, next_page_token: next }) };
  }
  return { fetch, calls, state };
}

function pilotWith(alpaca, clock, store) {
  return createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, store, initialBars: { '1D': 300 } });
}
const body = result => JSON.parse(result.entry.json);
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
    assert.equal(first.entry.json, (await reference.range('AAPL', '1D', query)).entry.json, 'same contract and bars as without the store');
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
    assert.equal(wider.entry.json, (await reference.range('MSFT', '1D', query)).entry.json);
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
    assert.equal((await pilot.range('MSFT', '1D', query)).entry.json, (await reference.range('MSFT', '1D', query)).entry.json);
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
    assert.equal(result.entry.json, (await reference.range('AAPL', '1D', query)).entry.json);
    assert.equal(pilot.stats().series[seriesKey('AAPL', '1D')].resets, 1);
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
