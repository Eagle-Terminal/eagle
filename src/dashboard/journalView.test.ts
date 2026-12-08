import test from 'node:test';
import assert from 'node:assert/strict';
import { journalCalendar, journalDaysHeld, journalTradesInRange } from './journalView.ts';
import { buildJournalDemo, journalDemoTrades } from './journalDemo.ts';
import { modelBookPresets, modelPresetMarks } from './journalPresets.ts';
import { journalPrices, validJournalSnapshot, validJournalNotebook, validModelBooks } from './journalLibrary.ts';
import { validJournalTrades } from './journalTrades.ts';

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

test('applies date limits to the close date for closed trades and the entry for open trades', () => {
  const demo = journalDemoTrades('2026-03-31');
  assert.equal(demo.length, 26);
  assert.ok(validJournalTrades(demo));
  const subset = journalTradesInRange(demo, { from: '2026-03-01', to: '2026-03-07' });
  assert.ok(subset.length > 0 && subset.length < demo.length);
  assert.ok(subset.every(trade => (trade.exit?.date ?? trade.entryDate).startsWith('2026-03-0')));
  assert.ok(demo.every(trade => journalDaysHeld(trade, '2026-03-31') >= 0));
  const recent = journalDemoTrades('2026-12-08');
  assert.ok(journalTradesInRange(recent, { from: '2026-12-01', to: '2026-12-08' }).some(trade => trade.exit));
  assert.ok(recent.every(trade => !trade.exit || trade.exit.date <= '2026-12-08'));
});

test('preserves actual OHLC and keeps demo annotations paired with their saved bars', () => {
  const price = journalPrices({ priceHistory: { DEMO: { '2026-03-04': 20 } }, priceBars: { DEMO: { daily: [
    { time: Date.parse('2026-03-04'), open: 19, high: 22, low: 18, close: 21 },
    { time: Date.parse('2026-03-05'), close: 18 },
  ] } } }, 'DEMO');
  assert.deepEqual(price, [{ date: '2026-03-04', value: 21, candle: { open: 19, high: 22, low: 18 } },
    { date: '2026-03-05', value: 18 }]);
  assert.ok(modelBookPresets.every(book => book.examples.every(example => validJournalSnapshot(example.snapshot) &&
    modelPresetMarks(example.snapshot).length > 0)));
});

test('demo chart bars, notebook snapshots and model examples match the simulated journal', () => {
  const { history, trades, notebook, books } = buildJournalDemo('2026-12-08');
  assert.ok(validJournalTrades(trades));
  assert.equal(trades.filter(trade => !trade.exit).length, 4);
  assert.ok(validJournalNotebook(notebook));
  assert.ok(validModelBooks(books));
  assert.equal(Object.keys(notebook.entries).length, 5);
  assert.equal(books.flatMap(book => book.examples).length, 6);
  for (const trade of trades) {
    const bars = journalPrices(history, trade.ticker);
    assert.equal(bars.find(bar => bar.date === trade.entryDate)?.candle?.open, trade.entryPrice);
    if (trade.exit) assert.equal(bars.find(bar => bar.date === trade.exit?.date)?.value, trade.exit.price);
  }
  assert.ok(books.every(book => book.examples.every(example => example.snapshot.demo &&
    example.snapshot.prices.length && example.snapshot.prices.every(point => point.date <= example.snapshot.capturedOn))));
});
