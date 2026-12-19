import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_MARKET, watchSymbolsFor } from './marketData.ts';
import type { MarketData, WatchScreen } from './marketData.ts';

test('screens a linked watchlist against SMA 200 using daily closes and skips assets with insufficient history', () => {
  const closeHistory = (last: number, days = 200) => Object.fromEntries(
    Array.from({ length: days }, (_, i) => [new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10), i === days - 1 ? last : 100]),
  );
  const target = { kind: 'list', id: 'scan' } as const;
  const source = { kind: 'list', id: 'ftmo' } as const;
  const data: MarketData = {
    ...DEFAULT_MARKET,
    lists: [...DEFAULT_MARKET.lists, { id: source.id, name: 'FTMO', symbols: ['AAPL', 'MSFT', 'NVDA', 'TSLA'], folderId: null }],
    priceHistory: { AAPL: closeHistory(105), MSFT: closeHistory(95), NVDA: closeHistory(100), TSLA: closeHistory(120, 199) },
  };
  const screens: WatchScreen[] = [
    { source, rules: [{ field: 'metric:PRICE', operator: '>', mode: 'metric', value: 'metric:MA200' }] },
    { source, rules: [{ mode: 'code', value: 'return PRICE > MA200;' }] },
    { source, condition: 'PRICE > MA200' },
  ];
  for (const screen of screens) {
    const list = { id: target.id, name: 'Above SMA 200', symbols: [], folderId: null, screen };
    assert.deepEqual(watchSymbolsFor({ ...data, lists: [...data.lists, list] }, target), ['AAPL']);
  }
});
