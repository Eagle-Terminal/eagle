import assert from 'node:assert/strict';
import test from 'node:test';
import { performanceValue, rankPerformance } from './performanceChart.ts';
import type { PerformanceView } from './performanceChart.ts';

const view: PerformanceView = { source: 'list:universe', field: 'PCT_D', direction: 'descending' };

test('ranks signed values on a shared magnitude scale and retains unquoted assets', () => {
  const symbols = ['BBB', 'CCC', 'AAA', 'CCC', 'DDD'];
  const metrics = { AAA: { PCT_D: -4 }, BBB: { PCT_D: 2 }, CCC: { PCT_D: 0 } };
  const ranked = rankPerformance(symbols, metrics, view);
  assert.deepEqual(ranked.map(row => [row.symbol, row.value, row.length]), [
    ['BBB', 2, 0.5], ['CCC', 0, 0], ['AAA', -4, 1], ['DDD', undefined, 0],
  ]);
  assert.deepEqual(rankPerformance(symbols, metrics, { ...view, direction: 'ascending' }).map(row => row.symbol),
    ['AAA', 'CCC', 'BBB', 'DDD']);
});

test('uses the correct quote reference for session, open, high, low and premarket changes', () => {
  const quote = { PRICE: 110, PREVIOUS_CLOSE: 100, OPEN: 105, HIGH: 113, LOW: 103, PRE_MARKET_PRICE: 98 };
  assert.deepEqual((['CHANGE_D', 'CHANGE_OPEN', 'CHANGE_HIGH', 'CHANGE_LOW', 'CHANGE_PRE_MARKET'] as const)
    .map(field => performanceValue(quote, field)), [10, 5, -3, 7, -2]);
  assert.ok(Math.abs((performanceValue(quote, 'PCT_OPEN') ?? 0) - 100 * (110 / 105 - 1)) < 1e-10);
  assert.equal(performanceValue({ PRICE: 110 }, 'CHANGE_D'), undefined);
  assert.equal(performanceValue({ ...quote, CHANGE_D: 11 }, 'CHANGE_D'), 11);
});
