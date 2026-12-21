import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act } from 'react';
import { PreviewMarket } from '../builder/previewMarket.ts';
import type { LinkData } from '../eagle/connection.ts';
import { resolveUniverse } from '../eagle/universes.ts';
import { createSDKBridge } from '../eagle/sdk.ts';
import { APP_CATALOG } from './catalog.ts';
import { DEFAULT_MARKET, watchSymbolsFor, type MarketData } from './marketData.ts';
import { PanelConnectionContext, useDashboardConnections, usePanelConnection } from './panelConnections.ts';

afterEach(cleanup);
const choices = ['AAPL', 'BF-B', 'MSFT', 'NVDA'].map(symbol => ({ symbol, period: 'D' }));
const market = {
  ...DEFAULT_MARKET,
  lists: [
    { id: 'my', name: 'Research', folderId: null, symbols: ['AAPL', 'BF.B', 'BF-B', 'OUTSIDE'] },
    { id: 'all', name: 'Todos', folderId: null, symbols: [] },
  ],
  companies: {
    AAPL: { sector: 'Technology', industry: 'Hardware', history: 'Private notes', ceo: 'Private' },
    'BF.B': { sector: 'Consumer', industry: 'Beverages' },
    OUTSIDE: { sector: 'Other' },
  },
};

function Probe({ inspect }: { inspect: (data: LinkData) => void }) {
  inspect(usePanelConnection(choices).data);
  return null;
}

test('Builder previews see active watchlists and only the eligible company classifications', async () => {
  let link!: LinkData;
  await render(<PreviewMarket.Provider value={market}>
    <Probe inspect={data => { link = data; }} />
  </PreviewMarket.Provider>);
  assert.equal(link.linked, false);
  assert.deepEqual(link.watchlists, [{ name: 'Research', symbols: ['AAPL', 'BF-B'], missing: 1 }]);
  assert.deepEqual(link.companies, {
    AAPL: { sector: 'Technology', industry: 'Hardware' },
    'BF-B': { sector: 'Consumer', industry: 'Beverages' },
  });
  assert.equal(resolveUniverse('watchlist:Research', link).status, 'partial');
  assert.deepEqual(resolveUniverse('sector:Consumer', link).symbols, ['BF-B']);
});

test('dashboard watchlists stay scoped to the matching panel color, even inside a preview context', async () => {
  const links: LinkData[] = [];
  function Dashboard() {
    const groups = useDashboardConnections('local', [
      { id: 'watch', kind: 'watchlist', color: 'red', x: 0, y: 0, w: 1, h: 1 },
    ], new Map(APP_CATALOG.map(app => [app.kind, app])), market);
    return <>{(['red', 'blue'] as const).map((color, i) =>
      <PanelConnectionContext.Provider key={color} value={groups.connect(color, color, null, () => {})}>
        <Probe inspect={data => { links[i] = data; }} />
      </PanelConnectionContext.Provider>)}</>;
  }
  await render(<PreviewMarket.Provider value={market}><Dashboard /></PreviewMarket.Provider>);
  assert.equal(links[0].linked, true);
  assert.deepEqual(links[0].watchlists[0].symbols, ['AAPL', 'BF-B']);
  assert.deepEqual(links[1].watchlists, []);
  assert.deepEqual(links[0].companies, links[1].companies);
});

