import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays, availableAt, closedSession, createHistoryPilot, newYork, newYorkInstant } from './historyPilot.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

const MINUTE = 60_000;
const et = (date, clock) => { const [h, m] = clock.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };
const iso = ms => new Date(ms).toISOString();

/**
 * Alpaca stand-in: bars for every NYSE day in [start, end], published through `published`, `pageSize` bars a page.
 * Hourly bars run from 04:00 ET to the last post-market hour (19:00, or 16:00 after an early close).
 * `cutoff` ({ date, hour, symbols }) withholds that day's hourly bars after `hour` for the listed symbols.
 */
function fakeAlpaca({ pageSize = 250, published = '2099-01-01', delayMs = 0, failWith, cutoff } = {}) {
  const calls = [];
  const options = { cutoff, failWith };
  async function fetch(url) {
    calls.push(url.toString());
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    if (options.failWith) return { ok: false, status: options.failWith, json: async () => ({}) };
    const p = url.searchParams;
    const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
    const all = [];
    for (const symbol of p.get('symbols').split(',')) {
      for (let day = newYork(start).date; day <= newYork(end).date; day = addDays(day, 1)) {
        const close = usRegularClose(day);
        if (day > published || !close) continue;
        let lastHour = (close + 240) / 60 - 1;
        const cut = options.cutoff;
        if (cut?.date === day && cut.symbols.includes(symbol)) lastHour = Math.min(lastHour, cut.hour);
        const times = p.get('timeframe') === '1Day' ? [et(day, '00:00')] :
          Array.from({ length: lastHour - 3 }, (_, i) => et(day, `${4 + i}:00`));
        for (const t of times) if (t >= start && t <= end) all.push({ symbol, bar: { t: iso(t), o: 10, h: 11, l: 9, c: 10.5, v: 100 } });
      }
    }
    const offset = Number(p.get('page_token') ?? 0);
    const page = all.slice(offset, offset + pageSize);
    const bars = {};
    for (const { symbol, bar } of page) (bars[symbol] ??= []).push(bar);
    const next = offset + pageSize < all.length ? String(offset + pageSize) : null;
    return { ok: true, status: 200, json: async () => ({ bars, next_page_token: next }) };
  }
  return { fetch, calls, options };
}

const newestBars = entry => {
  const bars = JSON.parse(entry.json);
  return Object.fromEntries(Object.entries(bars).map(([symbol, series]) => [symbol, series.at(-1).time]));
};
// Chart times are New York wall-clock instants written as UTC.
const wallTime = (date, clock) => Date.parse(`${date}T${clock}:00Z`) / 1000;

function pilotAt(start, alpaca, options = {}) {
  const clock = { t: start };
  const pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, ...options });
  return { pilot, clock, count: interval => pilot.stats().intervals[interval] };
}

describe('closed session calendar', () => {
  it('waits for the post-market and the availability margin', () => {
    assert.equal(closedSession(et('2026-12-03', '17:00')).date, '2026-12-02');
    assert.equal(closedSession(et('2026-12-03', '20:29')).date, '2026-12-02');
    assert.equal(closedSession(et('2026-12-03', '20:30')).date, '2026-12-03');
    assert.equal(closedSession(et('2026-12-04', '09:00')).date, '2026-12-03');
    assert.equal(closedSession(et('2026-12-03', '17:00')).nextChange, et('2026-12-03', '20:30'));
  });

  it('keeps Friday through the weekend', () => {
    for (const at of [et('2026-12-05', '12:00'), et('2026-12-06', '23:00'), et('2026-12-07', '20:29')]) {
      assert.equal(closedSession(at).date, '2026-12-04');
      assert.equal(closedSession(at).nextChange, et('2026-12-07', '20:30'));
    }
  });

  it('skips Thanksgiving and uses the early close on the next day', () => {
    assert.equal(closedSession(et('2026-11-26', '21:00')).date, '2026-11-25');
    assert.equal(closedSession(et('2026-11-26', '21:00')).nextChange, et('2026-11-27', '17:30'));
    assert.equal(closedSession(et('2026-11-27', '17:29')).date, '2026-11-25');
    assert.equal(closedSession(et('2026-11-27', '17:30')).date, '2026-11-27');
    assert.equal(closedSession(et('2026-11-30', '10:00')).date, '2026-11-27');
  });

  it('follows daylight saving changes and a configured margin', () => {
    assert.equal(availableAt('2026-03-06'), Date.parse('2026-03-07T01:30:00Z'));
    assert.equal(availableAt('2026-03-09'), Date.parse('2026-03-10T00:30:00Z'));
    assert.equal(closedSession(et('2026-12-03', '20:30'), 60).date, '2026-12-02');
  });

  it('refuses dates outside the calendar', () => {
    assert.throws(() => closedSession(Date.parse('2028-03-01T12:00:00Z')), /does not cover/);
  });
});

