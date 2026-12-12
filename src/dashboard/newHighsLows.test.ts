import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MARKET_EXTREME_SESSIONS, marketExtremes, rankExtremes } from './newHighsLows.ts';
import type { DailyMarketBar } from './newHighsLows.ts';

function history(latest: Partial<DailyMarketBar>) {
  return Array.from({ length: MARKET_EXTREME_SESSIONS + 1 }, (_, index) => {
    const date = new Date(Date.UTC(2025, 0, index + 1)).toISOString().slice(0, 10);
    const bar = { date, high: 110, low: 90, close: 100, volume: 1_000_000 };
    return index === MARKET_EXTREME_SESSIONS ? { ...bar, ...latest } : bar;
  });
}

it('counts fresh daily extremes and ignores ties, stale symbols and short histories', () => {
  const highs = history({ high: 111 });
  const lows = history({ low: 89 });
  const both = history({ high: 120, low: 80 });
  const result = marketExtremes({
    HIGH: highs, LOW: lows, WIDE: both, TIE: history({}),
    IPO: highs.slice(-5), STALE: [{ ...highs[0], date: '2024-12-31' }, ...highs.slice(0, -1)],
  });
  assert.deepEqual(result.highs.map(item => item.symbol), ['HIGH', 'WIDE']);
  assert.deepEqual(result.lows.map(item => item.symbol), ['LOW', 'WIDE']);
  assert.equal(marketExtremes({ IPO: highs.slice(-5) }).hasHistory, false);
});

it('uses 20-session averages in millions and calculates group shares after filtering', () => {
  const data = {
    LIQUID: history({ close: 110, high: 111, volume: 3_000_000 }),
    LIGHT: history({ high: 111 }),
  };
  const all = marketExtremes(data);
  assert.equal(all.highs[0].volume, 1.1);
  assert.equal(all.highs[0].dollarVolume, 111.5);
  const filtered = marketExtremes(data, { volume: [1.05, null], dollarVolume: [110, 115], price: [null, 110] });
  assert.deepEqual(filtered.highs.map(item => item.symbol), ['LIQUID']);
  const companies = { LIQUID: { sector: 'Energy' }, LIGHT: { sector: 'Industrials' } };
  assert.equal(rankExtremes(all.highs, companies, 'sector')[0].share, 50);
  assert.deepEqual(rankExtremes(filtered.highs, companies, 'sector'), [{ name: 'Energy', symbols: ['LIQUID'], share: 100 }]);
});