test('dashboard and preview link resolved screens and derived sources, excluding missing inputs from the ranking', async () => {
  const data: MarketData = {
    ...DEFAULT_MARKET, listId: 'filtered',
    lists: [
      { id: 'desk', name: 'Desk', folderId: null, symbols: ['MSFT', 'AAPL', 'NVDA'], screen: { condition: 'PRIVATE_FILTER' } },
      { id: 'filtered', name: 'Filtered', folderId: null, symbols: [], screen: {
        source: { kind: 'list', id: 'desk' }, rules: [{ field: 'metric:VOLUME', operator: '>', mode: 'value', value: '10' }],
      } },
      { id: 'other', name: 'No inputs', folderId: null, symbols: ['NVDA'],
        screen: { rules: [{ field: 'indicator:rsi', operator: '>=', mode: 'value', value: '50' }] } },
      { id: 'empty', name: 'No matches', folderId: null, symbols: ['MSFT'], screen: { condition: 'PRIVATE_FILTER' } },
    ],
    watchMetrics: { AAPL: { PRICE: 101, VOLUME: 20 }, MSFT: { PRICE: 99, VOLUME: 30 } },
    customWatchMetrics: { PRIVATE_FILTER: 'PRICE > 100' },
  };
  let link!: LinkData;
  const preview = await render(<PreviewMarket.Provider value={data}>
    <Probe inspect={value => { link = value; }} />
  </PreviewMarket.Provider>);
  const initial = link.watchlists;
  await preview.unmount();
  function Dashboard() {
    const groups = useDashboardConnections('local', [
      { id: 'watch', kind: 'watchlist', color: 'red', x: 0, y: 0, w: 1, h: 1 },
    ], new Map(APP_CATALOG.map(app => [app.kind, app])), data);
    return <PanelConnectionContext.Provider value={groups.connect('panel', 'red', null, () => {})}>
      <Probe inspect={value => { link = value; }} />
    </PanelConnectionContext.Provider>;
  }
  await render(<Dashboard/>);
  assert.deepEqual(link.watchlists, initial);
  assert.doesNotMatch(JSON.stringify(link), /PRIVATE_FILTER|PRICE > 100/);
  const sdk = createSDKBridge({ symbol: '', period: 'D', bars: [], link, source: 'local' }, undefined, () => {}, {
    request: () => {}, data: { rows: ['AAPL', 'MSFT'].map(symbol =>
      ({ symbol, asOf: '2026-12-04', values: { price: data.watchMetrics![symbol].PRICE } })) },
  });
  sdk.reset();
  const call = (...args: unknown[]) => JSON.parse(sdk.request(JSON.stringify(args))).result;
  for (const list of data.lists.slice(0, 2)) {
    const native = watchSymbolsFor(data, { kind: 'list', id: list.id });
    assert.deepEqual(native, ['AAPL']);
    assert.deepEqual(call('watchlists.get', list.name), native);
    const selection = 'watchlist:' + list.name;
    const info = call('universeInfo', selection);
    assert.deepEqual([info.status, info.total, info.covered, info.missing], ['partial', 3, 2, 1]);
    const page = call('quotes', selection, { fields: ['symbol', 'price'] });
    assert.deepEqual(page.rows, [{ symbol: 'AAPL', price: 101 }]);
    assert.equal(page.coverage.status, 'partial');
  }
  assert.equal(call('universeInfo', 'watchlist:No inputs').status, 'unavailable');
  assert.equal(call('universeInfo', 'watchlist:No matches').status, 'complete');
});

test('active catalog filters publish new coverage when snapshots arrive without requesting inactive lists', async t => {
  const data: MarketData = {
    ...DEFAULT_MARKET, listId: 'desk',
    lists: [
      { id: 'desk', name: 'Desk', folderId: null, symbols: ['AAPL'], screen: { condition: 'LAB_3 > 100' } },
      { id: 'other', name: 'Other', folderId: null, symbols: ['NVDA'], screen: { condition: 'LAB_3 > 100' } },
    ],
  };
  const calls: string[] = [];
  const pending = Promise.withResolvers<void>();
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    calls.push(input);
    await pending.promise;
    return Response.json(input.startsWith('/api/metric-inputs') ? { supplied: { 'LAB-3': 101 } } : {});
  });
  let link!: LinkData;
  await render(<PreviewMarket.Provider value={data}>
    <Probe inspect={value => { link = value; }}/>
  </PreviewMarket.Provider>);
  assert.equal(resolveUniverse('watchlist:Desk', link).status, 'unavailable');
  await act(async () => {
    pending.resolve();
    await import('../metrics/evaluate.ts');
    await new Promise(resolve => setImmediate(resolve));
  });
  assert.deepEqual(resolveUniverse('watchlist:Desk', link).symbols, ['AAPL']);
  assert.equal(resolveUniverse('watchlist:Other', link).status, 'unavailable');
  assert.ok(calls.some(url => url.includes('AAPL')));
  assert.ok(calls.every(url => !url.includes('NVDA')));
});

test('active direction distinguishes negative returns from unavailable prices', async () => {
  const data: MarketData = {
    ...DEFAULT_MARKET, listId: 'desk', screener: { kind: 'list', id: 'desk', direction: 'up' },
    lists: [{ id: 'desk', name: 'Desk', folderId: null, symbols: ['AAPL', 'MSFT', 'NVDA'] }],
    watchMetrics: { AAPL: { PCT_D: 1 }, MSFT: { PCT_D: -1 } },
  };
  let link!: LinkData;
  await render(<PreviewMarket.Provider value={data}>
    <Probe inspect={value => { link = value; }}/>
  </PreviewMarket.Provider>);
  const info = resolveUniverse('watchlist:Desk', link);
  assert.deepEqual(info.symbols, ['AAPL']);
  assert.deepEqual(watchSymbolsFor(data, data.screener!), info.symbols);
  assert.deepEqual([info.status, info.covered, info.missing], ['partial', 2, 1]);
});
