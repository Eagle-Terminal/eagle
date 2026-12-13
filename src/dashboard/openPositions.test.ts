import assert from 'node:assert/strict';
import test from 'node:test';
import { openPositionReading, sortOpenPositions, totalOpenPositions, validOpenPositionDraft } from './openPositions.ts';
import type { OpenPosition } from './openPositions.ts';

const long: OpenPosition = { id: 'a', ticker: 'AAA', side: 'long', shares: 10, averagePrice: 100, currentPrice: 110, stop: 99 };
const short: OpenPosition = { id: 'b', ticker: 'BBB', side: 'short', shares: 4, averagePrice: 50, currentPrice: 55, stop: 66 };

test('calculates unrealized P/L and signed stop distance for long and short positions', () => {
  const a = openPositionReading(long);
  const b = openPositionReading(short);
  assert.deepEqual([a.profit, a.percent, a.distance], [100, 10, 10]);
  assert.deepEqual([b.profit, b.percent, b.distance], [-20, -10, 20]);
  assert.equal(openPositionReading({ ...short, stop: 44 }).distance, -20);
  assert.equal(openPositionReading({ ...long, currentPrice: 0 }).profit, -1000);
  assert.equal(openPositionReading({ ...long, currentPrice: 0 }).distance, undefined);
});

test('weights the total return by cost basis and leaves the total blank if a current price is missing', () => {
  const rows = [openPositionReading(long), openPositionReading(short)];
  const total = totalOpenPositions(rows);
  assert.equal(total.profit, 80);
  assert.ok(Math.abs((total.percent ?? 0) - 80 / 1200 * 100) < 1e-10);
  assert.deepEqual(totalOpenPositions([...rows, openPositionReading({ ...long, currentPrice: undefined })]), {});
});

test('puts unpriced positions last in both sort orders and rejects invalid entry values', () => {
  const missing = openPositionReading({ ...long, id: 'c', currentPrice: undefined });
  const rows = [missing, openPositionReading(long), openPositionReading(short)];
  assert.deepEqual(sortOpenPositions(rows, { column: 'profit', direction: 'descending' }).map(row => row.id), ['a', 'b', 'c']);
  assert.deepEqual(sortOpenPositions(rows, { column: 'profit', direction: 'ascending' }).map(row => row.id), ['b', 'a', 'c']);
  assert.equal(validOpenPositionDraft({ ...long, shares: 0 }), false);
  assert.equal(validOpenPositionDraft({ ...long, currentPrice: 0 }), true);
  assert.equal(validOpenPositionDraft({ ...long, currentPrice: NaN }), false);
});
