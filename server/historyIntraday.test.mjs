import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { PRIORITY, addDays, createHistoryPilot, limiter, loadRange, newYork, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { historyLiveResponse } from './historyRoute.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';
import { groupClock } from '../src/chart/intraday.ts';

const MINUTE = 60_000;
const et = (date, clock) => { const [h, m] = clock.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };
const wall = (date, clock) => Date.parse(`${date}T${clock}:00Z`) / 1000;
const dir = mkdtempSync(join(tmpdir(), 'eagle-intraday-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold a file a moment longer. */ } });
let files = 0;

/**
 * Alpaca stand-in for minute bars: every `step` minutes of the extended day (4:00 to four hours after the close) of each
 * NYSE session, up to the clock less the SIP delay. `volumes` overrides a bar's volume by its instant (a correction);
 * `thin` symbols trade only at 9:31 and 15:59. `failWith` answers with that HTTP status.
 */
function minuteAlpaca(clock, { failWith, thin = [] } = {}) {
  const calls = [];
  const volumes = new Map();
  const state = { failWith };
  async function fetch(url) {
    calls.push(url);
    if (state.failWith) return { ok: false, status: state.failWith, json: async () => ({}) };
    const p = url.searchParams;
    const step = { '1Min': 1, '5Min': 5, '30Min': 30 }[p.get('timeframe')];
    // Only the last 40 days have bars: enough for every test, and quick to build from the 2015 start of a head request.
    const end = Math.min(Date.parse(p.get('end')), clock.t - 16 * MINUTE), start = Math.max(Date.parse(p.get('start')), end - 40 * 86_400_000);
    const all = [];
    for (const symbol of p.get('symbols').split(',')) {
      for (let day = newYork(start).date; day <= newYork(end).date; day = addDays(day, 1)) {
        const close = usRegularClose(day) ?? (new Date(day + 'T12:00:00Z').getUTCDay() % 6 ? 960 : null);
        if (!close) continue;
        // A coarser bar groups the minutes it holds, as Alpaca builds 5Min and 30Min from its 1Min bars.
        for (let bucket = 240; bucket < close + 240; bucket += step) {
          const t = newYorkInstant(day, bucket);
          if (t < start || t > end) continue;
          let bar;
          for (let minute = bucket; minute < bucket + step && newYorkInstant(day, minute) <= clock.t - 16 * MINUTE; minute++) {
            if (thin.includes(symbol) && minute !== 571 && minute !== 959) continue;
            const price = (100 + minute / 100) / (state.split ?? 1);
            const volume = volumes.get(newYorkInstant(day, minute)) ?? 1;
            if (!bar) bar = { t: new Date(t).toISOString(), o: price, h: price + 1, l: price - 1, c: price + 0.5, v: volume };
            else { bar.h = price + 1; bar.c = price + 0.5; bar.v += volume; }
          }
          if (bar) all.push({ symbol, bar });
        }
      }
    }
    if (p.get('sort') === 'desc') all.reverse();
    const offset = Number(p.get('page_token') ?? 0);
    const size = Number(p.get('limit'));
    const bars = {};
    for (const { symbol, bar } of all.slice(offset, offset + size)) (bars[symbol] ??= []).push(bar);
    return { ok: true, status: 200, json: async () => ({ bars, next_page_token: offset + size < all.length ? String(offset + size) : null }) };
  }
  return { fetch, calls, volumes, state, timeframes: () => calls.map(url => url.searchParams.get('timeframe')) };
}

function pilotAt(start, options = {}) {
  const clock = { t: start };
  const alpaca = minuteAlpaca(clock, options);
  const pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, liveIntervalMs: 0, ...options.pilot });
  return { pilot, clock, alpaca };
}

describe('Alpaca limiter', () => {
  it('serves the most urgent pages first and keeps the pages of any minute under the limit', async () => {
    const clock = { t: 0 };
    const run = limiter(4, 2, () => clock.t);
    const order = [];
    await run.page(PRIORITY.chart);
    await run.page(PRIORITY.chart);
    const background = run.page(PRIORITY.background).then(() => order.push('background'));
    const live = run.page(PRIORITY.live).then(() => order.push('live'));
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual([order, run.stats().waitingPages, run.stats().delayedPages], [[], 2, 2], 'two pages this minute, the rest wait');
    clock.t = MINUTE;
    const chart = run.page(PRIORITY.chart).then(() => order.push('chart'));
    await live;
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(order, ['live', 'chart'], 'a new minute serves the session first, then the open chart');
    clock.t = 2 * MINUTE;
    await Promise.all([run.page(PRIORITY.chart), background, chart]);
    assert.deepEqual(order, ['live', 'chart', 'background']);
    assert.equal(run.stats().peakPagesPerMinute, 2);
  });

  it('keeps the last pages of each minute for the session in progress', async () => {
    const clock = { t: 0 };
    const run = limiter(4, 3, () => clock.t, 1);
    await run.page(PRIORITY.chart);
    await run.page(PRIORITY.chart);
    let chart = false;
    const waiting = run.page(PRIORITY.chart).then(() => { chart = true; });
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(chart, false, 'the third page of the minute is the reserve');
    await run.page(PRIORITY.live); // The session takes it at once.
    clock.t = MINUTE;
    await run.page(PRIORITY.background);
    await waiting;
  });

  it('serves the chart that asked first before the next one, and withdraws a page whose signal aborts', async () => {
    const clock = { t: 0 };
    const run = limiter(4, 1, () => clock.t);
    await run.page(PRIORITY.chart);
    const [early, late] = [run.ticket(), run.ticket()];
    const order = [];
    const cancel = new AbortController();
    const withdrawn = run.page(PRIORITY.chart, { ticket: late, signal: cancel.signal }).catch(() => order.push('withdrawn'));
    const lateChart = run.page(PRIORITY.chart, { ticket: late }).then(() => order.push('late'));
    const earlyChart = run.page(PRIORITY.chart, { ticket: early }).then(() => order.push('early'));
    cancel.abort();
    await withdrawn;
    assert.equal(run.stats().waitingPages, 2, 'the withdrawn page left the queue');
    // Each new minute serves the best waiting page; the background pages asked meanwhile come last.
    for (const minute of [1, 2]) { clock.t = minute * MINUTE; void run.page(PRIORITY.background); }
    await Promise.all([earlyChart, lateChart]);
    assert.deepEqual(order, ['withdrawn', 'early', 'late'], 'the earlier ticket goes first although it asked later');
  });

  it('starts the waiting loads by priority when a place frees up', async () => {
    const run = limiter(1);
    const order = [];
    let release;
    const first = run(() => new Promise(resolve => { release = resolve; }));
    await new Promise(resolve => setTimeout(resolve, 0));
    const background = run(async () => order.push('background'), PRIORITY.background);
    const live = run(async () => order.push('live'), PRIORITY.live);
    release();
    await Promise.all([first, background, live]);
    assert.deepEqual(order, ['live', 'background']);
  });
});

describe('page time limit', () => {
  it('waiting for the minute budget does not use up the time limit of an Alpaca page', async () => {
    const fetch = async (url, { signal }) => {
      if (signal.aborted) throw signal.reason;
      return { ok: true, status: 200, json: async () => ({ bars: { SPY: [{ t: '2026-12-07T15:00:00Z', o: 1, h: 2, l: 1, c: 1.5, v: 10 }] }, next_page_token: null }) };
    };
    const result = await loadRange({ symbol: 'SPY', interval: '30m', session: '2026-12-07', now: Date.parse('2026-12-08T17:00:00Z'),
      before: Date.parse('2026-12-07T21:00:00Z') / 1000, wanted: 1, headers: {}, fetch, timeoutMs: 20, countRequest: () => {},
      beforePage: () => new Promise(resolve => setTimeout(resolve, 80)) }); // The quota wait: four time limits.
    assert.equal(result.bars.length, 1);
  });
});

describe('cancelled ranges', () => {
  it('withdraws a waiting range once every caller gave up, and keeps it while one still waits', async () => {
    const store = openHistoryStore(join(dir, `s${++files}.sqlite`));
    let open;
    const gate = new Promise(resolve => { open = resolve; });
    const clock = { t: et('2026-12-08', '12:00') };
    const alpaca = minuteAlpaca(clock);
    // QQQ holds the only place among the Alpaca loads until the gate opens.
    const fetch = async (url, init) => { if (url.searchParams.get('symbols') === 'QQQ') await gate; return alpaca.fetch(url, init); };
    const pilot = createHistoryPilot({ headers: {}, fetch, now: () => clock.t, liveIntervalMs: 0, store, maxConcurrentLoads: 1 });
    const head = JSON.parse((await pilot.get('SPY', '30m')).entry.json).bars;
    const held = pilot.get('QQQ', '30m');
    const calls = () => alpaca.calls.filter(url => url.searchParams.get('symbols') === 'SPY').length;
    const before = calls();
    const query = { before: head[0].time, bars: 300 };
    const [first, second] = [new AbortController(), new AbortController()];
    const one = pilot.range('SPY', '30m', { ...query, signal: first.signal }).catch(error => error);
    const two = pilot.range('SPY', '30m', { ...query, signal: second.signal }).catch(error => error);
    first.abort();
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(pilot.stats().totals.cancelled, 0, 'the second caller still waits');
    second.abort();
    assert.ok((await one) instanceof Error && (await two) instanceof Error);
    assert.deepEqual([pilot.stats().totals.cancelled, pilot.stats().queuedLoads], [1, 0], 'withdrawn from the queue');
    open();
    await held;
    const again = JSON.parse((await pilot.range('SPY', '30m', query)).entry.json);
    assert.equal(again.bars.length, 300, 'a new request loads the range');
    assert.equal(calls(), before + 1, 'only the new request reached Alpaca');
    pilot.close();
    store.close();
  });
});

describe('intraday bases', () => {
  it('serves the three bases for any catalog asset and refuses the grouped timeframes', async () => {
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '12:00'));
    const { entry } = await pilot.get('ZTS', '30m');
    const bars = JSON.parse(entry.json).bars;
    assert.equal(bars.length, 640, 'twenty extended sessions of 30m');
    assert.equal(bars.at(-1).time, wall('2026-12-07', '19:30'), 'up to the last closed session');
    assert.equal(bars[0].time % 1800, 0);
    assert.deepEqual(alpaca.timeframes(), ['30Min']);
    await assert.rejects(pilot.get('ZTS', '4h'), /Unsupported interval/);
  });

  it('counts a closed session of a thinly traded asset as complete, without its last minutes', async () => {
    const path = join(dir, `s${++files}.sqlite`);
    const store = openHistoryStore(path);
    const { pilot, clock, alpaca } = pilotAt(et('2026-12-08', '12:00'), { thin: ['SAFT'], pilot: { store } });
    await pilot.get('SAFT', '1m');
    const calls = alpaca.calls.length;
    clock.t += 3 * 3_600_000;
    const second = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, liveIntervalMs: 0, store });
    await second.get('SAFT', '1m');
    assert.equal(alpaca.calls.length, calls, 'a restart serves it from SQLite without asking Alpaca for the missing minutes');
    store.close();
  });

  it('builds 5m from stored 1m bars without Alpaca and asks only for what the finer base lacks', async () => {
    const store = openHistoryStore(join(dir, `s${++files}.sqlite`));
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '12:00'), { pilot: { store } });
    const minutes = JSON.parse((await pilot.get('SPY', '1m')).entry.json).bars;
    assert.equal(minutes[0].time, wall('2026-12-07', '04:00'), 'one extended session of 1m');
    const before = alpaca.calls.length;
    const five = JSON.parse((await pilot.get('SPY', '5m')).entry.json).bars;
    const fetched = alpaca.calls.slice(before);
    assert.ok(fetched.every(url => url.searchParams.get('timeframe') === '5Min'));
    assert.ok(fetched.every(url => Date.parse(url.searchParams.get('end')) <= et('2026-12-07', '04:20')),
      'Alpaca is asked only for the sessions before the stored minutes, and five bars of overlap to check the adjustment');
    const session = five.filter(bar => bar.time >= wall('2026-12-07', '04:00'));
    assert.deepEqual(session, groupClock(minutes, 5));
    assert.equal(five.length, 1920);
    assert.ok(pilot.stats().series[seriesKey('SPY', '5m')].derivedBars >= 192);
    // The derived stretch is stored as the base's own bars: a new pilot serves it without Alpaca.
    const calls = alpaca.calls.length;
    const again = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => et('2026-12-08', '12:00'), liveIntervalMs: 0, store });
    assert.deepEqual(JSON.parse((await again.get('SPY', '5m')).entry.json).bars, five);
    assert.equal(alpaca.calls.length, calls);
    store.close();
  });
});

