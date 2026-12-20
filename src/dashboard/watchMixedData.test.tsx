import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act } from 'react';
import { configureHistoryCache } from '../chart/historyPilot.ts';
import { HISTORY_SEARCH, HISTORY_INITIAL_BARS } from '../chart/historyUniverse.ts';
import { planBatchMetrics, projectBatchMetrics } from '../eagle/batchMetrics.ts';
import { createMetricEvaluator } from '../metrics/evaluate.ts';
import { useMetricSnapshots } from '../metrics/useMetrics.ts';
import { DEFAULT_MARKET, watchColumnValue, watchFormulaValue, watchSelection, type MarketData } from './marketData.ts';
import { usePanelMarketData } from './usePanelMarketData.ts';
import { useWatchlistMarket } from './useWatchlistMarket.ts';
import { applyWatchQuotes, pricePlan } from './watchPricePlan.ts';
import { watchPriceField } from './watchPriceFields.ts';

afterEach(async () => { await cleanup(); configureHistoryCache({ reset: true }); });
const symbols = HISTORY_SEARCH.map(entry => entry.ticker);
const today = '2026-12-18';
const bars = Array.from({ length: 60 }, (_, i) => ({
  time: Date.UTC(2026, 11, 18 - 59 + i) / 1000, close: 60 + i, open: 60, low: 60, high: 119, volume: 1000,
}));

test('profile columns and daily formulas share projections across the full universe', () => {
  for (const column of ['MARKET_CAP', 'EPS', 'SMA9', 'LAB_10103', 'RS', 'DIVIDEND_YIELD']) {
    const plan = pricePlan(DEFAULT_MARKET, symbols, [], ['PRICE', 'MA50', column]);
    assert.deepEqual(plan.canonical, [], column);
    assert.equal(plan.demand?.symbols.length, symbols.length);
    assert.ok(plan.demand?.fields.includes('price'));
    assert.ok(plan.demand?.fields.includes('sma50'));
  }
  const plan = pricePlan(DEFAULT_MARKET, symbols, [], ['PRICE', 'MA50', 'SMA9', 'MA9', 'EPS', 'MARKET_CAP', 'LAB_10103']);
  assert.deepEqual(plan.demand?.fields.sort(), ['changePctWtd', 'price', 'sma50', 'sma9']);
  const custom = { ...DEFAULT_MARKET, customWatchMetrics: { MARKET_CAP: 'EMA99' } };
  assert.deepEqual(pricePlan(custom, ['MSFT'], [], ['PRICE', 'MARKET_CAP']).canonical, ['MSFT']);
  const tooMany = Array.from({ length: 33 }, (_, i) => 'SMA' + (i + 1));
  assert.deepEqual(pricePlan(DEFAULT_MARKET, ['MSFT'], [], tooMany).canonical, ['MSFT']);
});

test('simple averages use only their declared window and agree with native history', () => {
  const max = HISTORY_INITIAL_BARS['1D'];
  const plan = pricePlan(DEFAULT_MARKET, ['AAPL'], [], ['SMA9', 'MA9', 'SMA60', 'SMA61']);
  const columns = plan.demand!.fields;
  assert.equal(planBatchMetrics(columns).bars, 61);
  const input = { symbol: 'AAPL', bars };
  const values = projectBatchMetrics(input, columns);
  const market = applyWatchQuotes(DEFAULT_MARKET, plan.fields, { rows: [{ symbol: 'AAPL', asOf: today, values }] });
  for (const field of ['SMA9', 'MA9', 'SMA60', 'SMA61']) {
    const expected = watchPriceField({ ...DEFAULT_MARKET, priceBars: { AAPL: { daily: bars } } }, 'AAPL', field);
    assert.equal(watchPriceField(market, 'AAPL', field), expected);
  }
  assert.equal(planBatchMetrics(['sma' + max]).bars, max);
  for (const invalid of ['sma0', 'sma09', 'sma' + (max + 1), 'sma1.5']) {
    assert.deepEqual(planBatchMetrics([invalid]).unsupported, [invalid]);
  }
});

test('mixed screen uses current projections for market cap and WTD, preserves supplied data and excludes missing prices', async t => {
  const daily: URLSearchParams[] = [];
  let profiles = 0;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const url = new URL(path, 'https://local.test');
    const q = url.searchParams;
    if (url.pathname === '/api/metric-inputs') {
      profiles++;
      const supplied = q.get('symbol') === 'MSFT' ? { 'LAB-10003': 3000, 'LAB-10103': 5, 'MS-037': 2 } : { 'MS-037': 3 };
      return Response.json({ profile: { sharesOutstanding: 100, price: 250 }, supplied });
    }
    daily.push(q);
    const rows = ['AAPL', 'MSFT'].map(symbol => ({
      symbol, asOf: today, values: projectBatchMetrics({ bars, symbol }, q.get('fields')!.split(',')),
    }));
    return Response.json({ rows }, { headers: { 'X-Eagle-History-TTL': '60000', 'X-Eagle-History-Retry': '60000' } });
  });
  const saved: MarketData = { ...DEFAULT_MARKET, listId: 'mixed', lists: [{
    id: 'mixed', name: 'Mixed', folderId: null, symbols: ['AAPL', 'MSFT', 'IRDM'],
    columns: [{ id: 'Ticker' }, { id: 'custom:Formula:one', metricKey: 'LAB_10103' }],
    screen: { condition: 'PRICE > SMA9 && MARKET_CAP > 5000 && EPS > 1' },
  }] };
  let market!: MarketData;
  function Probe() {
    const result = usePanelMarketData(saved, [{ id: 'table', kind: 'watchlist', x: 0, y: 0, w: 6, h: 8 }], today);
    market = useWatchlistMarket(result.watchMarket, 'dashboard');
    return null;
  }
  await render(<Probe/>);
  for (let i = 0; i < 80 && !market.resolvedMetrics?.IRDM; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  }
  assert.equal(profiles, 3);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].get('symbols'), 'AAPL,IRDM,MSFT');
  assert.equal(watchFormulaValue(market, 'AAPL', 'MARKET_CAP'), 11900);
  assert.equal(watchFormulaValue(market, 'MSFT', 'MARKET_CAP'), 3000);
  assert.equal(watchFormulaValue(market, 'IRDM', 'MARKET_CAP'), undefined);
  assert.equal(watchFormulaValue(market, 'IRDM', 'EPS'), 3);
  const wtd = saved.lists[0].columns![1];
  assert.equal(watchColumnValue(market, wtd, 'MSFT'), 5);
  const expected = createMetricEvaluator({ symbol: 'AAPL', bars, asOf: today })('LAB-10103');
  assert.ok(Math.abs(Number(watchColumnValue(market, wtd, 'AAPL')) - Number(expected)) < 1e-10);
  assert.deepEqual(watchSelection(market, { kind: 'list', id: 'mixed' }).symbols, ['AAPL']);
});

test('a range missing the expected close cannot price a profile from an older session', async t => {
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (path.includes('metric-inputs')) return Response.json({ profile: { sharesOutstanding: 100, price: 250 } });
    return Response.json({ session: today, bars: bars.slice(-2, -1) });
  });
  let latest!: ReturnType<typeof useMetricSnapshots>;
  function Probe() { latest = useMetricSnapshots(['TSLA'], 'capitalization'); return null; }
  await render(<Probe/>);
  for (let i = 0; i < 80 && !latest.TSLA; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  }
  assert.ok(latest.TSLA);
  assert.equal(latest.TSLA.values['LAB-10003'], undefined);
});
