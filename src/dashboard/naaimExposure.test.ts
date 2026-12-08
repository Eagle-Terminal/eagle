import assert from 'node:assert/strict';
import test from 'node:test';
import { averageExposure, naaimReading, naaimScale, validNaaimReports } from './naaimExposure.ts';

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
