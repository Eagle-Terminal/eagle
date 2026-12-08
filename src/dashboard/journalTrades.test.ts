import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeResult, validJournalTrade, validJournalTrades } from './journalTrades.ts';
import type { JournalTrade } from './journalTrades.ts';

const sample: JournalTrade = {
  id: 'trade-1', ticker: 'EXAMPLE', side: 'long', entryDate: '2026-03-04', entryPrice: 100, shares: 10, stop: 95, fees: 2,
};

test('reports net long and short results including fees and initial risk', () => {
  const long = { ...sample, exit: { date: '2026-03-06', price: 110 } };
  const short = { ...long, side: 'short' as const, stop: 105, exit: { ...long.exit, price: 90 } };
  assert.deepEqual(tradeResult(long), { pnl: 98, percent: 9.8, multiple: 1.96 });
  assert.deepEqual(tradeResult(short), tradeResult(long));
  assert.equal(tradeResult({ ...long, exit: { ...long.exit, price: 95 } })?.pnl, -52);
  assert.equal(tradeResult(sample), undefined);
  assert.equal(tradeResult({ ...long, stop: 105 })?.multiple, undefined);
});

test('accepts same-day exits and rejects invalid entry, exit, fees and duplicate IDs', () => {
  assert.ok(validJournalTrade(sample));
  assert.ok(validJournalTrade({ ...sample, exit: { date: sample.entryDate, price: 99 } }));
  assert.equal(validJournalTrade({ ...sample, exit: { date: '2026-03-03', price: 99 } }), false);
  assert.equal(validJournalTrade({ ...sample, entryDate: '2026-02-29' }), false);
  assert.equal(validJournalTrade({ ...sample, fees: -1 }), false);
  assert.equal(validJournalTrade({ ...sample, shares: 0 }), false);
  assert.equal(validJournalTrade({ ...sample, exit: { date: sample.entryDate, price: Infinity } }), false);
  assert.equal(validJournalTrades([sample, sample]), false);
});
