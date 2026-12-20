import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_SEARCH } from '../chart/historyUniverse.ts';
import { needsUniverseDirectory, resolveUniverse, type UniverseOptions } from './universes.ts';

test('explicit universes use Eagle symbols, leave inputs untouched and report unknown tickers', () => {
  const values = Object.freeze(['  bf.b ', 'BF-B', 'AAPL', 'BTC/USD', 'BTCUSD', 'NOT_LISTED']);
  const selection = resolveUniverse(values);
  assert.deepEqual(selection.symbols, ['BF-B', 'AAPL', 'BTCUSD']);
  assert.equal(selection.status, 'partial');
  assert.equal(selection.total, 4);
  assert.equal(selection.covered, 3);
  assert.equal(selection.missing, 1);
  assert.equal(resolveUniverse(['UNKNOWN_TICKER']).status, 'unavailable');
  assert.equal(resolveUniverse([]).status, 'complete');
  assert.deepEqual(resolveUniverse('all').symbols, HISTORY_SEARCH.map(item => item.ticker));
  assert.deepEqual(resolveUniverse('watchlist:Todos').symbols, resolveUniverse('all').symbols);
});

test('watchlists use the linked names, distinguish unavailable from empty and respect prior omissions', () => {
  const options = { watchlists: [
    { name: 'Favoritos', symbols: ['AAPL', 'MSFT', 'AAPL'], missing: 1 },
    { name: 'Empty', symbols: [] },
    { name: 'Duplicated', symbols: ['AAPL'] },
    { name: 'Duplicated', symbols: ['MSFT'] },
    { name: 'SP500', symbols: ['SPY'] },
  ] };
  const favorites = resolveUniverse('watchlist: favoritos', options);
  assert.deepEqual(favorites.symbols, ['AAPL', 'MSFT']);
  assert.equal(favorites.missing, 1);
  assert.equal(favorites.status, 'partial');
  assert.equal(resolveUniverse('Empty', options).status, 'complete');
  assert.equal(resolveUniverse('watchlist:Unknown', options).status, 'unavailable');
  assert.equal(resolveUniverse('watchlist:Duplicated', options).status, 'unavailable');
  assert.deepEqual(resolveUniverse('watchlist:SP500', options).symbols, ['SPY']);
  assert.equal(resolveUniverse('SP500', options).status, 'unavailable');
  for (const name of ['watchlist:SP500', 'all', ['SPY'], 'Favoritos', 'QQQ', 'sector:']) {
    assert.equal(needsUniverseDirectory(name), false);
  }
});

test('index filters require explicit membership and include negative evidence in coverage', () => {
  const options: UniverseOptions = {
    catalog: ['AAPL', 'MSFT', 'BF-B', 'SPY', 'QQQ', 'BTCUSD'],
    directory: {
      AAPL: { sp500: 1, nasdaq100: 1, dowJones: 1, russell2000: 0 },
      'BF.B': { sp500: 1, nasdaq100: 0, russell2000: 0 },
      SPY: { sp500: 0 }, BTCUSD: { sp500: 1 }, UNKNOWN: { sp500: 1 },
    },
    snapshots: {
      AAPL: { asOf: '2026-02-02', values: { sp500: 0 } },
      MSFT: { asOf: '2026-02-01', values: { sp500: 1, nasdaq100: 1 } },
    },
    asOf: '2026-02-02',
  };
  for (const name of ['SP500', 'S&P 500', 'index:SPX', 'LAB-10009']) {
    assert.ok(needsUniverseDirectory(name));
    const result = resolveUniverse(name, options);
    assert.deepEqual(result.symbols, ['BF-B']);
    assert.equal(result.covered, 3);
    assert.equal(result.total, 5);
    assert.equal(result.status, 'partial');
  }
  for (const name of ['nasdaq-100', 'NDX', 'LAB-10010', 'Dow Jones', 'DJIA']) {
    assert.deepEqual(resolveUniverse(name, options).symbols, ['AAPL']);
  }
  assert.equal(resolveUniverse('Russell 2000', options).covered, 2);
  assert.deepEqual(resolveUniverse('Russell 2000', options).symbols, []);
  assert.equal(resolveUniverse('NASDAQ100', { catalog: ['QQQ'] }).status, 'unavailable');
  assert.equal(resolveUniverse('SP500', { catalog: ['SPY'] }).status, 'unavailable');
});

test('sector and industry use exact labels and merge classifications field by field', () => {
  const options = {
    catalog: ['AAPL', 'MSFT', 'BF-B', 'BTCUSD'],
    members: [{ symbol: 'AAPL', sector: 'Technology' }, { symbol: 'BF.B', sector: null }],
    companies: { MSFT: { sector: ' Technology  ' } },
    directory: { 'BF.B': { sector: 'Healthcare' }, MSFT: { sector: 'Other', industry: 'Software' } },
  };
  assert.ok(needsUniverseDirectory('sector:technology'));
  assert.deepEqual(resolveUniverse('sector: technology', options), {
    symbols: ['AAPL', 'MSFT'], total: 3, covered: 3, missing: 0, status: 'complete',
  });
  assert.deepEqual(resolveUniverse('sector:Tech', options).symbols, []);
  assert.deepEqual(resolveUniverse('industry:Software', options).symbols, ['MSFT']);
  assert.equal(resolveUniverse('industry:Software', options).status, 'partial');
  assert.equal(resolveUniverse('sector:Tech').status, 'unavailable');
});

test('an injected catalog can select 5,000 symbols without changing the app catalog', () => {
  const catalog = Array.from({ length: 5_000 }, (_, i) => 'LOCAL-' + i);
  assert.deepEqual(resolveUniverse('all', { catalog }).symbols, catalog);
  assert.equal(resolveUniverse([catalog[0]]).status, 'unavailable');
});
