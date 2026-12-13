import assert from 'node:assert/strict';
import { it } from 'node:test';
import { rankThemes, themeReturn } from './themeTracker.ts';

const last = '2026-01-05';
const bar = (date: string, close: number, open?: number) => ({ date, close, open });

it('separates the overnight change from the open and starts YTD at the first open of the year', () => {
  const bars = [bar('2025-12-31', 80), bar('2026-01-02', 100, 90), bar(last, 110, 125)];
  assert.equal(themeReturn(bars, 'today', last), .1);
  assert.equal(themeReturn(bars, 'since-open', last), -.12);
  assert.equal(themeReturn(bars, 'ytd', last), 20 / 90);
  assert.equal(themeReturn(bars, '1w', last), undefined);
  assert.equal(themeReturn(bars, 'today', '2026-01-06'), undefined);
});

it('calculates rolling performance over 5, 21 and 63 sessions', () => {
  const bars = Array.from({ length: 64 }, (_, index) => bar(
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10), 100 + index));
  const date = bars.at(-1)!.date;
  assert.equal(themeReturn(bars, '1w', date), 5 / 158);
  assert.equal(themeReturn(bars, '1m', date), 21 / 142);
  assert.equal(themeReturn(bars, '3m', date), 63 / 100);
});

it('ranks baskets and members, keeps unavailable returns last and deduplicates members', () => {
  const quotes = {
    TOP: [bar('2026-01-02', 100), bar(last, 120)],
    LOW: [bar('2026-01-02', 100), bar(last, 90)],
    STALE: [bar('2025-12-31', 100), bar('2026-01-02', 180)],
  };
  const ranking = rankThemes([
    { id: 'empty', name: 'Unavailable', symbols: ['STALE'] },
    { id: 'blue', name: 'Mixed', symbols: ['TOP', 'LOW', 'TOP', 'MISSING'] },
    { id: 'pink', name: 'Declining', symbols: ['LOW'] },
  ], quotes, 'today');
  assert.deepEqual(ranking.map(row => [row.id, row.change]), [['blue', .05], ['pink', -.1], ['empty', undefined]]);
  assert.deepEqual(ranking[0].members.map(member => member.symbol), ['TOP', 'LOW', 'MISSING']);
});
