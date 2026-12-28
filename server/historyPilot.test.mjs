import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays, availableAt, closedSession, createHistoryPilot, newYork, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { historyResponse } from './historyRoute.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';
import { HISTORY_SYMBOLS } from '../src/chart/historyUniverse.ts';

const MINUTE = 60_000;
const et = (date, clock) => { const [h, m] = clock.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };
const iso = ms => new Date(ms).toISOString();

/**
 * Alpaca stand-in: bars for every NYSE day in [start, end], published through `published`, newest first when
 * `sort=desc`, at most `limit` (and `pageSize`) bars a page.
 * Hourly bars run from 04:00 ET to the last post-market hour (19:00, or 16:00 after an early close).
 * `cutoff` ({ date, hour, symbols }) withholds that day's hourly bars after `hour` for the listed symbols.
 * `gates` holds promises: each call waits for the next one before answering, so a test decides the order loads end.
 */
function fakeAlpaca({ pageSize = 10_000, published = '2099-01-01', delayMs = 0, failWith, cutoff } = {}) {
  const calls = [];
  const options = { cutoff, failWith, inFlight: 0, maxInFlight: 0, gates: [] };
  async function fetch(url) {
    calls.push(url.toString());
    options.inFlight++;
    options.maxInFlight = Math.max(options.maxInFlight, options.inFlight);
    try {
      if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
      const gate = options.gates.shift();
      if (gate) await gate;
      if (options.failWith) return { ok: false, status: options.failWith, json: async () => ({}) };
      const p = url.searchParams;
      const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
      const all = [];
      for (const symbol of p.get('symbols').split(',')) {
        for (let day = newYork(start).date; day <= newYork(end).date; day = addDays(day, 1)) {
          // Outside the NYSE calendar, any weekday is a normal session.
          const weekday = new Date(day + 'T12:00:00Z').getUTCDay() % 6 !== 0;
          const close = usRegularClose(day) ?? (weekday ? 960 : null);
          if (day > published || !close) continue;
          let lastHour = (close + 240) / 60 - 1;
          const cut = options.cutoff;
          if (cut?.date === day && cut.symbols.includes(symbol)) lastHour = Math.min(lastHour, cut.hour);
          const times = p.get('timeframe') === '1Day' ? [et(day, '00:00')] :
            Array.from({ length: lastHour - 3 }, (_, i) => et(day, `${4 + i}:00`));
          for (const t of times) if (t >= start && t <= end) all.push({ symbol, bar: { t: iso(t), o: 10, h: 11, l: 9, c: 10.5, v: 100 } });
        }
      }
      if (p.get('sort') === 'desc') all.reverse();
      const offset = Number(p.get('page_token') ?? 0);
      const size = Math.min(pageSize, Number(p.get('limit')));
      const page = all.slice(offset, offset + size);
      const bars = {};
      for (const { symbol, bar } of page) (bars[symbol] ??= []).push(bar);
      const next = offset + size < all.length ? String(offset + size) : null;
      return { ok: true, status: 200, json: async () => ({ bars, next_page_token: next }) };
    } finally {
      options.inFlight--;
    }
  }
  return { fetch, calls, options };
}

const series = entry => JSON.parse(entry.json).bars;
const newestBar = entry => series(entry).at(-1).time;
// Chart times are New York wall-clock instants written as UTC.
const wallTime = (date, clock) => Date.parse(`${date}T${clock}:00Z`) / 1000;

