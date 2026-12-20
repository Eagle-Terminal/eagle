import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { PreviewMarket } from '../builder/previewMarket.ts';
import type { LinkData } from '../eagle/connection.ts';
import { resolveUniverse } from '../eagle/universes.ts';
import { APP_CATALOG } from './catalog.ts';
import { DEFAULT_MARKET } from './marketData.ts';
import { PanelConnectionContext, useDashboardConnections, usePanelConnection } from './panelConnections.ts';

afterEach(cleanup);
const choices = ['AAPL', 'BF-B'].map(symbol => ({ symbol, period: 'D' }));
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
    ], new Map(APP_CATALOG.map(app => [app.kind, app])), market.lists, market.companies);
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