describe('stored-only ranges', () => {
  it('serves the stored bars below a time without Alpaca, and nothing where SQLite has none', async () => {
    const store = openHistoryStore(join(dir, `s${++files}.sqlite`));
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '12:00'), { pilot: { store } });
    const head = JSON.parse((await pilot.get('SPY', '30m')).entry.json).bars;
    await pilot.range('SPY', '30m', { before: head[0].time, bars: 1000 });
    const calls = alpaca.calls.length;
    const { state, entry } = await pilot.range('SPY', '30m', { before: head[0].time, bars: 600, stored: true });
    const body = JSON.parse(entry.json);
    assert.deepEqual([state, body.bars.length, body.bars.at(-1).time < head[0].time, body.stored], ['stored', 600, true, true]);
    const older = await pilot.range('SPY', '30m', { before: body.bars[0].time - 86_400 * 200, bars: 600, stored: true });
    assert.equal(JSON.parse(older.entry.json).bars.length, 0, 'a time SQLite does not cover');
    assert.equal(alpaca.calls.length, calls, 'never Alpaca');
    store.close();
  });
});

describe('intraday split adjustment', () => {
  it('drops the three bases of a symbol together when one of them sees a new adjustment', async () => {
    const store = openHistoryStore(join(dir, `s${++files}.sqlite`));
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '12:00'), { pilot: { store } });
    await pilot.get('SPY', '1m');
    const thirty = JSON.parse((await pilot.get('SPY', '30m')).entry.json).bars;
    const stored = key => store.storedBars([seriesKey('SPY', key)])[0]?.bars ?? 0;
    assert.ok(stored('1m') > 0 && stored('30m') > 0);
    alpaca.state.split = 2; // A 2:1 split: Alpaca now answers every past price halved.
    await pilot.range('SPY', '30m', { before: thirty[0].time, bars: 100 });
    assert.equal(stored('1m'), 0, 'the 1m minutes of the old adjustment are gone, so 5m and 30m are never derived from them');
    assert.ok(JSON.parse((await pilot.get('SPY', '1m')).entry.json).bars.every(bar => bar.high < 60), 'reloaded with the new prices');
    store.close();
  });
});