function pilotAt(start, alpaca, options = {}) {
  const clock = { t: start };
  const pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, ...options });
  return { pilot, clock, count: (symbol, interval) => pilot.stats().series[seriesKey(symbol, interval)] };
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
  it('loads one series on demand with the newest bars of the closed session', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, count } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const { entry, state } = await pilot.get('NVDA', '1h');
    assert.equal(state, 'miss');
    const body = JSON.parse(entry.json);
    assert.deepEqual([body.symbol, body.interval, body.session, body.complete], ['NVDA', '1h', '2026-12-02', true]);
    assert.equal(body.bars.length, 380, 'the provisional hourly amount');
    assert.ok(body.bars.every((bar, i) => i === 0 || bar.time > body.bars[i - 1].time), 'oldest first');
    assert.equal(newestBar(entry), wallTime('2026-12-02', '19:00'));
    assert.deepEqual([entry.pages, entry.reachedStart, count('NVDA', '1h').upstreamCalls], [1, false, 1]);
    const params = new URL(alpaca.calls[0]).searchParams;
    assert.deepEqual([params.get('symbols'), params.get('sort'), params.get('limit')], ['NVDA', 'desc', '380']);
    assert.equal(newYork(Date.parse(params.get('end'))).date, '2026-12-02');
    assert.equal((await pilot.get('NVDA', '1D')).entry.bars, 750, 'the provisional daily amount');
    assert.equal(pilot.stats().upstreamCalls, 2, 'no other series was loaded');
  });

  it('pages newest first until it has the wanted bars', async () => {
    const alpaca = fakeAlpaca({ pageSize: 300 });
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const { entry } = await pilot.get('AAPL', '1D');
    assert.deepEqual([entry.bars, entry.pages], [750, 3]);
    assert.deepEqual(alpaca.calls.map(call => new URL(call).searchParams.get('limit')), ['750', '450', '150']);
    assert.equal(newestBar(entry), wallTime('2026-12-02', '00:00'));
  });

  it('flags a series whose window holds fewer bars than wanted', async () => {
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), fakeAlpaca());
    const short = createHistoryPilot({ headers: {}, now: () => et('2026-12-03', '17:00'),
      fetch: async () => ({ ok: true, json: async () => ({ bars: { AMD: [{ t: iso(et('2026-12-02', '00:00')), o: 1, h: 2, l: 1, c: 2, v: 5 }] }, next_page_token: null }) }) });
    const { entry } = await short.get('AMD', '1D');
    assert.deepEqual([entry.bars, entry.reachedStart, entry.complete], [1, true, true]);
    assert.equal((await pilot.get('AMD', '1D')).entry.reachedStart, false);
  });

  it('ends the request with the post-market, and always at least 16 minutes in the past', async () => {
    for (const [time, margin, end] of [
      ['20:30', 30, et('2026-12-03', '20:00') - 1000], ['23:59', 30, et('2026-12-03', '20:00') - 1000],
      ['20:05', 5, et('2026-12-03', '19:49')], // The session counts as closed before the feed serves all of it.
    ]) {
      const alpaca = fakeAlpaca();
      const { pilot } = pilotAt(et('2026-12-03', time), alpaca, { availableAfterMinutes: margin });
      await pilot.get('AAPL', '1D');
      assert.equal(Date.parse(new URL(alpaca.calls[0]).searchParams.get('end')), end, time);
    }
  });

  it('shares one load among concurrent requests for the same series only', async () => {
    const alpaca = fakeAlpaca({ delayMs: 20 });
    const { pilot, count } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const results = await Promise.all([...Array.from({ length: 4 }, () => pilot.get('META', '1D')), pilot.get('META', '1h'), pilot.get('TSLA', '1D')]);
    assert.deepEqual(results.slice(0, 4).map(result => result.state).sort(), ['joined', 'joined', 'joined', 'miss']);
    assert.ok(results.slice(0, 4).every(result => result.entry === results[0].entry));
    assert.deepEqual([count('META', '1D').misses, count('META', '1D').joined, count('META', '1D').upstreamCalls], [1, 3, 1]);
    assert.deepEqual([results[4].state, results[5].state], ['miss', 'miss'], 'other series load separately');
    assert.equal(alpaca.calls.length, 3);
  });

  it('limits the Alpaca loads in flight', async () => {
    const alpaca = fakeAlpaca({ delayMs: 10 });
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca, { maxConcurrentLoads: 2 });
    const symbols = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL'];
    const results = await Promise.all(symbols.map(symbol => pilot.get(symbol, '1D')));
    assert.ok(results.every(result => result.state === 'miss'));
    assert.equal(alpaca.options.maxInFlight, 2);
    assert.equal(alpaca.calls.length, 5);
  });

  it('drops the least recently used series past the byte limit and keeps the newest', async () => {
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const one = (await pilot.get('AAPL', '1h')).entry.bytes;
    const limited = pilotAt(et('2026-12-03', '17:00'), alpaca, { maxCacheBytes: one * 3 });
    for (const symbol of ['AAPL', 'MSFT', 'NVDA']) { await limited.pilot.get(symbol, '1h'); limited.clock.t += MINUTE; }
    assert.equal((await limited.pilot.get('AAPL', '1h')).state, 'hit', 'AAPL is now the most recent');
    limited.clock.t += MINUTE;
    await limited.pilot.get('AMZN', '1h');
    const stats = limited.pilot.stats();
    assert.deepEqual([stats.cache.series, stats.cache.evictions], [3, 1]);
    assert.ok(stats.cache.bytes <= stats.cache.maxBytes);
    assert.equal(stats.series[seriesKey('MSFT', '1h')].evictions, 1, 'the least recently used series went');
    assert.equal(stats.series[seriesKey('MSFT', '1h')].cached, undefined);
    const calls = alpaca.calls.length;
    for (const symbol of ['AAPL', 'NVDA', 'AMZN']) assert.equal((await limited.pilot.get(symbol, '1h')).state, 'hit');
    assert.equal(alpaca.calls.length, calls);
    assert.equal((await limited.pilot.get('MSFT', '1h')).state, 'miss', 'a dropped series loads again');
    assert.equal(pilot.stats().cache.evictions, 0, 'the default limit holds them all');
  });

  it('drops series of an older session before recent ones and keeps a series larger than the limit', async () => {
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-02', '21:00'), alpaca, { maxCacheBytes: 1 });
    await pilot.get('AAPL', '1D');
    assert.equal(pilot.stats().cache.series, 1, 'kept although it alone exceeds the limit');
    const sized = pilotAt(et('2026-12-02', '21:00'), alpaca);
    const bytes = (await sized.pilot.get('AAPL', '1D')).entry.bytes;
    const mixed = pilotAt(et('2026-12-02', '21:00'), alpaca, { maxCacheBytes: Math.round(bytes * 2.5) });
    await mixed.pilot.get('AAPL', '1D');
    mixed.clock.t = et('2026-12-03', '21:00');
    await mixed.pilot.get('MSFT', '1D');
    await mixed.pilot.get('NVDA', '1D');
    const kept = Object.entries(mixed.pilot.stats().series).filter(([, value]) => value.cached).map(([key]) => key.split('|')[3]);
    assert.deepEqual(kept.sort(), ['MSFT', 'NVDA'], 'the series of the older session went first');
  });

  it('reuses a series through the day and renews it after the next session', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '21:00'), alpaca);
    await pilot.get('JPM', '1D');
    const calls = alpaca.calls.length;
    for (const at of [et('2026-12-04', '04:00'), et('2026-12-04', '12:00'), et('2026-12-04', '20:29')]) {
      clock.t = at;
      const result = await pilot.get('JPM', '1D');
      assert.equal(result.state, 'hit');
      assert.equal(result.entry.session, '2026-12-03');
      assert.equal(result.ttl, et('2026-12-04', '20:30') - at);
    }
    assert.equal(alpaca.calls.length, calls);
    clock.t = et('2026-12-04', '20:31');
    const renewed = await pilot.get('JPM', '1D');
    assert.equal(renewed.state, 'miss');
    assert.equal(renewed.entry.session, '2026-12-04');
    assert.equal(count('JPM', '1D').loads, 2);
    assert.equal(pilot.stats().cache.series, 1, 'the renewed series replaces the previous one');
  });

  it('makes no calls over a weekend or a holiday', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, clock } = pilotAt(et('2026-12-04', '21:00'), alpaca);
    await pilot.get('V', '1h');
    const calls = alpaca.calls.length;
    for (const at of [et('2026-12-05', '10:00'), et('2026-12-06', '22:00'), et('2026-12-07', '09:30')]) {
      clock.t = at;
      assert.equal((await pilot.get('V', '1h')).state, 'hit');
    }
    assert.equal(alpaca.calls.length, calls);

    const holiday = fakeAlpaca();
    const thanksgiving = pilotAt(et('2026-11-25', '21:00'), holiday);
    await thanksgiving.pilot.get('V', '1D');
    const before = holiday.calls.length;
    for (const at of [et('2026-11-26', '12:00'), et('2026-11-26', '22:00'), et('2026-11-27', '17:29')]) {
      thanksgiving.clock.t = at;
      assert.equal((await thanksgiving.pilot.get('V', '1D')).state, 'hit');
    }
    assert.equal(holiday.calls.length, before);
    thanksgiving.clock.t = et('2026-11-27', '17:30');
    const renewed = await thanksgiving.pilot.get('V', '1D');
    assert.equal(renewed.entry.session, '2026-11-27');
    assert.equal(renewed.entry.complete, true);
  });

  it('serves an unpublished session as incomplete and retries later', async () => {
    const alpaca = fakeAlpaca({ published: '2026-12-02' });
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:40'), alpaca);
    const first = await pilot.get('LLY', '1D');
    assert.equal(first.entry.session, '2026-12-03');
    assert.equal(first.entry.complete, false);
    assert.equal(first.ttl, 15 * MINUTE);
    clock.t += 10 * MINUTE;
    assert.equal((await pilot.get('LLY', '1D')).state, 'hit');
    clock.t += 6 * MINUTE;
    assert.equal((await pilot.get('LLY', '1D')).state, 'miss');
    assert.equal(count('LLY', '1D').incomplete, 2);
  });

  it('requires the final post-market hour of a normal and an early-close session', async () => {
    for (const [date, ready, lastHour] of [['2026-12-03', '20:30', '19:00'], ['2026-11-27', '17:30', '16:00']]) {
      const { pilot } = pilotAt(et(date, ready), fakeAlpaca());
      const hourly = await pilot.get('XOM', '1h');
      assert.equal(hourly.entry.session, date);
      assert.equal(hourly.entry.complete, true, `${date} 1h`);
      assert.equal(newestBar(hourly.entry), wallTime(date, lastHour));
      const daily = await pilot.get('XOM', '1D');
      assert.equal(daily.entry.complete, true, `${date} 1D`);
      assert.equal(newestBar(daily.entry), wallTime(date, '00:00'));
    }
  });

  for (const [date, ready, missingAfter] of [['2026-12-03', '20:30', 17], ['2026-11-27', '17:30', 14]]) {
    it(`retries an hourly series dated ${date} that lacks the final hours, without affecting other series`, async () => {
      const alpaca = fakeAlpaca({ cutoff: { date, hour: missingAfter, symbols: ['COST'] } });
      const { pilot, clock, count } = pilotAt(et(date, ready), alpaca);
      const first = await pilot.get('COST', '1h');
      assert.equal(newestBar(first.entry), wallTime(date, `${missingAfter}:00`), 'the newest bar has the session date');
      assert.equal(first.entry.session, date);
      assert.equal(first.entry.complete, false);
      assert.equal(first.ttl, 15 * MINUTE);
      assert.equal((await pilot.get('COST', '1D')).entry.complete, true, 'the daily series is unaffected');
      assert.equal((await pilot.get('NFLX', '1h')).entry.complete, true, 'another symbol is unaffected');

      clock.t += 14 * MINUTE;
      assert.equal((await pilot.get('COST', '1h')).state, 'hit');
      const calls = count('COST', '1h').upstreamCalls;
      clock.t += 1 * MINUTE;
      const retried = await pilot.get('COST', '1h');
      assert.equal(retried.state, 'miss');
      assert.ok(count('COST', '1h').upstreamCalls > calls);
      assert.equal(retried.entry.complete, false, 'still missing, so it waits another 15 minutes');
      assert.equal(retried.ttl, 15 * MINUTE);

      alpaca.options.cutoff = undefined;
      clock.t += 15 * MINUTE;
      const published = await pilot.get('COST', '1h');
      assert.equal(published.state, 'miss');
      assert.equal(published.entry.complete, true);
      assert.equal(published.ttl, closedSession(clock.t).nextChange - clock.t);
      assert.deepEqual([count('COST', '1h').loads, count('COST', '1h').incomplete], [3, 2]);
    });
  }

  for (const [date, ready, next, nextReady] of [['2026-12-03', '20:30', '2026-12-04', '20:30'], ['2026-11-27', '17:30', '2026-11-30', '20:30']]) {
    it(`stops after three incomplete loads of ${date} and loads ${next} normally`, async () => {
      const alpaca = fakeAlpaca({ cutoff: { date, hour: 15, symbols: ['MSFT'] } });
      const { pilot, clock, count } = pilotAt(et(date, ready), alpaca);
      const start = clock.t;
      for (const [minutes, attempts] of [[0, 1], [15, 2], [30, 3]]) {
        clock.t = start + minutes * MINUTE;
        const load = await pilot.get('MSFT', '1h');
        assert.equal(load.state, 'miss', `attempt ${attempts}`);
        assert.equal(load.entry.attempts, attempts);
        assert.equal(load.entry.complete, false);
      }
      const calls = alpaca.calls.length;
      const nextSession = et(next, nextReady);
      for (const at of [start + 45 * MINUTE, start + 3 * 60 * MINUTE, nextSession - MINUTE]) {
        clock.t = at;
        const kept = await pilot.get('MSFT', '1h');
        assert.equal(kept.state, 'hit');
        assert.equal(kept.entry.session, date);
        assert.equal(kept.entry.complete, false, 'still flagged as incomplete');
        assert.equal(kept.entry.attempts, 3);
        assert.equal(kept.ttl, nextSession - at, 'kept until the next expected session');
      }
      assert.equal(alpaca.calls.length, calls, 'no Alpaca calls after the limit');
      assert.deepEqual([count('MSFT', '1h').loads, count('MSFT', '1h').incomplete, count('MSFT', '1h').exhausted], [3, 3, 1]);

      clock.t = nextSession;
      const renewed = await pilot.get('MSFT', '1h');
      assert.equal(renewed.state, 'miss');
      assert.equal(renewed.entry.session, next);
      assert.equal(renewed.entry.complete, true);
      assert.equal(renewed.entry.attempts, 1);
      assert.ok(alpaca.calls.length > calls);
    });
  }

  it('keeps the incomplete-load limit of a series and session after its bars are dropped', async () => {
    const date = '2026-12-03';
    const alpaca = fakeAlpaca({ cutoff: { date, hour: 15, symbols: ['COST'] } });
    const sized = await pilotAt(et(date, '20:30'), fakeAlpaca()).pilot.get('NFLX', '1h');
    // Room for one hourly series and a half: loading another one drops COST.
    const { pilot, clock, count } = pilotAt(et(date, '20:30'), alpaca, { maxCacheBytes: Math.round(sized.entry.bytes * 1.5) });
    const others = ['NFLX', 'AMD', 'XOM', 'V'];
    const drop = async () => {
      await pilot.get(others.shift(), '1h');
      assert.equal(count('COST', '1h').cached, undefined, 'COST was dropped');
    };
    const start = clock.t;
    const loads = [];
    for (const minutes of [0, 1, 16]) {
      clock.t = start + minutes * MINUTE;
      const load = await pilot.get('COST', '1h');
      loads.push(`${load.state}:${load.entry.attempts}:${load.entry.complete}`);
      await drop();
    }
    assert.deepEqual(loads, ['miss:1:false', 'miss:2:false', 'miss:3:false'], 'the count continues after each drop');
    assert.deepEqual(count('COST', '1h').session, { date, attempts: 3, complete: false });
    assert.deepEqual([count('COST', '1h').incomplete, count('COST', '1h').exhausted], [3, 1]);

    // Out of attempts and dropped: loaded once more to be served, kept until the next session, no new attempts.
    clock.t = start + 20 * MINUTE;
    const nextSession = et('2026-12-04', '20:30');
    const reloaded = await pilot.get('COST', '1h');
    assert.deepEqual([reloaded.state, reloaded.entry.attempts, reloaded.entry.complete], ['miss', 3, false]);
    assert.equal(reloaded.ttl, nextSession - clock.t, 'no retry in 15 minutes');
    assert.deepEqual([count('COST', '1h').reloads, count('COST', '1h').incomplete, count('COST', '1h').exhausted], [1, 3, 1]);
    const calls = alpaca.calls.length;
    for (const minutes of [35, 50, 180]) {
      clock.t = start + minutes * MINUTE;
      assert.equal((await pilot.get('COST', '1h')).state, 'hit');
    }
    assert.equal(alpaca.calls.length, calls, 'no Alpaca calls after the limit while the bars stay');

    alpaca.options.cutoff = undefined;
    clock.t = nextSession;
    const renewed = await pilot.get('COST', '1h');
    assert.deepEqual([renewed.state, renewed.entry.session, renewed.entry.attempts, renewed.entry.complete], ['miss', '2026-12-04', 1, true]);
  });

  it('does not let a request after the session change take a load of the previous session', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:29'), alpaca);
    const release = [];
    alpaca.options.gates = [0, 1].map(() => new Promise(resolve => release.push(resolve)));
    const before = pilot.get('NVDA', '1D');
    await new Promise(resolve => setTimeout(resolve, 0));
    clock.t = et('2026-12-03', '20:31');
    const after = pilot.get('NVDA', '1D');
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(alpaca.calls.length, 2, 'the new session starts its own load');
    assert.equal(count('NVDA', '1D').joined, 0);

    // The new session's load ends first; the older one ends later and must not replace it.
    release[1]();
    const fresh = await after;
    assert.deepEqual([fresh.state, fresh.entry.session], ['miss', '2026-12-03']);
    assert.equal(newestBar(fresh.entry), wallTime('2026-12-03', '00:00'));
    assert.equal(fresh.ttl, et('2026-12-04', '20:30') - clock.t);
    release[0]();
    const old = await before;
    assert.deepEqual([old.state, old.entry.session], ['miss', '2026-12-02'], 'the earlier caller keeps its own session');
    const kept = await pilot.get('NVDA', '1D');
    assert.deepEqual([kept.state, kept.entry.session], ['hit', '2026-12-03']);
    assert.deepEqual(count('NVDA', '1D').session, { date: '2026-12-03', attempts: 1, complete: true });
    assert.equal(alpaca.calls.length, 2);
  });

  it('restarts the limit when the expected session changes', async () => {
    const alpaca = fakeAlpaca({ cutoff: { date: '2026-12-03', hour: 15, symbols: ['AAPL'] } });
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:30'), alpaca);
    for (let i = 0; i < 3; i++) { await pilot.get('AAPL', '1h'); clock.t += 15 * MINUTE; }
    assert.equal(count('AAPL', '1h').cached.attempts, 3);
    alpaca.options.cutoff = { date: '2026-12-04', hour: 15, symbols: ['AAPL'] };
    clock.t = et('2026-12-04', '20:30');
    const attempts = [];
    for (let i = 0; i < 4; i++) {
      const result = await pilot.get('AAPL', '1h');
      attempts.push(`${result.state}:${result.entry.attempts}`);
      clock.t += 15 * MINUTE;
    }
    assert.deepEqual(attempts, ['miss:1', 'miss:2', 'miss:3', 'hit:3']);
    assert.deepEqual([count('AAPL', '1h').loads, count('AAPL', '1h').exhausted], [6, 2]);
  });

  it('does not spend attempts on connection failures', async () => {
    const alpaca = fakeAlpaca({ cutoff: { date: '2026-12-03', hour: 15, symbols: ['AAPL'] } });
    const { pilot, clock, count } = pilotAt(et('2026-12-03', '20:30'), alpaca);
    assert.equal((await pilot.get('AAPL', '1h')).entry.attempts, 1);
    clock.t += 15 * MINUTE;
    alpaca.options.failWith = 503;
    const stale = await pilot.get('AAPL', '1h');
    assert.equal(stale.state, 'stale', 'the incomplete series stays available');
    assert.equal(stale.entry.attempts, 1);
    assert.equal(stale.ttl, 30_000);
    const calls = alpaca.calls.length;
    clock.t += 10_000;
    assert.equal((await pilot.get('AAPL', '1h')).state, 'stale');
    assert.equal(alpaca.calls.length, calls, 'the failure back-off still applies');
    alpaca.options.failWith = undefined;
    clock.t += 21_000;
    const retried = await pilot.get('AAPL', '1h');
    assert.equal(retried.state, 'miss');
    assert.equal(retried.entry.attempts, 2);
    assert.deepEqual([count('AAPL', '1h').failures, count('AAPL', '1h').loads, count('AAPL', '1h').exhausted], [1, 2, 0]);
  });

  it('keeps the previous series while Alpaca fails and backs off per series', async () => {
    const clock = { t: et('2026-12-04', '21:00') };
    const broken = fakeAlpaca({ failWith: 500 });
    const failing = createHistoryPilot({ headers: {}, fetch: (...args) => broken.fetch(...args), now: () => clock.t });
    await assert.rejects(failing.get('QQQ', '1D'));
    await assert.rejects(failing.get('QQQ', '1D'));
    assert.equal(broken.calls.length, 1, 'a failure is not retried during the back-off');
    assert.equal(failing.stats().series[seriesKey('QQQ', '1D')].refused, 1);
    await assert.rejects(failing.get('SPY', '1D'));
    assert.equal(broken.calls.length, 2, 'the back-off of one series does not block another');

    let down = true;
    const flaky = fakeAlpaca();
    const switching = createHistoryPilot({ headers: {}, now: () => clock.t,
      fetch: (...args) => down ? broken.fetch(...args) : flaky.fetch(...args) });
    clock.t = et('2026-12-03', '21:00');
    down = false;
    await switching.get('QQQ', '1D');
    clock.t = et('2026-12-04', '21:00');
    down = true;
    const stale = await switching.get('QQQ', '1D');
    assert.equal(stale.state, 'stale');
    assert.equal(stale.entry.session, '2026-12-03');
    clock.t += 31_000;
    down = false;
    assert.equal((await switching.get('QQQ', '1D')).entry.session, '2026-12-04');
    const counts = switching.stats().series[seriesKey('QQQ', '1D')];
    assert.deepEqual([counts.loads, counts.failures, counts.stale], [2, 1, 1]);
  });

  it('refuses unknown symbols and keeps no counters for them', async () => {
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), fakeAlpaca());
    await assert.rejects(pilot.get('BRK.C', '1D'), /Unsupported symbol/);
    await assert.rejects(pilot.get('AAPL', '15m'), /Unsupported interval/, 'grouped from a base, never stored');
    await assert.rejects(pilot.get('MU', '1h'), /Unsupported interval/);
    await assert.rejects(pilot.range('JNJ', '1h', { before: 1_600_000_000, bars: 10 }), /Unsupported interval/);
    assert.deepEqual(pilot.stats().series, {});
  });

  it('serves the catalog in 1D under its Alpaca symbols', async () => {
    assert.equal(HISTORY_SYMBOLS.length, 2017, 'the Deep Price × Alpaca catalog with BRK.B, USO and UNG, the pilot assets and 15 crypto pairs');
    assert.equal(HISTORY_SYMBOLS.filter(symbol => !symbol.includes('/')).length, 2002, 'stocks and funds');
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const result = await historyResponse(pilot, new URLSearchParams('symbol=BRK.A&interval=1D'));
    assert.equal(result.status, 200);
    const query = new URL(alpaca.calls[0]).searchParams;
    assert.deepEqual([query.get('symbols'), query.get('timeframe')], ['BRK.A', '1Day']);
  });
});

