import assert from 'node:assert/strict';
import test from 'node:test';
import { marketStatus } from './marketSessions.ts';

test('NYSE follows New York daylight saving time and early holiday closes', () => {
  for (const date of ['2026-11-30T14:30:00Z', '2027-06-07T13:30:00Z']) {
    assert.equal(marketStatus('us', new Date(date))?.open, true);
  }
  assert.deepEqual(marketStatus('us', new Date('2026-11-27T18:00:00Z')), {
    open: false, changesAt: Date.parse('2026-11-30T14:30:00Z'),
  });
});

test('Tokyo reopens after lunch and skips exchange holidays', () => {
  assert.deepEqual(marketStatus('asia', new Date('2026-11-30T03:00:00Z')), {
    open: false, changesAt: Date.parse('2026-11-30T03:30:00Z'),
  });
  assert.deepEqual(marketStatus('asia', new Date('2026-12-31T00:00:00Z')), {
    open: false, changesAt: Date.parse('2027-01-04T00:00:00Z'),
  });
});

test('B3 opens late on Ash Wednesday; unknown calendars return no status', () => {
  assert.deepEqual(marketStatus('brazil', new Date('2027-02-10T14:00:00Z')), {
    open: false, changesAt: Date.parse('2027-02-10T16:00:00Z'),
  });
  assert.equal(marketStatus('europe', new Date('2028-05-20T10:00:00Z')), undefined);
});
