import assert from 'node:assert/strict';
import test from 'node:test';
import { financialResultsFromInputs } from './reportedResults.ts';

test('Sales (B) converts reported revenue once, without scaling EPS or growth', () => {
  const prior = { date: '2025-09-30', fiscalYear: 2025, quarter: 3, eps: 2, revenue: 80_000_000_000 };
  const latest = { date: '2026-09-30', fiscalYear: 2026, quarter: 3, eps: 3, revenue: 100_000_000_000 };
  const rows = [latest, prior];
  const result = financialResultsFromInputs({ quarter: rows, annual: rows }, '2026-12-16');
  for (const [actual, period] of [[result.quarter, 'Q3 2026'], [result.annual, '2026']] as const) {
    assert.deepEqual(actual[0], { period, eps: 3, sales: 100, epsChange: 50, salesChange: 25 });
  }
  assert.equal(latest.revenue, 100_000_000_000);
});
