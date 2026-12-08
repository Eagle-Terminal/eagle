import assert from 'node:assert/strict';
import test from 'node:test';
import { PREVIEW_NAAIM_PRICES, PREVIEW_NAAIM_REPORTS } from './naaimExposurePreview.ts';
import { averageExposure, naaimBacktest, naaimBenchmarkPoints, naaimContext, naaimReading, naaimScale, validNaaimReports } from './naaimExposure.ts';

test('averages manager responses including short and leveraged exposure', () => {
  assert.equal(averageExposure([-100, 25, 100, 175]), 50);
  assert.equal(averageExposure([0, 0]), 0);
  assert.equal(averageExposure([]), undefined);
  assert.equal(averageExposure([201]), undefined);
  assert.equal(averageExposure([NaN]), undefined);
});

test('compares with the previous publication and uses only prior readings in the calendar six-month window', () => {
  const reports = [
    { date: '2025-08-27', exposure: 5 },
    { date: '2025-08-31', exposure: 41 },
    { date: '2025-12-24', exposure: 87 },
    { date: '2026-02-25', exposure: 63.5 },
    { date: '2026-02-28', exposure: 31 },
    { date: '2026-03-04', exposure: 95 },
  ];
  assert.deepEqual(naaimReading(reports, 4), {
    date: '2026-02-28', exposure: 31, change: -32.5, low: 41, high: 87,
  });
  assert.deepEqual(naaimReading(reports, 0), {
    date: '2025-08-27', exposure: 5, change: undefined, low: undefined, high: undefined,
  });
});

test('rejects duplicate and malformed reporting dates and out-of-range values', () => {
  const report = { date: '2026-03-18', exposure: -30 };
  assert.equal(validNaaimReports([report]), true);
  assert.equal(validNaaimReports([report, report]), false);
  assert.equal(validNaaimReports([{ ...report, exposure: 300 }]), false);
  assert.equal(validNaaimReports([{ ...report, date: '2026-02-30' }]), false);
});

test('retains the fully invested reference and shows short or leveraged average exposure', () => {
  const scale = naaimScale([{ date: '2026-03-18', exposure: -140 }, { date: '2026-03-25', exposure: 127.5 }]);
  assert.ok(scale.min <= -140 && scale.max >= 127.5);
  assert.ok(scale.ticks.includes(100));
});

test('classifies only strict six-month extremes and excludes the current and future values', () => {
  const reports = [
    { date: '2025-08-31', exposure: 60 },
    { date: '2025-09-10', exposure: 60 },
    { date: '2026-01-21', exposure: 35 },
    { date: '2026-02-25', exposure: 20 },
    { date: '2026-03-04', exposure: 60 },
    { date: '2026-03-11', exposure: 60 },
    { date: '2026-03-18', exposure: 65 },
    { date: '2026-03-25', exposure: 65 },
  ];
  assert.equal(naaimContext(reports, 3).extreme, undefined);
  assert.deepEqual(naaimContext(reports, 6), {
    low: 20, high: 60, extreme: 'high', percentile: 100, weeklyChange: 5,
    zScore: naaimContext(reports, 6).zScore, fourWeekChange: 30,
  });
  assert.ok((naaimContext(reports, 6).zScore ?? 0) > 0);
  assert.equal(naaimContext(reports, 7).extreme, undefined);
  assert.equal(naaimContext(reports, 7).percentile, 90);
});

test('aligns benchmarks only with available closes at or before each report', () => {
  const reports = ['2025-08-18', '2025-08-20', '2025-08-27', '2025-09-10'].map(date => ({ date, exposure: 60 }));
  assert.deepEqual(naaimBenchmarkPoints(reports, { '2025-08-19': 100, '2025-08-22': 105 }),
    [undefined, 100, 105, undefined]);
});

test('backtests both directions using only completed trading-session horizons', () => {
  const reports = [
    { date: '2025-07-30', exposure: 50 },
    { date: '2025-10-29', exposure: 55 },
    { date: '2026-02-04', exposure: 10 },
    { date: '2026-03-04', exposure: 110 },
  ];
  const prices = {
    '2026-02-04': 90, '2026-02-05': 100, '2026-02-06': 101, '2026-02-09': 103, '2026-02-10': 103,
    '2026-02-11': 105, '2026-02-12': 112, '2026-02-13': 115,
    '2026-03-04': 120, '2026-03-05': 100, '2026-03-06': 99, '2026-03-09': 98, '2026-03-10': 97,
    '2026-03-11': 96, '2026-03-12': 95,
  };
  const [low, high, missing] = naaimBacktest(reports, { SPY: prices });
  assert.equal(low.stats[0]?.samples, 1);
  assert.ok(Math.abs((low.stats[0]?.average ?? 0) - 12) < 1e-8);
  assert.equal(low.stats[0]?.hitRate, 100);
  assert.equal(high.stats[0]?.hitRate, 100);
  assert.ok((high.stats[0]?.average ?? 0) < 0);
  assert.equal(high.stats[1], undefined);
  assert.ok(missing.stats.every(value => value === undefined));
});

test('preview has five years of weekly readings with completed backtests for both benchmark directions', () => {
  assert.equal(PREVIEW_NAAIM_REPORTS.length, 260);
  assert.ok(validNaaimReports(PREVIEW_NAAIM_REPORTS));
  assert.ok(naaimBacktest(PREVIEW_NAAIM_REPORTS, PREVIEW_NAAIM_PRICES)
    .every(row => row.stats.every(result => (result?.samples ?? 0) > 0)));
});
