import test from 'node:test';
import assert from 'node:assert/strict';
import { journalPrices } from './journalLibrary.ts';
import { journalCalendar } from './journalView.ts';

test('groups calendar trades by day and week, including weekend trades and zero P/L', () => {
  const dates = journalCalendar('2026-03-12', [
    { date: '2026-02-28', pnl: 100 }, { date: '2026-03-02', pnl: 15 },
    { date: '2026-03-02', pnl: -15 }, { date: '2026-03-07', pnl: 12 },
  ]);
  assert.equal(dates.includeWeekend, true);
  assert.deepEqual(dates.weeks[1].cells[0], { date: '2026-03-02', inMonth: true, pnl: 0, count: 2 });
  assert.equal(dates.weeks[1].count, 3);
  assert.equal(dates.weeks[1].pnl, 12);
  assert.equal(journalCalendar('2026-03-01', []).weeks[0].week, '2026-03-02');
});


test('uses real daily OHLC for snapshots and accepts both stored timestamp units', () => {
  const prices = journalPrices({ priceBars: { TEST: { daily: [
    { time: Date.parse('2026-03-04'), open: 19, high: 22, low: 18, close: 21 },
    { time: Date.parse('2026-03-05') / 1000, close: 18 },
  ] } } }, 'TEST');
  assert.deepEqual(prices, [{ date: '2026-03-04', value: 21, candle: { open: 19, high: 22, low: 18 } },
    { date: '2026-03-05', value: 18 }]);
});
