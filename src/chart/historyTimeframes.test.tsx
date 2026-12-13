import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import { nextTimeframeStart, timeframeStart } from './barAggregation.ts';
import type { Bar } from './barAggregation.ts';
import { HISTORY_DAILY_TIMEFRAMES } from './historyUniverse.ts';
import { benchmarkNeed, configureHistoryCache, coversStudyWindow, dailyNeed, groupDaily, historyTimeframesFor, useBenchmarkRanges, useTimeframeRange } from './historyPilot.ts';
import { alignUtcBenchmark } from './studies.ts';
import { rsLine } from './calc/rs.ts';
import type { HistoryNeed } from './chartView.ts';
import type { HistoryTimeframe } from './historyPilot.ts';

const DAY = 86400;
const at = (date: string) => Date.parse(date + 'T00:00:00Z') / 1000;
const iso = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);
// NYSE closures inside the test calendar: holidays fall on weekdays and have no daily bar.
const HOLIDAYS = new Set(['2024-01-01', '2024-01-15', '2024-02-19', '2024-03-29', '2024-05-27', '2024-06-19', '2024-07-04',
  '2024-09-02', '2024-11-28', '2024-12-25', '2025-01-01', '2025-01-09', '2025-01-20', '2025-02-17', '2025-04-18',
  '2025-05-26', '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25']);

/** Trading days from `first` to `last`, with an OHLCV that tells each day apart. */
function tradingDays(first: string, last: string): Bar[] {
  const bars: Bar[] = [];
  for (let time = at(first); time <= at(last); time += DAY) {
    const weekday = new Date(time * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6 || HOLIDAYS.has(iso(time))) continue;
    const n = bars.length;
    bars.push({ time, open: 100 + n, high: 110 + n + (n % 7), low: 90 + n - (n % 5), close: 101 + n, volume: 1000 + n });
  }
  return bars;
}

