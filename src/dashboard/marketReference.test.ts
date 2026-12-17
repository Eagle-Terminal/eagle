import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCompanyReference, validCompanyReference } from './companyReference.ts';
import { chartMetrics } from './bubbleChart.ts';
import { countryQuotes, validWorldFeed } from './worldMarkets.ts';
import { DEFAULT_MARKET } from './marketData.ts';
import { applyPanelPrices, panelPriceSymbols } from './panelMarketData.ts';
import { screenRequirements } from './screenRequirements.ts';
import { defaultGrotection } from './grotection.ts';
import type { DashboardPanel } from '../workspace.ts';

test('world map uses the selected horizon and never colors a country from a secondary index', () => {
  const time = 1797431400;
  const feed = { feed: 'world', at: time * 1000, data: {
    SPX: { time, '1D': 0, '1W': 2 }, NDX: { time, '1D': 1, '1M': -1 }, MCX: { time, '1D': 4 },
  } } as const;
  assert.ok(validWorldFeed(feed));
  assert.equal(countryQuotes(feed, '1D').length, 1);
  assert.equal(countryQuotes(feed, '1D')[0].change, 0);
  assert.equal(countryQuotes(feed, '1D')[0].indexes.length, 2);
  assert.equal(countryQuotes(feed, '1W')[0].change, 2);
  assert.equal(countryQuotes(feed, '1M').length, 0);
});

test('sector and cap projection fills gaps without overwriting user information', () => {
  const feed = { feed: 'companies', at: 2, data: {
    AAPL: { sector: 'Technology', industry: 'Hardware', metrics: { EPS: -1, MARKET_CAP: 500 } },
  } } as const;
  assert.ok(validCompanyReference(feed));
  const saved = { ...DEFAULT_MARKET, companies: { AAPL: { sector: 'Mine' } }, watchMetrics: { AAPL: { EPS: 1 } } };
  const market = applyCompanyReference(saved, feed);
  assert.deepEqual(market.companies?.AAPL, { sector: 'Mine', industry: 'Hardware' });
  assert.deepEqual(market.watchMetrics?.AAPL, { EPS: 1, MARKET_CAP: 500 });
  assert.deepEqual(saved.watchMetrics.AAPL, { EPS: 1 });
  assert.deepEqual(saved.companies.AAPL, { sector: 'Mine' });
});

test('EOD volume run rate excludes the active day, RS compares only eligible members in the selected list', () => {
  const bars = (slope: number) => Array.from({ length: 253 }, (_, i) => {
    const close = 300 + slope * i;
    return { time: 1600000000 + i * 86400, open: close, close, high: close, low: close, volume: i === 252 ? 200 : 100 };
  });
  const history = { AAPL: bars(1), MSFT: bars(1), SPY: bars(-1), NVDA: bars(2), META: bars(3).slice(-50) };
  const data = applyPanelPrices(DEFAULT_MARKET, Object.keys(history), history);
  const metrics = chartMetrics(data, ['AAPL', 'MSFT', 'SPY', 'META']);
  assert.equal(metrics?.AAPL.RUN_RATE_50D, 200);
  assert.equal(metrics?.META.RUN_RATE_50D, undefined);
  assert.equal(metrics?.SPY.RS_12M, 1);
  assert.equal(metrics?.AAPL.RS_12M, 75);
  assert.equal(metrics?.MSFT.RS_12M, metrics?.AAPL.RS_12M);
  assert.equal(metrics?.NVDA.RS_12M, undefined);
  assert.equal(metrics?.META.RS_12M, undefined);
});

test('filtered watchlists resolve screen dependencies without an open Watchlist panel', () => {
  const symbols = ['AAPL', 'MSFT'];
  const market = { ...DEFAULT_MARKET, lists: [{ id: 'scan', name: 'Scan', symbols, folderId: null,
    screen: { condition: 'LAB_3 > 100' } }], themeWatchlists: ['scan'] };
  for (const kind of ['heat-map', 'bubble-chart', 'performance-chart', 'theme-tracker', 'grotection']) {
    const panel = { kind, id: kind, grotection: { ...defaultGrotection, source: { kind: 'list', id: 'scan' } } } as DashboardPanel;
    assert.deepEqual(screenRequirements(market, [panel], '2026-12-16'), { metricIds: ['LAB-3'], metricSymbols: symbols });
    assert.deepEqual(panelPriceSymbols(market, [panel], '2026-12-16').get(kind), symbols);
  }
});
test('index sources request only actual constituents and Dow leaders require full coverage', async () => {
  const { grotectionUniverse } = await import('./Grotection.tsx');
  const symbols = Array.from({ length: 30 }, (_, i) => 'SYM' + i);
  const indices = { DIA: { symbols, total: symbols.length } };
  const settings = { ...defaultGrotection, source: { id: 'DIA', kind: 'index' as const } };
  const panel = { kind: 'grotection', id: 'index', grotection: settings } as DashboardPanel;
  assert.deepEqual(panelPriceSymbols(DEFAULT_MARKET, [panel], '2026-12-16', indices).get('index'), symbols);
  const prices = Object.fromEntries(symbols.map((symbol, i) => [symbol, { '2026-12-16': i + 1 }]));
  assert.deepEqual(grotectionUniverse(settings, [], prices, indices)?.leaders, symbols.slice(-10).reverse());
  delete prices.SYM1;
  assert.equal(grotectionUniverse(settings, [], prices, indices)?.leaders, undefined);
});

test('long indicators use targeted 420-bar batches below the daily response limit', async () => {
  const { fetchDailySnapshot } = await import('./useMarketSnapshot.ts');
  const extended = Array.from({ length: 100 }, (_, i) => 'SYM' + i);
  let longBatches = 0;
  let normalBatches = 0;
  const at = Date.parse('2026-12-16T02:00:00Z');
  const snapshot = await fetchDailySnapshot([...extended, 'AAPL'], [], at, async input => {
    const params = new URL(String(input), 'http://localhost').searchParams;
    const batch = params.get('symbols')!.split(',');
    const depth = Number(params.get('bars'));
    assert.ok(batch.length * depth <= 20000);
    if (batch.includes('AAPL')) {
      assert.equal(depth, 260); assert.deepEqual(batch, ['AAPL']); normalBatches++;
    } else {
      assert.equal(depth, 420); longBatches++;
    }
    const us = '2026-12-15';
    return Response.json({ schema: 1, at, cutoff: { us, crypto: us },
      rows: batch.map(symbol => ({ symbol, market: 'us', asOf: us, state: 'missing', bars: [] })) });
  }, [], undefined, extended);
  assert.equal(snapshot.error, false);
  assert.equal(longBatches, 3);
  assert.equal(normalBatches, 1);
});
