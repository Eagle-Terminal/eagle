import assert from 'node:assert/strict';
import test from 'node:test';
import { analystRatingCounts, analystRatingRows, defaultAnalystRatings, targetDirection, validAnalystRatingDays } from './analystRatings.ts';
import type { AnalystRatingDay } from './analystRatings.ts';
import { isWeekday } from './calendarDates.ts';

const day: AnalystRatingDay = {
  date: '2026-03-20',
  brief: ['Example brief'],
  rows: [
    { id: 'a', symbol: 'AAA', company: 'A', action: 'Downgrade', firm: 'Research A', targetFrom: 9, targetTo: 10 },
    { id: 'b', symbol: 'BBB', company: 'B', action: 'Reiterate', firm: 'Research B', targetFrom: 34, targetTo: 30 },
    { id: 'c', symbol: 'AAA', company: 'A', action: 'Initiate', firm: 'Research C', targetTo: 12 },
    { id: 'd', symbol: 'CCC', company: 'C', action: 'Upgrade', firm: 'Research D' },
  ],
};

test('filters the table without changing full-session totals or dropping separate calls for the same symbol', () => {
  assert.deepEqual(analystRatingCounts(day.rows), { Upgrade: 1, Downgrade: 1, Initiate: 1, Reiterate: 1 });
  assert.deepEqual(analystRatingRows(day.rows, { ...defaultAnalystRatings, action: 'Downgrade' }).map(row => row.id), ['a']);
  assert.deepEqual(analystRatingRows(day.rows, defaultAnalystRatings).map(row => row.id), ['a', 'b', 'c', 'd']);
});

test('colors the change in target independently of the rating action', () => {
  assert.deepEqual(day.rows.map(targetDirection), ['up', 'down', undefined, undefined]);
  assert.equal(targetDirection({ ...day.rows[0], targetTo: 9 }), undefined);
});

test('sorts numeric targets with unavailable targets last in both directions', () => {
  const rows = (descending: boolean) => analystRatingRows(day.rows, {
    ...defaultAnalystRatings, sort: { column: 'targetTo', descending },
  }).map(row => row.id);
  assert.deepEqual(rows(false), ['a', 'c', 'b', 'd']);
  assert.deepEqual(rows(true), ['b', 'c', 'a', 'd']);
});

test('validates provider sessions, stays on weekdays and rejects duplicate events and invalid targets', () => {
  assert.equal(validAnalystRatingDays([day]), true);
  assert.equal(validAnalystRatingDays([day, day]), false);
  assert.equal(validAnalystRatingDays([{ ...day, date: '2026-03-21' }]), false);
  assert.equal(isWeekday('2026-03-22'), false);
  assert.equal(isWeekday('2026-03-23'), true);
  assert.equal(validAnalystRatingDays([{ ...day, rows: [day.rows[0], day.rows[0]] }]), false);
  assert.equal(validAnalystRatingDays([{ ...day, rows: [{ ...day.rows[0], targetTo: Infinity }] }]), false);
});