describe('grouped timeframe calendar', () => {
  it('counts calendar days for a crypto pair: 2D and 3D take the weekend days like any other, 1W holds seven', () => {
    const days: Bar[] = [];
    for (let time = at('2025-01-01'); time <= at('2025-01-31'); time += DAY) {
      const n = days.length;
      days.push({ time, open: 100 + n, high: 110 + n, low: 90 + n, close: 101 + n, volume: 1000 + n });
    }
    // Calendar days since the anchor Monday 1970-01-05: 20090 to 2025-01-06, so Friday 10th (20094) starts a block of
    // 2D and of 3D.
    assert.equal(iso(timeframeStart(at('2025-01-11'), '2D', true)), '2025-01-10', 'Saturday closes the block Friday opened');
    assert.equal(iso(timeframeStart(at('2025-01-12'), '2D', true)), '2025-01-12', 'Sunday opens one');
    assert.equal(iso(nextTimeframeStart(at('2025-01-12'), '2D', true)), '2025-01-14');
    assert.equal(iso(timeframeStart(at('2025-01-12'), '3D', true)), '2025-01-10', 'Friday, Saturday and Sunday');
    assert.equal(iso(nextTimeframeStart(at('2025-01-12'), '3D', true)), '2025-01-13');
    for (const [timeframe, length] of [['2D', 2], ['3D', 3], ['1W', 7]] as const) {
      const bars = groupDaily(days, timeframe, -Infinity, Infinity, 'continuous');
      const sizes = bars.map(bar => days.filter(day => timeframeStart(day.time, timeframe, true) === bar.time).length);
      assert.ok(sizes.slice(1, -1).every(size => size === length), `${timeframe}: ${length} days in every whole period (${sizes})`);
      assert.equal(sizes.reduce((sum, size) => sum + size, 0), days.length, `${timeframe}: every day once`);
    }
    assert.equal(iso(groupDaily(days, '1W', -Infinity, Infinity, 'continuous')[1].time), '2025-01-06', 'weeks start on Monday');
    assert.deepEqual(dailyNeed({ end: null, bars: 300 }, '1W', 'continuous'), { end: null, bars: 2107 }, 'seven days per week');
  });

  it('anchors 2D and 3D on weekdays from a fixed Monday, so weekends never split a block', () => {
    // 2025-01-06 is a Monday; 1970-01-05, the anchor, too. Weekdays since then: 2865 × 5 + 0.
    assert.equal(iso(timeframeStart(at('2025-01-06'), '2D')), '2025-01-06');
    assert.equal(iso(timeframeStart(at('2025-01-07'), '2D')), '2025-01-06');
    assert.equal(iso(timeframeStart(at('2025-01-10'), '2D')), '2025-01-10', 'Friday starts a block');
    assert.equal(iso(timeframeStart(at('2025-01-13'), '2D')), '2025-01-10', 'and the next Monday closes it');
    assert.equal(iso(nextTimeframeStart(at('2025-01-10'), '2D')), '2025-01-14');
    assert.equal(iso(timeframeStart(at('2025-01-07'), '3D')), '2025-01-03', 'Friday, Monday and Tuesday');
    assert.equal(iso(timeframeStart(at('2025-01-09'), '3D')), '2025-01-08');
    assert.equal(iso(timeframeStart(at('2025-01-13'), '3D')), '2025-01-13');
    assert.equal(iso(nextTimeframeStart(at('2025-01-09'), '3D')), '2025-01-13');
  });

  it('dates weeks by their Monday and pairs of weeks from the same fixed Monday', () => {
    assert.equal(iso(timeframeStart(at('2025-01-09'), '1W')), '2025-01-06');
    assert.equal(iso(timeframeStart(at('2025-01-09'), '2W')), '2025-01-06');
    assert.equal(iso(timeframeStart(at('2025-01-16'), '2W')), '2025-01-06');
    assert.equal(iso(timeframeStart(at('2025-01-21'), '2W')), '2025-01-20');
    assert.equal(iso(nextTimeframeStart(at('2025-01-16'), '2W')), '2025-01-20');
    // A year boundary does not restart the count.
    assert.equal(iso(timeframeStart(at('2025-12-31'), '2W')), '2025-12-22');
    assert.equal(iso(timeframeStart(at('2026-01-02'), '2W')), '2025-12-22');
    assert.equal(iso(timeframeStart(at('2026-01-02'), '1W')), '2025-12-29', 'a week across New Year stays one week');
  });

  it('groups months into calendar months, quarters, halves and years', () => {
    const date = at('2025-11-14');
    assert.deepEqual(['1M', '2M', '3M', '6M', '12M'].map(tf => iso(timeframeStart(date, tf as HistoryTimeframe))),
      ['2025-11-01', '2025-11-01', '2025-10-01', '2025-07-01', '2025-01-01']);
    assert.deepEqual(['1M', '2M', '3M', '6M', '12M'].map(tf => iso(nextTimeframeStart(date, tf as HistoryTimeframe))),
      ['2025-12-01', '2026-01-01', '2026-01-01', '2026-01-01', '2026-01-01']);
  });

  it('builds each period from its trading days: first open, highest high, lowest low, last close, summed volume', () => {
    const days = tradingDays('2024-01-01', '2025-12-31');
    for (const timeframe of HISTORY_DAILY_TIMEFRAMES) {
      const bars = groupDaily(days, timeframe, -Infinity, Infinity);
      let used = 0;
      for (const bar of bars) {
        const members = days.filter(day => timeframeStart(day.time, timeframe) === bar.time);
        used += members.length;
        assert.ok(members.length, `${timeframe} ${iso(bar.time)} has days`);
        assert.equal(bar.open, members[0].open);
        assert.equal(bar.close, members.at(-1)!.close);
        assert.equal(bar.high, Math.max(...members.map(day => day.high)));
        assert.equal(bar.low, Math.min(...members.map(day => day.low)));
        assert.equal(bar.volume, members.reduce((sum, day) => sum + day.volume, 0));
      }
      assert.equal(used, days.length, `${timeframe} uses every day once`);
      assert.ok(bars.every((bar, i) => !i || bar.time > bars[i - 1].time), `${timeframe} is in order`);
    }
  });

  it('shortens a block on a holiday without moving the blocks after it', () => {
    const days = tradingDays('2025-06-13', '2025-07-01');
    const twoDays = groupDaily(days, '2D', -Infinity, Infinity);
    const lengths = twoDays.map(bar => days.filter(day => timeframeStart(day.time, '2D') === bar.time).length);
    // Juneteenth (Thursday 19th) leaves the Thursday–Friday block with Friday only; it keeps the block's first date.
    assert.deepEqual(twoDays.map(bar => iso(bar.time)),
      ['2025-06-13', '2025-06-17', '2025-06-19', '2025-06-23', '2025-06-25', '2025-06-27', '2025-07-01']);
    assert.deepEqual(lengths, [2, 2, 1, 2, 2, 2, 1]);
    // A week starting on a holiday keeps the Monday date: MLK Day 2025-01-20.
    const week = groupDaily(tradingDays('2025-01-13', '2025-01-24'), '1W', -Infinity, Infinity);
    assert.deepEqual(week.map(bar => iso(bar.time)), ['2025-01-13', '2025-01-20']);
  });

  it('leaves out the periods a loaded stretch cuts, so grouped bars never change when more days arrive', () => {
    const days = tradingDays('2024-01-01', '2025-12-31');
    for (const timeframe of HISTORY_DAILY_TIMEFRAMES) {
      const whole = new Map(groupDaily(days, timeframe, -Infinity, Infinity).map(bar => [bar.time, bar]));
      // Stretches cut at arbitrary days, as older pages and historical views load them.
      for (const [first, last] of [[37, 400], [123, 260], [5, days.length - 1], [300, 301]]) {
        const stretch = days.slice(first, last + 1);
        const to = last === days.length - 1 ? Infinity : days[last + 1].time;
        for (const bar of groupDaily(stretch, timeframe, stretch[0].time, to)) {
          if (to === Infinity && bar.time === [...whole.keys()].at(-1)) continue;
          assert.deepEqual(bar, whole.get(bar.time), `${timeframe} ${iso(bar.time)} from days ${first}-${last}`);
        }
      }
    }
    // The current period at the head shows the closed sessions it has so far.
    const head = groupDaily(days.slice(-30), '1M', days.at(-30)!.time, Infinity);
    assert.equal(iso(head.at(-1)!.time), '2025-12-01');
    assert.equal(head.at(-1)!.close, days.at(-1)!.close);
  });

  it('asks for the daily bars of the periods it shows, through the end of the period at a historical date', () => {
    assert.deepEqual(dailyNeed({ end: null, bars: 300 }, '1W'), { end: null, bars: 1505 });
    assert.deepEqual(dailyNeed({ end: at('2025-01-06'), bars: 10 }, '1W'), { end: at('2025-01-13') - 1, bars: 55 });
    assert.deepEqual(dailyNeed({ end: at('2025-04-01'), bars: 4 }, '3M'), { end: at('2025-07-01') - 1, bars: 330 });
    const all = ['1m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', ...HISTORY_DAILY_TIMEFRAMES];
    assert.deepEqual(historyTimeframesFor('ZTS'), all, 'every asset has the twenty timeframes');
    assert.deepEqual(historyTimeframesFor('AAPL'), all);
  });
});

