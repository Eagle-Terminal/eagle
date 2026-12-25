import assert from 'node:assert/strict';
import { it } from 'node:test';
import { utcDate } from './calendarDates.ts';

it('gives the date toISOString gives, at every edge of a day, before 1970 and when asked again', () => {
  const start = Date.UTC(1962, 0, 2), check = (ms: number) => assert.equal(utcDate(ms), new Date(ms).toISOString().slice(0, 10), String(ms));
  for (let round = 0; round < 2; round++) for (let day = 0; day < 25_000; day += 1) {
    const ms = start + day * 86_400_000;
    check(ms); check(ms + 86_399_999); check(ms + 52_200_000.5);
  }
  assert.throws(() => utcDate(NaN), RangeError);
  assert.throws(() => utcDate(8.64e15 + 1), RangeError);
});