describe('history ranges', () => {
  it('pages an hourly range until it holds the bars asked for, without caching it', async () => {
    const alpaca = fakeAlpaca({ pageSize: 167 });
    const { pilot, count } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const before = wallTime('2026-06-01', '00:00');
    const { state, entry } = await pilot.range('NVDA', '1h', { before, bars: 600 });
    const bars = series(entry);
    assert.equal(state, 'range');
    assert.equal(bars.length, 600);
    assert.ok(bars.at(-1).time < before && bars.every((bar, i) => !i || bar.time > bars[i - 1].time));
    assert.equal(entry.pages, 4);
    assert.equal(alpaca.calls.length, 4);
    assert.ok(alpaca.calls.every(url => new URL(url).searchParams.get('sort') === 'desc'));
    await pilot.range('NVDA', '1h', { before, bars: 600 });
    assert.equal(alpaca.calls.length, 8, 'ranges are not cached on the server');
    assert.deepEqual([count('NVDA', '1h').ranges, count('NVDA', '1h').rangeBars, pilot.stats().cache.series], [2, 1200, 0]);
  });

  it('fills a gap after a bar and tells where the history starts', async () => {
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const after = wallTime('2026-03-02', '00:00');
    const before = wallTime('2026-03-09', '00:00');
    const gap = JSON.parse((await pilot.range('MSFT', '1D', { before, after, bars: 50 })).entry.json);
    assert.deepEqual(gap.bars.map(bar => bar.time), ['03', '04', '05', '06'].map(day => wallTime(`2026-03-${day}`, '00:00')));
    assert.deepEqual([gap.reachedStart, gap.coveredUntil], [true, before]);
    const first = JSON.parse((await pilot.range('MSFT', '1D', { before: wallTime('2015-01-10', '00:00'), bars: 50 })).entry.json);
    assert.deepEqual([first.bars[0].time, first.reachedStart], [wallTime('2015-01-01', '00:00'), true], 'the range starts with the history');
  });

  it('never reaches past the closed session and shares identical loads', async () => {
    const alpaca = fakeAlpaca();
    const { pilot, count } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const before = wallTime('2027-01-01', '00:00');
    const [a, b] = await Promise.all([1, 2].map(() => pilot.range('AMD', '1h', { before, bars: 40 })));
    assert.deepEqual([a.state, b.state, alpaca.calls.length, count('AMD', '1h').rangeJoined], ['range', 'joined', 1, 1]);
    const body = JSON.parse(a.entry.json);
    assert.equal(body.bars.at(-1).time, wallTime('2026-12-02', '19:00'), 'the last hour of the closed session');
    assert.equal(body.coveredUntil, wallTime('2026-12-02', '20:00'), 'the covered span stops at the closed session, so a newer one is asked for later');
  });

  it('serves a smaller first answer when the local tests ask for it', async () => {
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), fakeAlpaca(), { initialBars: { '1D': 300 } });
    const body = JSON.parse((await pilot.get('QQQ', '1D')).entry.json);
    assert.deepEqual([body.bars.length, body.reachedStart], [300, false]);
  });
});

