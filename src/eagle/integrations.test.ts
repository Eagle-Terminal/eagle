import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyLink } from './connection.ts';
import { createSDKBridge } from './sdk.ts';

test('detail history does not expand the original Screener market and explicit intersections retain caller order', () => {
  const bars = [100, 105].map((close, i) => ({
    date: '2026-12-0' + (i + 3), openTime: Date.UTC(2026, 11, i + 3), closeTime: Date.UTC(2026, 11, i + 3, 21) - 1,
    open: 100, close, high: 106, low: 99, volume: 20,
  }));
  const sdk = createSDKBridge({
    source: 'local', symbol: 'AAPL', period: 'D', bars, originalSymbols: ['AAPL'],
    feeds: [{ symbol: 'MSFT', period: 'D', bars }],
    link: { ...emptyLink(), watchlists: [{ name: 'Desk', symbols: ['MSFT', 'AAPL'] }] },
  }, undefined, () => {}, { request: () => {}, data: { rows: [], directory: { AAPL: { sp500: 1, sector: 'Tech' } } } });
  sdk.reset();
  const call = (...args: unknown[]) => JSON.parse(sdk.request(JSON.stringify(args))).result;
  assert.deepEqual(call('watchlists.get', 'Todos'), ['AAPL']);
  const first = [{ symbol: 'AAPL', price: 105, changePct: 5 }];
  assert.deepEqual(call('screener.run', 'Alta'), first);
  assert.deepEqual(call('screener.run', 'Alta', 'Todos'), first);
  const query = { universe: ['AAPL', 'MSFT'], fields: ['symbol'], limit: 1 };
  assert.deepEqual(call('screener.run', query, 'Desk'), [{ symbol: 'AAPL' }]);
  assert.deepEqual(call('screener.run', { ...query, offset: 1 }, 'Desk'), [{ symbol: 'MSFT' }]);
  assert.deepEqual(call('screener.run', { universe: 'SP500', fields: ['symbol', 'sector'], filters: { sector: 'Tech' } }, 'Desk'),
    [{ symbol: 'AAPL', sector: 'Tech' }]);
});

test('offline named universes keep the source keys of CSV aliases and custom labels', () => {
  const sdk = createSDKBridge({ source: 'csv', symbol: 'BF.B', period: 'D', bars: [],
    feeds: [{ symbol: 'BTC/USD', period: 'D', bars: [] }, { symbol: 'custom', period: 'D', bars: [] }] });
  sdk.reset();
  const call = (...args: unknown[]) => JSON.parse(sdk.request(JSON.stringify(args))).result;
  const expected = ['BF.B', 'BTC/USD', 'custom'];
  assert.deepEqual(call('universe', 'all'), expected);
  assert.deepEqual(call('scan', { universe: 'all', fields: ['symbol'] }).rows, expected.map(symbol => ({ symbol })));
});