const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)); });

/** Stand-in for /api/chart-history over the trading days: a 750-day head and ranges with before/after/bars. */
function dailyService(days: Bar[]) {
  const calls: string[] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url, 'http://localhost').searchParams;
    assert.equal(params.get('interval'), '1D', 'grouped timeframes read the daily series');
    if (!params.has('before')) {
      calls.push(params.get('symbol') === 'ZTS' ? 'head' : `${params.get('symbol')} head`);
      return new Response(JSON.stringify({ bars: days.slice(-750), reachedStart: days.length <= 750 }),
        { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
    }
    const before = Number(params.get('before'));
    const after = params.has('after') ? Number(params.get('after')) : -Infinity;
    const wanted = Number(params.get('bars'));
    calls.push((params.get('symbol') === 'ZTS' ? '' : params.get('symbol') + ' ') + `before ${iso(before)} bars ${wanted}`);
    const window = days.filter(day => day.time < before && day.time > after);
    return new Response(JSON.stringify({ bars: window.slice(-wanted), reachedStart: window.length <= wanted, coveredUntil: before }),
      { status: 200 });
  });
  return calls;
}

function TimeframeChart({ need }: { need: (timeframe: HistoryTimeframe) => HistoryNeed }) {
  const [timeframe, setTimeframe] = useState<HistoryTimeframe>('1D');
  const history = useTimeframeRange('ZTS', timeframe, need(timeframe));
  const bars = history.bars;
  return <div>
    <p aria-label="Chart">{bars?.length ? `${timeframe} ${bars.length} ${iso(bars[0].time)} ${iso(bars.at(-1)!.time)}` : 'Loading'}
      {history.loading ? ' loading' : ''}</p>
    {HISTORY_DAILY_TIMEFRAMES.map(item => <button key={item} type="button" aria-label={item} onClick={() => setTimeframe(item)} />)}
  </div>;
}

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureHistoryCache({ reset: true });
});

