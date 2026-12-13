import assert from 'node:assert/strict';
import test from 'node:test';
import { cotReportRows, cotScale, nearestCotWeek, validCotMarkets } from './cotPositioning.ts';
import type { CotMarket } from './cotPositioning.ts';

const market: CotMarket = {
  id: 'TEST', name: 'Test Futures',
  reports: [
    { date: '2026-03-03', positions: { commercial: { long: 8, short: 16 },
      noncommercial: { long: 14, short: 7 }, nonreportable: { long: 4, short: 3 } } },
    { date: '2026-03-17', positions: { commercial: { long: 12, short: 20 },
      noncommercial: { long: 18, short: 9 }, nonreportable: { long: 3, short: 4 } } },
  ],
};

test('subtracts short positions from long positions and compares to the previous published report', () => {
  const [previous, latest] = market.reports;
  assert.deepEqual(cotReportRows(latest, previous).map(row => [row.net, row.change]), [[-8, 0], [9, 2], [-1, -2]]);
  assert.ok(cotReportRows(previous).every(row => row.change === undefined));
});

test('rejects duplicate or invalid dates, and non-integer or negative counts', () => {
  assert.equal(validCotMarkets([market]), true);
  assert.equal(validCotMarkets([market, market]), false);
  assert.equal(validCotMarkets([{ ...market, reports: [market.reports[0], market.reports[0]] }]), false);
  assert.equal(validCotMarkets([{ ...market, reports: [{ ...market.reports[0], date: '2026-02-31' }] }]), false);
  const report = market.reports[0];
  const positions = { ...report.positions, commercial: { long: -1, short: 8 } };
  assert.equal(validCotMarkets([{ ...market, reports: [{ ...report, positions }] }]), false);
});

test('keeps zero at the center and selects the nearest observed report over calendar gaps', () => {
  assert.equal(cotScale(market.reports), 10);
  const dates = [0, 7, 21];
  assert.equal(nearestCotWeek(dates, -5), 0);
  assert.equal(nearestCotWeek(dates, 10), 1);
  assert.equal(nearestCotWeek(dates, 16), 2);
});

test('keeps large weekly positions readable without doubling the scale at a round number', () => {
  const report = market.reports[0];
  const positions = { ...report.positions, noncommercial: { long: 112_000, short: 0 } };
  assert.equal(cotScale([{ ...report, positions }]), 120_000);
  assert.equal(cotScale([]), 2);
});
