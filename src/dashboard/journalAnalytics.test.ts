import test from 'node:test';
import assert from 'node:assert/strict';
import { journalSummary } from './journalAnalytics.ts';
import { journalPrices, validJournalSnapshot } from './journalLibrary.ts';
import type { JournalTrade } from './journalTrades.ts';

test('summarizes realized outcomes and current open risk from the same ledger', () => {
  const trade: JournalTrade = { id: 'sample', ticker: 'DEMO', side: 'long', entryDate: '2026-03-05', entryPrice: 100, shares: 10, stop: 95, fees: 2 };
  const trades = [
    { ...trade, id: 'a', exit: { date: '2026-03-12', price: 99 } },
    { ...trade, id: 'b', exit: { date: '2026-03-11', price: 110 } },
    { ...trade, id: 'c', exit: { date: '2026-03-12', price: 100.2 } },
    { ...trade, id: 'd' },
    { ...trade, id: 'e', side: 'short' as const, stop: 108 },
    { ...trade, id: 'f', stop: undefined },
  ];
  const stats = journalSummary(trades);
  assert.equal(stats.open.length, 3);
  assert.equal(stats.closed.length, 3);
  assert.ok(Math.abs(stats.total - 86) < .001);
  assert.equal(stats.wins, 1);
  assert.equal(stats.tracked, 2);
  assert.equal(stats.risk, 130);
  assert.equal(stats.curve.length, 2);
  assert.equal(stats.curve[0].value, 98);
  assert.equal(journalSummary([]).winRate, undefined);
});

test('captures chronologically sorted daily closes without guessing missing prices', () => {
  const prices = journalPrices({ priceHistory: { DEMO: { '2026-03-12': 45, '2026-03-10': 42 } } }, 'DEMO');
  assert.deepEqual(prices, [{ date: '2026-03-10', value: 42 }, { date: '2026-03-12', value: 45 }]);
  assert.ok(validJournalSnapshot({ ticker: 'DEMO', capturedOn: '2026-03-12', prices }));
  assert.equal(validJournalSnapshot({ ticker: 'DEMO', capturedOn: '2026-03-12', prices: prices.reverse() }), false);
  assert.deepEqual(journalPrices(undefined, 'DEMO'), []);
});