describe('grouped timeframes on the history cache', () => {
  it('shares one daily series among the timeframes and calls the service again only for days it lacks', async () => {
    const days = tradingDays('2024-01-01', '2025-12-31');
    const calls = dailyService(days);
    const needs = new Map<HistoryTimeframe, HistoryNeed>();
    // A stable need per timeframe, as the panel's memo gives it: 300 bars and no warm-up.
    const need = (timeframe: HistoryTimeframe) => needs.get(timeframe) ??
      needs.set(timeframe, { end: null, bars: timeframe === '1D' ? 1 : 300 }).get(timeframe)!;
    await render(<TimeframeChart need={need} />);
    await settle();
    assert.equal(byLabel('Chart').textContent, `1D ${days.length} 2024-01-02 2025-12-31`);
    assert.deepEqual(calls, ['head']);

    await click(byLabel('1W'));
    await settle();
    // 300 weeks need 1,505 days: the older page reaches the start of the history.
    assert.deepEqual(calls, ['head']);
    assert.match(byLabel('Chart').textContent!, /^1W 105 2024-01-01 2025-12-29$/);

    for (const timeframe of HISTORY_DAILY_TIMEFRAMES) {
      await click(byLabel(timeframe));
      await settle();
      assert.doesNotMatch(byLabel('Chart').textContent!, /Loading|loading/, timeframe);
    }
    assert.deepEqual(calls, ['head'], 'the head already holds the whole history: no timeframe asks again');
  });

  it('loads older days once for a long timeframe and reuses them on every other timeframe', async () => {
    const days = tradingDays('2024-01-01', '2025-12-31').concat();
    // A longer history: 2016 to 2025 with the same calendar rule (weekends only before 2024).
    const older: Bar[] = [];
    for (let time = at('2016-01-04'); time < at('2024-01-01'); time += DAY) {
      const weekday = new Date(time * 1000).getUTCDay();
      if (weekday !== 0 && weekday !== 6) older.push({ time, open: 50, high: 55, low: 45, close: 51, volume: 10 });
    }
    const all = [...older, ...days];
    const calls = dailyService(all);
    const needs = new Map<HistoryTimeframe, HistoryNeed>();
    const need = (timeframe: HistoryTimeframe) => needs.get(timeframe) ??
      needs.set(timeframe, { end: null, bars: timeframe === '1D' ? 1 : 300 }).get(timeframe)!;
    await render(<TimeframeChart need={need} />);
    await settle();
    await click(byLabel('1M'));
    await settle();
    const afterMonthly = calls.length;
    assert.ok(afterMonthly > 1, 'monthly asks for the older days');
    assert.match(byLabel('Chart').textContent!, /^1M 120 2016-01-01 2025-12-01$/);
    for (const timeframe of [...HISTORY_DAILY_TIMEFRAMES].reverse()) {
      await click(byLabel(timeframe));
      await settle();
    }
    assert.equal(calls.length, afterMonthly, 'switching among timeframes covered by the cache makes no request');
  });
});