describe('session in progress', () => {
  it('reports a failed refresh with its retained minutes and clears the warning after recovery', async () => {
    const { pilot, clock, alpaca } = pilotAt(et('2026-12-08', '10:00'));
    const ask = async () => JSON.parse((await historyLiveResponse(pilot, new URLSearchParams({ symbols: 'SPY' }))).body);
    const first = await ask();
    alpaca.state.failWith = 503;
    clock.t += MINUTE;
    await pilot.refreshLive();
    const stale = await ask();
    assert.deepEqual(stale.symbols.SPY, first.symbols.SPY);
    assert.deepEqual(stale.failedSymbols, ['SPY']);
    alpaca.state.failWith = undefined;
    clock.t += MINUTE;
    await pilot.refreshLive();
    const recovered = await ask();
    assert.equal(recovered.failedSymbols, undefined);
    assert.equal(recovered.symbols.SPY.through, first.symbols.SPY.through + 120);
    assert.equal(recovered.symbols.SPY.bars.length, first.symbols.SPY.bars.length + 2);
    pilot.close();
  });

  it('loads the session so far for several symbols in one request and answers the same minute from memory', async () => {
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '10:00'));
    const answers = await Promise.all(Array.from({ length: 20 }, () => pilot.live(['SPY', 'AAPL'])));
    assert.equal(alpaca.calls.length, 1, 'twenty charts of the same symbols share one request');
    assert.equal(alpaca.calls[0].searchParams.get('symbols'), 'SPY,AAPL');
    const { session, symbols } = answers[0];
    assert.equal(session, '2026-12-08');
    assert.equal(symbols.SPY.bars.length, 9 * 60 + 44 - 240 + 1, '4:00 to 9:44, sixteen minutes behind the clock');
    assert.equal(symbols.SPY.bars.at(-1).time, wall('2026-12-08', '09:44'));
    const regular = symbols.SPY.bars.filter(bar => bar.time >= wall('2026-12-08', '09:30'));
    assert.deepEqual(symbols.SPY.provisional, {
      time: wall('2026-12-08', '00:00'), open: regular[0].open, high: Math.max(...regular.map(bar => bar.high)),
      low: Math.min(...regular.map(bar => bar.low)), close: regular.at(-1).close, volume: symbols.SPY.bars.length,
    }, 'regular OHLC, the volume of every minute');
    const distinct = await pilot.live(Array.from({ length: 20 }, (_, index) => ['ZTS', 'MU', 'CAT', 'JNJ', 'NVDA', 'MSFT', 'AMZN', 'META',
      'GOOGL', 'TSLA', 'AMD', 'NFLX', 'COST', 'PEP', 'KO', 'XOM', 'CVX', 'WMT', 'HD', 'QQQ'][index]));
    assert.equal(Object.keys(distinct.symbols).length, 20);
    assert.equal(alpaca.calls.length, 2, 'twenty other symbols in one more request');
  });

  it('refreshes every held symbol once a minute with the last 15 minutes and replaces corrected bars', async () => {
    const { pilot, clock, alpaca } = pilotAt(et('2026-12-08', '10:00'));
    await pilot.live(['SPY', 'AAPL']);
    alpaca.volumes.set(et('2026-12-08', '09:40'), 50); // Alpaca corrects a minute it had published.
    clock.t += MINUTE;
    await pilot.refreshLive();
    assert.equal(alpaca.calls.length, 2);
    const refresh = alpaca.calls[1].searchParams;
    assert.equal(refresh.get('symbols'), 'SPY,AAPL');
    assert.equal(Date.parse(refresh.get('start')), et('2026-12-08', '09:29'), 'fifteen minutes before the last refresh');
    const { symbols } = await pilot.live(['SPY']);
    assert.equal(symbols.SPY.bars.at(-1).time, wall('2026-12-08', '09:45'));
    assert.equal(symbols.SPY.bars.find(bar => bar.time === wall('2026-12-08', '09:40')).volume, 50);
    assert.equal(symbols.SPY.provisional.volume, symbols.SPY.bars.length - 1 + 50, 'the corrected volume replaces the old one');
    assert.equal(pilot.stats().live.corrections, 2, 'both symbols');
    const newer = await pilot.live(['SPY'], wall('2026-12-08', '09:43'));
    assert.deepEqual(newer.symbols.SPY.bars.map(bar => bar.time), [wall('2026-12-08', '09:44'), wall('2026-12-08', '09:45')]);
  });

  it('stops refreshing a symbol no chart asked for in the last three minutes', async () => {
    const { pilot, clock, alpaca } = pilotAt(et('2026-12-08', '10:00'));
    await pilot.live(['SPY', 'AAPL']);
    clock.t += 2 * MINUTE;
    await pilot.live(['SPY']);
    clock.t += 2 * MINUTE;
    await pilot.refreshLive();
    assert.equal(alpaca.calls.at(-1).searchParams.get('symbols'), 'SPY');
    assert.equal(pilot.stats().live.symbols, 1);
    clock.t += 4 * MINUTE;
    const calls = alpaca.calls.length;
    await pilot.refreshLive();
    assert.deepEqual([alpaca.calls.length, pilot.stats().live.symbols], [calls, 0], 'nothing left to refresh');
  });

  it('keeps the minutes it holds when Alpaca fails and fills the gap once it answers', async () => {
    const { pilot, clock, alpaca } = pilotAt(et('2026-12-08', '10:00'));
    await pilot.live(['SPY']);
    alpaca.state.failWith = 500;
    clock.t += MINUTE;
    await pilot.refreshLive();
    clock.t += MINUTE;
    await pilot.refreshLive();
    assert.equal(pilot.stats().live.failures, 2);
    assert.equal((await pilot.live(['SPY'])).symbols.SPY.bars.at(-1).time, wall('2026-12-08', '09:44'));
    alpaca.state.failWith = undefined;
    clock.t += MINUTE;
    await pilot.refreshLive();
    const bars = (await pilot.live(['SPY'])).symbols.SPY.bars;
    assert.equal(bars.at(-1).time, wall('2026-12-08', '09:47'));
    assert.equal(new Set(bars.map(bar => bar.time)).size, bars.length);
    assert.equal(bars.length, 9 * 60 + 47 - 240 + 1, 'no minute missing');
  });

  it('a symbol that failed its first load is left out, and asked for again by the next chart', async () => {
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '10:00'), { failWith: 503 });
    assert.deepEqual((await pilot.live(['SPY'])).symbols, {});
    alpaca.state.failWith = undefined;
    assert.equal((await pilot.live(['SPY'])).symbols.SPY.bars.length, 9 * 60 + 44 - 240 + 1);
  });

  it('ends the shortened session at 17:00 and has no session on a holiday or once the day is stored', async () => {
    const { pilot } = pilotAt(et('2026-11-27', '17:20'));
    const { symbols } = await pilot.live(['SPY']);
    assert.equal(symbols.SPY.bars.at(-1).time, wall('2026-11-27', '16:59'));
    assert.equal(symbols.SPY.provisional.volume, 780, '4:00 to 17:00');
    assert.deepEqual(await pilotAt(et('2026-11-26', '12:00')).pilot.live(['SPY']), { session: null, symbols: {} });
    assert.deepEqual(await pilotAt(et('2026-11-27', '17:30')).pilot.live(['SPY']), { session: null, symbols: {} }, 'stored from 17:30');
    assert.deepEqual(await pilotAt(et('2026-12-08', '20:30')).pilot.live(['SPY']), { session: null, symbols: {} });
  });

  it('validates the symbols of a live request', async () => {
    const { pilot, alpaca } = pilotAt(et('2026-12-08', '10:00'));
    const status = async query => (await historyLiveResponse(pilot, new URLSearchParams(query))).status;
    assert.equal(await status('symbols=BRK.C'), 400);
    assert.equal(await status(''), 400);
    assert.equal(await status('symbols=' + Array(41).fill(0).map((_, i) => ['SPY', 'AAPL', 'MU'][i % 3] + (i > 2 ? 'X' : '')).join(',')), 400);
    assert.equal(await status('symbols=SPY&after=abc'), 400);
    assert.equal(alpaca.calls.length, 0);
    assert.equal(await status('symbols=SPY,SPY,QQQ'), 200);
  });
});
