import assert from 'node:assert/strict';
import test from 'node:test';
import { barHasOhlc, miniChartRange } from './miniChart.ts';
import type { PriceBar } from './marketHistory.ts';

const bar = (date: string, close: number): PriceBar => ({ time: Date.parse(date), close });

test('uses the previous session close and keeps overnight prints assigned to the active session', () => {
  const daily = [bar('2026-06-10', 100), bar('2026-06-11', 107)];
  const intraday = [
    bar('2026-06-10T18:00Z', 101), bar('2026-06-11T13:30Z', 103),
    { ...bar('2026-06-12T00:15Z', 108), session: '2026-06-11' },
  ];
  const range = miniChartRange({ daily, intraday }, '1D');
  assert.equal(range.reference, 100);
  assert.equal(range.previousClose, true);
  assert.deepEqual(range.bars.map(item => item.close), [103, 108]);
  assert.deepEqual(miniChartRange({ daily }, '1D').bars, []);
  assert.equal(miniChartRange({ intraday: [intraday[1]] }, '1D').previousClose, false);
});

test('applies trading-session and calendar lookbacks without stretching available history', () => {
  const daily = [
    bar('2025-12-31', 99), bar('2026-01-02', 100), bar('2026-02-27', 101), bar('2026-02-28', 102),
    bar('2026-03-02', 103), bar('2026-03-30', 104), bar('2026-03-31', 105),
  ];
  assert.deepEqual(miniChartRange({ daily }, '5D').bars.map(item => item.close), [101, 102, 103, 104, 105]);
  assert.equal(miniChartRange({ daily }, '1M').reference, 101);
  assert.equal(miniChartRange({ daily }, 'YTD').reference, 99);
  assert.equal(miniChartRange({ daily }, 'MAX').bars.length, daily.length);
  assert.equal(barHasOhlc(daily[0]), false);
});