function Benchmark({ need }: { need: HistoryNeed }) {
  const bars = useBenchmarkRanges(['SPY'], '1W', need).SPY;
  return <p aria-label="SPY">{bars?.length ? `${bars.length} ${iso(bars[0].time)} ${iso(bars.at(-1)!.time)}` : 'Loading'}</p>;
}

describe('relative-strength benchmarks on grouped timeframes', () => {
  it('loads the benchmark days a weekly view needs past the 750-day head, and reuses them on a return', async () => {
    const older: Bar[] = [];
    for (let time = at('2016-01-04'); time < at('2024-01-01'); time += DAY) {
      const weekday = new Date(time * 1000).getUTCDay();
      if (weekday !== 0 && weekday !== 6) older.push({ time, open: 50, high: 55, low: 45, close: 51, volume: 10 });
    }
    const days = [...older, ...tradingDays('2024-01-01', '2025-12-31')];
    const calls = dailyService(days);
    // 300 weeks and a 49-week warm-up: about 1,750 days, far past the 750 newest.
    const need = { end: null, bars: 349 };
    await render(<Benchmark need={need} />);
    await settle();
    assert.deepEqual(calls, ['SPY head', 'SPY before 2023-01-18 bars 1000']);
    const shown = byLabel('SPY').textContent;
    assert.match(shown!, /^354 2019-03-25 2025-12-29$/);
    // The weekly benchmark bars are the same as grouping every day at once.
    const whole = groupDaily(days, '1W', -Infinity, Infinity);
    assert.equal(whole.at(-354)!.time, at('2019-03-25'));

    await cleanup();
    await render(<Benchmark need={{ end: null, bars: 349 }} />);
    await settle();
    assert.equal(byLabel('SPY').textContent, shown);
    // A historical view inside the covered days asks for nothing either.
    await cleanup();
    await render(<Benchmark need={{ end: at('2021-06-07'), bars: 100 }} />);
    await settle();
    assert.equal(byLabel('SPY').textContent, shown, 'the cached stretch that holds the date');
    assert.deepEqual(calls, ['SPY head', 'SPY before 2023-01-18 bars 1000'], 'revisiting covered days makes no request');
  });

  it('asks for the benchmark over the dates of a thinly traded chart, not for its count of bars', () => {
    // A 30m chart of an asset that trades twice a session (10:00 and 15:30), over the 20 sessions from 2 November 2026.
    const sessions = tradingDays('2026-11-02', '2026-12-04').map(day => day.time).filter(day => !['2026-11-26'].includes(iso(day)));
    const thin: Bar[] = sessions.flatMap(day => [600, 930].map((minute, i) => ({ time: day + minute * 60, open: 10, high: 11, low: 9, close: 10 + i, volume: 5 })));
    const need = { end: null, bars: 40 };
    const wide = benchmarkNeed(thin, need, '30m', 'regular');
    // A liquid benchmark: 13 bars of 30m a regular session, 7 on the early close of 27 November.
    const spy = sessions.flatMap(day => Array.from({ length: iso(day) === '2026-11-27' ? 7 : 13 }, (_, i) =>
      ({ time: day + (570 + 30 * i) * 60, open: 1, high: 1, low: 1, close: 1, volume: 1 })));
    // Its bars from the chart's first needed bar to its last one.
    assert.equal(wide.end, null);
    assert.equal(wide.bars, spy.filter(bar => bar.time >= thin.at(-40)!.time && bar.time <= thin.at(-1)!.time).length);
    // A benchmark loaded for that need covers the chart's first needed bar; one loaded for 40 bars does not.
    assert.equal(coversStudyWindow(thin, spy.slice(-wide.bars), need), true);
    assert.equal(coversStudyWindow(thin, spy.slice(-need.bars), need), false);
    // A liquid chart keeps its own need; so does a daily chart that trades every day.
    assert.deepEqual(benchmarkNeed(spy, need, '30m', 'regular'), need);
    const days = tradingDays('2025-01-02', '2025-12-31');
    // Holidays before the app's calendar (2026) count as weekdays: a few bars more than the chart's at most.
    const daily = benchmarkNeed(days, { end: null, bars: 100 }, '1D', 'regular').bars;
    assert.ok(daily >= 100 && daily <= 106, `${daily} daily bars for 100`);
    const weekly = benchmarkNeed(groupDaily(days, '1W', -Infinity, Infinity), { end: null, bars: 30 }, '1W', 'regular').bars;
    assert.ok(weekly >= 30 && weekly <= 33, `${weekly} weeks for 30`);
  });
});

