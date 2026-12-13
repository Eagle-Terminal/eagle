import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Bar } from './barAggregation.ts';
import { groupClock, groupIntraday, intradayBase, intradayNeed, intradayStretch, provisionalDaily, upsertBars } from './intraday.ts';
import { historyIntervalOf } from './historyUniverse.ts';

const day = (date: string) => Date.parse(date + 'T00:00:00Z') / 1000;
const at = (date: string, clock: string) => day(date) + (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))) * 60;
const hhmm = (time: number) => new Date(time * 1000).toISOString().slice(11, 16);
/** One bar per minute in [from, to) of a session, price rising by a cent a minute, volume 1. */
function minutes(date: string, from: string, to: string, skip: (clock: string) => boolean = () => false): Bar[] {
  const out: Bar[] = [];
  for (let time = at(date, from); time < at(date, to); time += 60) {
    if (skip(hhmm(time))) continue;
    const price = 100 + (time - day(date)) / 6000;
    out.push({ time, open: price, high: price + 0.5, low: price - 0.5, close: price + 0.01, volume: 1 });
  }
  return out;
}

describe('intraday timeframes', () => {
  it('groups each timeframe from the coarsest base that never crosses its boundaries', () => {
    assert.deepEqual(['1m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h'].map(tf => historyIntervalOf(tf as never)),
      ['1m', '5m', '5m', '30m', '30m', '30m', '30m', '30m', '30m', '30m']);
    assert.equal(intradayBase('15m'), '5m');
  });

  it('anchors regular bars at 9:30 and extended bars at 4:00, cut at each close', () => {
    const session = minutes('2026-12-07', '04:00', '20:00');
    const starts = (tf: number, mode: 'regular' | 'extended') => groupIntraday(session, tf, mode).map(bar => hhmm(bar.time));
    assert.deepEqual(starts(240, 'regular'), ['09:30', '13:30']);
    assert.deepEqual(starts(480, 'regular'), ['09:30'], 'one bar per session');
    assert.deepEqual(starts(720, 'regular'), ['09:30']);
    assert.deepEqual(starts(240, 'extended'), ['04:00', '08:00', '12:00', '16:00']);
    assert.deepEqual(starts(480, 'extended'), ['04:00', '12:00']);
    assert.deepEqual(starts(720, 'extended'), ['04:00', '16:00']);
    assert.deepEqual(starts(60, 'regular').slice(0, 2), ['09:30', '10:30']);
    const [first, second] = groupIntraday(session, 240, 'regular');
    assert.equal(first.volume, 240);
    assert.equal(second.volume, 150, 'the last bar ends at 16:00');
    assert.equal(groupIntraday(session, 1, 'regular').length, 390);
  });

  it('ends a shortened session at 13:00, and its extended day at 17:00', () => {
    const session = minutes('2026-11-27', '04:00', '20:00');
    const regular = groupIntraday(session, 240, 'regular');
    assert.deepEqual(regular.map(bar => [hhmm(bar.time), bar.volume]), [['09:30', 210]]);
    assert.equal(groupIntraday(session, 720, 'regular')[0].volume, 210);
    const extended = groupIntraday(session, 720, 'extended');
    assert.deepEqual(extended.map(bar => [hhmm(bar.time), bar.volume]), [['04:00', 720], ['16:00', 60]]);
    // 2025 is before the calendar of marketSessions.ts: the table of past early closes applies.
    assert.equal(groupIntraday(minutes('2025-11-28', '09:30', '16:00'), 390, 'regular')[0].volume, 210);
  });

  it('keeps the same clock boundaries across the change of daylight saving time', () => {
    for (const date of ['2026-03-06', '2026-03-09', '2026-10-30', '2026-11-02']) {
      const bars = groupIntraday(minutes(date, '04:00', '20:00'), 120, 'regular');
      assert.deepEqual(bars.map(bar => hhmm(bar.time)), ['09:30', '11:30', '13:30', '15:30'], date);
    }
  });

  it('makes no bar for minutes without trades and leaves weekends and holidays out', () => {
    const thin = minutes('2026-12-07', '09:30', '16:00', clock => !['09:31', '09:47', '11:02', '15:59'].includes(clock));
    assert.deepEqual(groupIntraday(thin, 15, 'regular').map(bar => hhmm(bar.time)), ['09:30', '09:45', '11:00', '15:45']);
    assert.deepEqual(groupIntraday(thin, 1, 'regular').map(bar => hhmm(bar.time)), ['09:31', '09:47', '11:02', '15:59']);
    assert.deepEqual(groupIntraday(minutes('2026-12-05', '09:30', '10:00'), 5, 'regular'), [], 'a Saturday');
    assert.deepEqual(groupIntraday(minutes('2026-12-25', '09:30', '10:00'), 5, 'extended'), [], 'Christmas');
  });

  it('builds the 5m and 30m bases from 1m as Alpaca aligns them', () => {
    const bars = minutes('2026-12-07', '04:00', '20:00');
    assert.equal(groupClock(bars, 5).length, 192);
    assert.deepEqual(groupClock(bars, 30).map(bar => bar.volume), Array(32).fill(30));
    assert.deepEqual(groupIntraday(groupClock(bars, 30), 240, 'regular'), groupIntraday(bars, 240, 'regular'), 'the same bars from 1m or 30m');
  });

  it('leaves out a bar cut by the edge of a loaded stretch, and keeps the forming bar at the head', () => {
    const bars = minutes('2026-12-07', '09:30', '16:00');
    const cut = intradayStretch(bars.filter(bar => bar.time >= at('2026-12-07', '10:00')), 60, 'regular', at('2026-12-07', '10:00'), Infinity);
    assert.equal(hhmm(cut[0].time), '10:30', 'the 9:30 bar lacks its first half hour');
    const forming = intradayStretch(bars.filter(bar => bar.time < at('2026-12-07', '11:00')), 60, 'regular', -Infinity, Infinity);
    assert.deepEqual(forming.map(bar => [hhmm(bar.time), bar.volume]), [['09:30', 60], ['10:30', 30]]);
    const closed = intradayStretch(bars.filter(bar => bar.time < at('2026-12-07', '11:00')), 60, 'regular', -Infinity, at('2026-12-07', '11:00'));
    assert.equal(closed.length, 1, 'a stretch that ends inside a bar leaves that bar out');
  });

  it('asks for the base bars a view of the timeframe needs', () => {
    assert.deepEqual(intradayNeed({ end: null, bars: 300 }, '12h', 'regular'), { end: null, bars: 301 * 32 }, 'a session of 30m per bar');
    assert.deepEqual(intradayNeed({ end: null, bars: 100 }, '1m', 'regular'), { end: null, bars: 101 * 3 });
    assert.deepEqual(intradayNeed({ end: 1000, bars: 10 }, '4h', 'extended'), { end: 1000 + 4 * 3600 - 1, bars: 11 * 8 });
  });

  it('counts a provisional daily bar as the regular session with the volume of the whole day', () => {
    const session = minutes('2026-12-07', '04:00', '20:00');
    const daily = provisionalDaily(session, day('2026-12-07'))!;
    const regular = groupIntraday(session, 390, 'regular')[0];
    assert.deepEqual(daily, { ...regular, time: day('2026-12-07'), volume: 960 });
    assert.equal(provisionalDaily(minutes('2026-12-07', '04:00', '09:30'), day('2026-12-07')), undefined, 'before the open');
  });

  it('replaces a corrected minute instead of adding its volume again', () => {
    const held = minutes('2026-12-07', '10:00', '10:05');
    const corrected = { ...held[2], close: 99, volume: 7 };
    const next = upsertBars(held, [corrected, ...minutes('2026-12-07', '10:04', '10:06')]);
    assert.equal(next.length, 6);
    assert.equal(next.reduce((sum, bar) => sum + bar.volume, 0), 4 + 7 + 1, 'four held minutes, the corrected one, and 10:05');
    assert.equal(next[2].close, 99);
  });
});
