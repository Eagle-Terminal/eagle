import assert from 'node:assert/strict';
import { it } from 'node:test';
import { earningsDayStats, earningsGrade, earningsMetrics, earningsMonday, earningsPercent, earningsWatchlistGroups, earningsWeek, validEarningsSettings } from './earningsCalendar.ts';
import type { EarningsEvent } from './earningsCalendar.ts';

const result: EarningsEvent = {
  date: '2026-01-02', symbol: 'SAMPLE', company: 'Sample', timing: 'BMO', certainty: 'Confirmed',
  marketCap: 500, sector: 'Energy', actual: { eps: -.5, sales: 120 }, estimate: { eps: -1, sales: 100 }, priorYear: { eps: -2, sales: 100 },
};

it('uses an absolute reference for loss comparisons and keeps estimates separate from reported surprises', () => {
  assert.equal(earningsPercent(-.5, -1), 50);
  assert.equal(earningsPercent(1, 0), undefined);
  assert.equal(earningsMetrics(result).epsGrowth, 75);
  assert.equal(earningsMetrics({ ...result, actual: undefined }).epsGrowth, 50);
  assert.equal(earningsMetrics({ ...result, actual: undefined }).epsSurprise, undefined);
  assert.equal(earningsGrade(result).text, 'Beat');
  assert.equal(earningsGrade({ ...result, bigSurprise: true }).text, 'Big beat');
  assert.equal(earningsGrade({ ...result, actual: { eps: -2 }, bigSurprise: true }).text, 'Big miss');
  assert.equal(earningsGrade({ ...result, estimate: undefined }).text, 'Reported');
  assert.equal(earningsGrade({ ...result, actual: { eps: -1 } }).text, 'In line');
});

it('navigates through a year boundary and applies inclusive filters without treating missing values as zero', () => {
  const monday = earningsMonday('2026-01-02');
  assert.equal(monday, '2025-12-29');
  const upcoming = { ...result, actual: undefined };
  const week = earningsWeek([result, upcoming], monday, { marketCap: [500, 500], epsSurprise: [0, null] });
  assert.equal(week.length, 7);
  assert.equal(week.at(-1)?.date, '2026-01-04');
  assert.deepEqual(week[4].events, [result]);
  assert.equal(validEarningsSettings({ view: 'table', week: '2026-02-30', ranges: {}, hidden: [] }), false);
  assert.equal(validEarningsSettings({ view: 'table', week: monday, ranges: {}, hidden: [] }), true);
});

it('calculates daily averages and deduplicates watchlists by day and timing', () => {
  const upcoming: EarningsEvent = { ...result, symbol: 'UPCOMING', timing: 'AMC', actual: undefined };
  const stats = earningsDayStats([result, upcoming]);
  assert.deepEqual(stats, { epsGrowth: 75, salesGrowth: 20, surprise: 50, sectors: [['Energy', 1]] });
  const grouped = earningsWatchlistGroups(earningsWeek([result, result, upcoming], earningsMonday(result.date), {}));
  assert.deepEqual(grouped.map(item => [item.timing, item.symbols]), [['BMO', ['SAMPLE']], ['AMC', ['UPCOMING']]]);
});