describe('RS line of a crypto pair intraday against SPY', () => {
  // SPY's Regular 30m bars on the New York clock, each closing at a price that tells its date and the minute it ends.
  const wall = (date: string, minute: number) => Date.parse(date + 'T00:00:00Z') / 1000 + minute * 60;
  const spy = (dates: readonly string[], close = 960) => dates.flatMap(date => Array.from({ length: (close - 570) / 30 }, (_, i) =>
    ({ time: wall(date, 570 + i * 30), close: Number(date.slice(5).replace('-', '')) * 10_000 + 600 + i * 30 })));
  const utc = (text: string) => Date.parse(text + 'Z') / 1000;
  const priceAt = (monthDay: string, minute: number) => Number(monthDay.replace('-', '')) * 10_000 + minute;
  const align = (times: readonly string[], minutes: number, bench: readonly { time: number; close: number }[], benchMinutes = 30) =>
    alignUtcBenchmark(times.map(text => ({ time: utc(text) })), { step: minutes * 60, benchStep: benchMinutes * 60 }, bench);

  it('compares each bar at its end, an instant, with the newest SPY bar closed by then, on New York winter and summer time', () => {
    // Winter (UTC−5): the 1h bar of 14:00 UTC ends at 10:00 ET, with SPY's bar of 9:30 to 10:00; 13:00 UTC ends before
    // the open; 20:00 UTC ends at the close; 21:00 UTC after it.
    const winter = spy(['2026-12-08']);
    assert.deepEqual(align(['2026-12-08T13:00', '2026-12-08T14:00', '2026-12-08T14:30', '2026-12-08T20:00', '2026-12-08T21:00'], 60, winter),
      [NaN, priceAt('12-08', 600), priceAt('12-08', 630), priceAt('12-08', 960), NaN]);
    // 4h from midnight UTC: 12:00 to 16:00 UTC ends at 11:00 ET, 16:00 to 20:00 at 15:00 ET; 20:00 to 24:00 after the close.
    assert.deepEqual(align(['2026-12-08T08:00', '2026-12-08T12:00', '2026-12-08T16:00', '2026-12-08T20:00'], 240, winter),
      [NaN, priceAt('12-08', 660), priceAt('12-08', 900), NaN]);
    // Summer (UTC−4): the same 4h bars end at 12:00 and 16:00 ET.
    assert.deepEqual(align(['2026-07-07T12:00', '2026-07-07T16:00', '2026-07-07T20:00'], 240, spy(['2026-07-07'])),
      [priceAt('07-07', 720), priceAt('07-07', 960), NaN]);
    // A bar ending inside a SPY bar takes the one before it, never the one still open: 15m on 5m bars, 10:10 to 10:25 ET.
    const fives = Array.from({ length: 78 }, (_, i) => ({ time: wall('2026-12-08', 570 + i * 5), close: priceAt('12-08', 575 + i * 5) }));
    assert.deepEqual(align(['2026-12-08T15:10'], 15, fives, 5), [priceAt('12-08', 625)]);
    assert.deepEqual(align(['2026-12-08T14:30', '2026-12-08T14:31'], 1, fives, 5), [NaN, NaN], 'nothing of the session closed by 9:32');
  });

  it('pauses outside the Regular session: after an early close, on a holiday and over a weekend, and resumes with the next session', () => {
    // 27 November 2026 closes at 13:00 ET (18:00 UTC); 25 December is a holiday; 26 and 27 December a weekend.
    const bench = [...spy(['2026-11-27'], 780), ...spy(['2026-12-24'], 780), ...spy(['2026-12-28'])];
    const hours = ['2026-11-27T17:00', '2026-11-27T18:00', '2026-12-25T15:00', '2026-12-26T15:00', '2026-12-27T20:00',
      '2026-12-28T13:00', '2026-12-28T14:00', '2026-12-28T15:00'];
    assert.deepEqual(align(hours, 60, bench),
      [priceAt('11-27', 780), NaN, NaN, NaN, NaN, NaN, priceAt('12-28', 600), priceAt('12-28', 660)],
      'the early close ends the session; the holiday and the weekend take no price of the session before; Monday takes its own');
  });

  it('compares a bar still forming at the time of the update, with the benchmark bars closed by then, and a closed bar at its end', () => {
    // 15:20 UTC (10:20 ET), the BTC bar of 12:00 to 16:00 UTC forming: SPY's bar closed at 10:00 ET, not the one of 11:00 ET.
    const winter = spy(['2026-12-08']);
    const forming = [{ time: utc('2026-12-08T12:00') }];
    const through = utc('2026-12-08T15:20');
    const step = { step: 240 * 60, benchStep: 30 * 60 };
    assert.deepEqual(alignUtcBenchmark(forming, { ...step, through }, winter), [priceAt('12-08', 600)]);
    assert.deepEqual(alignUtcBenchmark(forming, step, winter), [priceAt('12-08', 660)], 'a closed bar: its end');
    // The bar that closes at 15:30 is still open at 15:20; an hour later it counts.
    assert.deepEqual(alignUtcBenchmark([{ time: utc('2026-12-08T15:00') }], { step: 30 * 60, benchStep: 30 * 60, through }, winter), [priceAt('12-08', 600)]);
    assert.deepEqual(alignUtcBenchmark([{ time: utc('2026-12-08T15:00') }], { step: 30 * 60, benchStep: 30 * 60, through: utc('2026-12-08T16:20') }, winter), [priceAt('12-08', 630)], 'closed by 16:20: its own end, 10:30 ET');
    // Still paused outside the session: forming at 22:10 UTC (after the close), and back on the next session.
    assert.deepEqual(alignUtcBenchmark([{ time: utc('2026-12-08T20:00') }], { ...step, through: utc('2026-12-08T22:10') }, winter), [NaN]);
  });

  it('steps the anchor back from a benchmark gap only for a crypto pair intraday', () => {
    const bars = [100, 110, 120, 130, 140].map(close => ({ time: 0, close }));
    const bench = [100, 100, 100, NaN, 100];
    const first = rsLine(bars, bench, 1);
    assert.ok([100, 110, 120, NaN, 140].every((value, i) => Number.isNaN(value) ? Number.isNaN(first[i]) : Math.abs(first[i] - value) < 1e-9), 'stocks and daily: the first value anchors');
    assert.ok(Math.abs(rsLine(bars, bench, 1, true)[0] - 100 / 1.2) < 1e-9, 'crypto intraday: the last value before the gap anchors');
  });
});