describe('history route', () => {
  const params = query => new URLSearchParams(query);

  it('answers a series with its headers', async () => {
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), fakeAlpaca());
    const first = await historyResponse(pilot, params('symbol=AVGO&interval=1D'));
    assert.equal(first.status, 200);
    assert.equal(JSON.parse(first.body).symbol, 'AVGO');
    assert.deepEqual([first.headers['X-Eagle-History-Cache'], first.headers['X-Eagle-History-Bars'],
      first.headers['X-Eagle-Alpaca-Pages'], first.headers['X-Eagle-Alpaca-Requests-Series']], ['miss', '750', '1', '1']);
    assert.match(first.headers['Server-Timing'], /^cache;desc="miss", total;dur=[\d.]+, alpaca;dur=[\d.]+$/);
    const second = await historyResponse(pilot, params('symbol=AVGO&interval=1D'));
    assert.match(second.headers['Server-Timing'], /^cache;desc="hit", total;dur=[\d.]+$/);
  });

  it('answers a range with the span it covers', async () => {
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    const result = await historyResponse(pilot, params(`symbol=SPY&interval=1D&before=${wallTime('2020-07-01', '00:00')}&bars=120`));
    assert.equal(result.status, 200);
    const body = JSON.parse(result.body);
    assert.equal(body.bars.length, 120);
    assert.equal(body.bars.at(-1).time, wallTime('2020-06-30', '00:00'), 'the bars end before `before`');
    assert.deepEqual([body.coveredUntil, body.reachedStart], [wallTime('2020-07-01', '00:00'), false]);
    assert.deepEqual([result.headers['X-Eagle-History-Cache'], result.headers['X-Eagle-History-Bars']], ['range', '120']);
    assert.match(result.headers['Server-Timing'], /^cache;desc="range", total;dur=[\d.]+, alpaca;dur=[\d.]+$/);
    assert.equal(alpaca.calls.length, 1);
  });

  it('refuses unknown series and invalid range parameters', async () => {
    const alpaca = fakeAlpaca();
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), alpaca);
    for (const [query, status, error] of [
      ['interval=1D', 400, 'Unsupported symbol'],
      ['symbol=aapl&interval=1D', 400, 'Unsupported symbol'],
      ['symbol=AAPL&interval=2h', 400, 'Unsupported interval'],
      ['symbol=BF-B&interval=1D', 400, 'Unsupported symbol'],
      ['symbol=MU&interval=1h', 400, 'Unsupported interval'],
      ['symbol=CAT&interval=1h&before=1600000000&bars=10', 400, 'Unsupported interval'],
      ['symbol=AAPL&interval=1D&bars=2000', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&before=1600000000', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&before=1600000000&bars=0', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&before=1600000000&bars=5001', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&before=1600000000&bars=10&after=1600000000', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&before=-5&bars=10', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&before=2020-01-01&bars=10', 400, 'Invalid range'],
      ['symbol=AAPL&interval=1D&from=2020-01-02&to=2020-12-31', 400, 'Use before, bars and after for ranges'],
    ]) {
      const result = await historyResponse(pilot, params(query));
      assert.deepEqual([result.status, JSON.parse(result.body).error], [status, error], query);
    }
    assert.equal(alpaca.calls.length, 0);
  });

  it('answers 502 when nothing can be served', async () => {
    const { pilot } = pilotAt(et('2026-12-03', '17:00'), fakeAlpaca({ failWith: 503 }));
    const result = await historyResponse(pilot, params('symbol=AAPL&interval=1h'));
    // With the reason code only, never the error's text.
    assert.deepEqual([result.status, result.body], [502, '{"error":"Chart history unavailable","reason":"alpaca-http-503"}']);
  });
});