describe('history pilot', () => {
  it('groups both symbols across Alpaca pages in one batch per interval', async () => {
    const alpaca = fakeAlpaca({ pageSize: 200 });
    const { pilot, count } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const { entry, state } = await pilot.get('1h');
    assert.equal(state, 'miss');
    const bars = JSON.parse(entry.json);
    assert.deepEqual(Object.keys(bars), ['AAPL', 'MSFT']);
    assert.equal(bars.AAPL.length, bars.MSFT.length);
    assert.equal(entry.bars, bars.AAPL.length * 2);
    assert.equal(entry.pages, Math.ceil(entry.bars / 200));
    assert.ok(entry.pages > 2);
    assert.equal(count('1h').upstreamCalls, entry.pages);
    assert.equal(count('1D').upstreamCalls, 0);
    // Every request asks for both symbols, and later pages carry the previous page token.
    assert.ok(alpaca.calls.every(call => new URL(call).searchParams.get('symbols') === 'AAPL,MSFT'));
    assert.deepEqual(alpaca.calls.map(call => new URL(call).searchParams.get('page_token')).slice(0, 3), [null, '200', '400']);
    assert.equal(newYork(Date.parse(new URL(alpaca.calls[0]).searchParams.get('end'))).date, '2026-12-02');
    assert.equal(entry.session, '2026-12-02');
    assert.equal(entry.complete, true);
  });

  it('ends the request at least 16 minutes in the past', async () => {
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-03', '20:30'), alpaca);
    await pilot.get('1D');
    assert.equal(Date.parse(new URL(alpaca.calls[0]).searchParams.get('end')), et('2026-12-03', '20:14'));
  });

  it('shares one load among concurrent charts', async () => {
    const alpaca = fakeAlpaca({ delayMs: 20 });
    const { pilot, count } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const results = await Promise.all(Array.from({ length: 8 }, () => pilot.get('1D')));
    assert.deepEqual(results.map(result => result.state).sort(), ['joined', 'joined', 'joined', 'joined', 'joined', 'joined', 'joined', 'miss']);
    assert.ok(results.every(result => result.entry === results[0].entry));
    assert.equal(count('1D').misses, 1);
    assert.equal(count('1D').joined, 7);
    assert.equal(count('1D').upstreamCalls, results[0].entry.pages);
  });

  it('reuses the batch through the day and renews it after the next session', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '21:00'), alpaca);
    await pilot.get('1D');
    const calls = alpaca.calls.length;
    for (const at of [et('2026-12-04', '04:00'), et('2026-12-04', '12:00'), et('2026-12-04', '20:29')]) {
      clock.t = at;
      const result = await pilot.get('1D');
      assert.equal(result.state, 'hit');
      assert.equal(result.entry.session, '2026-12-03');
      assert.equal(result.ttl, et('2026-12-04', '20:30') - at);
    }
    assert.equal(alpaca.calls.length, calls);
    clock.t = et('2026-12-04', '20:31');
    const renewed = await pilot.get('1D');
    assert.equal(renewed.state, 'miss');
    assert.equal(renewed.entry.session, '2026-12-04');
    assert.equal(count('1D').loads, 2);
  });

  it('makes no calls over a weekend or a holiday', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, clock } = pilotAt(et('2026-12-04', '21:00'), alpaca);
    await pilot.get('1h');
    const calls = alpaca.calls.length;
    for (const at of [et('2026-12-05', '10:00'), et('2026-12-06', '22:00'), et('2026-12-07', '09:30')]) {
      clock.t = at;
      assert.equal((await pilot.get('1h')).state, 'hit');
    }
    assert.equal(alpaca.calls.length, calls);

    const holiday = fakeAlpaca();
    const thanksgiving = pilotAt(et('2026-11-25', '21:00'), holiday);
    await thanksgiving.pilot.get('1D');
    const before = holiday.calls.length;
    for (const at of [et('2026-11-26', '12:00'), et('2026-11-26', '22:00'), et('2026-11-27', '17:29')]) {
      thanksgiving.clock.t = at;
      assert.equal((await thanksgiving.pilot.get('1D')).state, 'hit');
    }
    assert.equal(holiday.calls.length, before);
    thanksgiving.clock.t = et('2026-11-27', '17:30');
    const renewed = await thanksgiving.pilot.get('1D');
    assert.equal(renewed.entry.session, '2026-11-27');
    assert.equal(renewed.entry.complete, true);
  });

  it('retains at most one batch per interval', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, clock } = pilotAt(et('2026-12-01', '21:00'), alpaca);
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
      clock.t = et(day, '21:00');
      await Promise.all([pilot.get('1D'), pilot.get('1h'), pilot.get('1D')]);
      const stats = pilot.stats();
      assert.equal(stats.retainedBatches, 2);
      assert.equal(stats.intervals['1D'].batch.session, day);
      assert.equal(stats.intervals['1h'].batch.session, day);
    }
  });

  it('serves an unpublished session as incomplete and retries later', async () => {
    const alpaca = fakeAlpaca({ published: '2026-12-02' });
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:40'), alpaca);
    const first = await pilot.get('1D');
    assert.equal(first.entry.session, '2026-12-03');
    assert.equal(first.entry.complete, false);
    assert.equal(first.ttl, 15 * MINUTE);
    clock.t += 10 * MINUTE;
    assert.equal((await pilot.get('1D')).state, 'hit');
    clock.t += 6 * MINUTE;
    assert.equal((await pilot.get('1D')).state, 'miss');
    assert.equal(count('1D').incomplete, 2);
  });

  it('requires the final post-market hour of a normal and an early-close session', async () => {
    for (const [date, ready, lastHour] of [['2026-12-03', '20:30', '19:00'], ['2026-11-27', '17:30', '16:00']]) {
      const { pilot } = pilotAt(et(date, ready), fakeAlpaca());
      const hourly = await pilot.get('1h');
      assert.equal(hourly.entry.session, date);
      assert.equal(hourly.entry.complete, true, `${date} 1h`);
      assert.deepEqual(newestBars(hourly.entry), { AAPL: wallTime(date, lastHour), MSFT: wallTime(date, lastHour) });
      const daily = await pilot.get('1D');
      assert.equal(daily.entry.complete, true, `${date} 1D`);
      assert.deepEqual(newestBars(daily.entry), { AAPL: wallTime(date, '00:00'), MSFT: wallTime(date, '00:00') });
    }
  });

  for (const [date, ready, missingAfter] of [['2026-12-03', '20:30', 17], ['2026-11-27', '17:30', 14]]) {
    for (const symbols of [['AAPL'], ['MSFT'], ['AAPL', 'MSFT']]) {
      it(`retries an hourly batch dated ${date} that lacks the final hours of ${symbols.join(' and ')}`, async () => {
        const alpaca = fakeAlpaca({ cutoff: { date, hour: missingAfter, symbols } });
        const { pilot, clock, count } = pilotAt(et(date, ready), alpaca);
        const first = await pilot.get('1h');
        const newest = newestBars(first.entry);
        for (const symbol of symbols) assert.equal(newest[symbol], wallTime(date, `${missingAfter}:00`), 'the newest bar has the session date');
        assert.equal(first.entry.session, date);
        assert.equal(first.entry.complete, false);
        assert.equal(first.ttl, 15 * MINUTE);
        assert.equal((await pilot.get('1D')).entry.complete, true, 'the daily batch is unaffected');

        clock.t += 14 * MINUTE;
        assert.equal((await pilot.get('1h')).state, 'hit');
        const calls = count('1h').upstreamCalls;
        clock.t += 1 * MINUTE;
        const retried = await pilot.get('1h');
        assert.equal(retried.state, 'miss');
        assert.ok(count('1h').upstreamCalls > calls);
        assert.equal(retried.entry.complete, false, 'still missing, so it waits another 15 minutes');
        assert.equal(retried.ttl, 15 * MINUTE);

        alpaca.options.cutoff = undefined;
        clock.t += 15 * MINUTE;
        const published = await pilot.get('1h');
        assert.equal(published.state, 'miss');
        assert.equal(published.entry.complete, true);
        assert.equal(published.ttl, closedSession(clock.t).nextChange - clock.t);
        assert.deepEqual([count('1h').loads, count('1h').incomplete], [3, 2]);
      });
    }
  }

  for (const [date, ready, next, nextReady] of [['2026-12-03', '20:30', '2026-12-04', '20:30'], ['2026-11-27', '17:30', '2026-11-30', '20:30']]) {
    it(`stops after three incomplete loads of ${date} and loads ${next} normally`, async () => {
      const alpaca = fakeAlpaca({ cutoff: { date, hour: 15, symbols: ['MSFT'] } });
      const { pilot, clock, count } = pilotAt(et(date, ready), alpaca);
      const start = clock.t;
      for (const [minutes, attempts] of [[0, 1], [15, 2], [30, 3]]) {
        clock.t = start + minutes * MINUTE;
        const load = await pilot.get('1h');
        assert.equal(load.state, 'miss', `attempt ${attempts}`);
        assert.equal(load.entry.attempts, attempts);
        assert.equal(load.entry.complete, false);
      }
      const calls = alpaca.calls.length;
      const nextSession = et(next, nextReady);
      for (const at of [start + 45 * MINUTE, start + 3 * 60 * MINUTE, nextSession - MINUTE]) {
        clock.t = at;
        const kept = await pilot.get('1h');
        assert.equal(kept.state, 'hit');
        assert.equal(kept.entry.session, date);
        assert.equal(kept.entry.complete, false, 'still flagged as incomplete');
        assert.equal(kept.entry.attempts, 3);
        assert.equal(kept.ttl, nextSession - at, 'kept until the next expected session');
      }
      assert.equal(alpaca.calls.length, calls, 'no Alpaca calls after the limit');
      assert.deepEqual([count('1h').loads, count('1h').incomplete, count('1h').exhausted], [3, 3, 1]);

      clock.t = nextSession;
      const renewed = await pilot.get('1h');
      assert.equal(renewed.state, 'miss');
      assert.equal(renewed.entry.session, next);
      assert.equal(renewed.entry.complete, true);
      assert.equal(renewed.entry.attempts, 1);
      assert.ok(alpaca.calls.length > calls);
    });
  }

  it('restarts the limit when the expected session changes', async () => {
    const alpaca = fakeAlpaca({ cutoff: { date: '2026-12-03', hour: 15, symbols: ['AAPL', 'MSFT'] } });
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:30'), alpaca);
    for (let i = 0; i < 3; i++) { await pilot.get('1h'); clock.t += 15 * MINUTE; }
    assert.equal(pilot.stats().intervals['1h'].batch.attempts, 3);
    alpaca.options.cutoff = { date: '2026-12-04', hour: 15, symbols: ['AAPL'] };
    clock.t = et('2026-12-04', '20:30');
    const attempts = [];
    for (let i = 0; i < 4; i++) {
      const result = await pilot.get('1h');
      attempts.push(`${result.state}:${result.entry.attempts}`);
      clock.t += 15 * MINUTE;
    }
    assert.deepEqual(attempts, ['miss:1', 'miss:2', 'miss:3', 'hit:3']);
    assert.deepEqual([count('1h').loads, count('1h').exhausted], [6, 2]);
  });

  it('does not spend attempts on connection failures', async () => {
    const alpaca = fakeAlpaca({ cutoff: { date: '2026-12-03', hour: 15, symbols: ['AAPL'] } });
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:30'), alpaca);
    assert.equal((await pilot.get('1h')).entry.attempts, 1);
    clock.t += 15 * MINUTE;
    alpaca.options.failWith = 503;
    const stale = await pilot.get('1h');
    assert.equal(stale.state, 'stale', 'the incomplete batch stays available');
    assert.equal(stale.entry.attempts, 1);
    assert.equal(stale.ttl, 30_000);
    const calls = alpaca.calls.length;
    clock.t += 10_000;
    assert.equal((await pilot.get('1h')).state, 'stale');
    assert.equal(alpaca.calls.length, calls, 'the failure back-off still applies');
    alpaca.options.failWith = undefined;
    clock.t += 21_000;
    const retried = await pilot.get('1h');
    assert.equal(retried.state, 'miss');
    assert.equal(retried.entry.attempts, 2);
    assert.deepEqual([count('1h').failures, count('1h').loads, count('1h').exhausted], [1, 2, 0]);
  });

  it('keeps the previous batch while Alpaca fails and backs off', async () => {
    const clock = { t: et('2026-12-04', '21:00') };
    const broken = fakeAlpaca({ failWith: 500 });
    const failing = createHistoryPilot({ headers: {}, fetch: (...args) => broken.fetch(...args), now: () => clock.t });
    await assert.rejects(failing.get('1D'));
    await assert.rejects(failing.get('1D'));
    assert.equal(broken.calls.length, 1, 'a failure is not retried during the back-off');
    assert.equal(failing.stats().intervals['1D'].refused, 1);

    let down = true;
    const flaky = fakeAlpaca();
    const switching = createHistoryPilot({ headers: {}, now: () => clock.t,
      fetch: (...args) => down ? broken.fetch(...args) : flaky.fetch(...args) });
    clock.t = et('2026-12-03', '21:00');
    down = false;
    await switching.get('1D');
    clock.t = et('2026-12-04', '21:00');
    down = true;
    const stale = await switching.get('1D');
    assert.equal(stale.state, 'stale');
    assert.equal(stale.entry.session, '2026-12-03');
    clock.t += 31_000;
    down = false;
    assert.equal((await switching.get('1D')).entry.session, '2026-12-04');
    const counts = switching.stats().intervals['1D'];
    assert.deepEqual([counts.loads, counts.failures, counts.stale], [2, 1, 1]);
  });
});
