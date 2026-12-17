// Offline integration check. Run with node --import ./test/register-tsx.mjs test/phase10.mjs.
import './historyPilotEnv.mjs';
import { render, cleanup, setBox, byLabel } from './render.mjs';
import { chartService, settle } from './chartFlow.mjs';
import { createElement } from 'react';
import assert from 'node:assert/strict';
import { App } from '../src/App.tsx';
import { initialWorkspace, parseWorkspace } from '../src/workspace.ts';
import { APP_CATALOG } from '../src/dashboard/catalog.ts';
import { DEFAULT_MARKET } from '../src/dashboard/marketData.ts';
import { createEagleEngine } from '../server/engine/index.mjs';
import { dailyQueryResponse } from '../server/engine/marketData/dailyQuery.mjs';
import { openHistoryStore } from '../server/historyStore.mjs';
import { dailyBatches } from './dailyBatches.mjs';

const key = 'eagle.workspace.v1';
const initial = initialWorkspace();
const symbols = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'META'];
const dashboard = {
  id: 'phase10', name: 'Audit', bookmarked: false,
  marketData: {
    ...DEFAULT_MARKET, symbol: 'AAPL', listId: 'scan', themeWatchlists: ['favorites'],
    lists: [...DEFAULT_MARKET.lists.map(list => list.id === 'favorites' ? { ...list, symbols } : list),
      { id: 'scan', folderId: null, name: 'Audit scan', symbols, screen: { condition: 'LAB_3 > 11' }, columns: [{ id: 'Ticker' }] }],
  },
  panels: APP_CATALOG.map(({ kind }, i) => ({
    ...(kind === 'reports' ? { reportSources: [{ kind: 'list', id: 'scan' }] } : {}),
    ...(kind === 'cot-positioning' ? { cotMarketId: '088691' } : {}),
    ...(kind === 'seasonality' ? { seasonality: { ticker: 'AAPL', month: 12 } } : {}),
    id: kind, kind, ...(kind === 'separator' ? { overlay: true } : {}), x: (i % 3) * 12, y: Math.floor(i / 3) * 7, w: 12, h: 7,
  })),
};
localStorage.setItem(key, JSON.stringify({ ...initial, activeDashboardId: dashboard.id,
  looseDashboards: [...initial.looseDashboards, dashboard] }));
const expected = APP_CATALOG.map(app => app.kind).sort();
assert.equal(new Set(expected).size, 50);
const time = Date.parse('2026-12-15T02:00:00Z');
const store = openHistoryStore(':memory:');
const provider = dailyBatches({ include(symbol, date, bar) {
  if (symbol === 'AAPL' && date === '2026-12-14') bar.c = 12;
} });
const engine = createEagleEngine({ store, dailySync: true, symbols: [...symbols, 'SPY'],
  headers: {}, fetch: provider.fetch, now: () => time });
const chart = chartService({ at: time, path: ':memory:' });
const calls = new Map();
const originalFetch = globalThis.fetch;
const originalNow = Date.now;
// jsdom does not measure CSS. Give the treemap an area so that we can inspect actual tiles.
window.ResizeObserver = globalThis.ResizeObserver = class {
  constructor(callback) { this.callback = callback; }
  observe(element) {
    if (element.classList.contains('heat-map-plot')) this.callback([{ target: element, contentRect: { width: 800, height: 480 } }]);
  }
  unobserve() {}
  disconnect() {}
};
Date.now = () => time;
globalThis.fetch = async (input, init) => {
  const { pathname, searchParams } = new URL(input, location.href);
  calls.set(pathname, (calls.get(pathname) ?? 0) + 1);
  if (pathname === '/api/market-daily') {
    const { body, status } = await dailyQueryResponse(engine.marketData.query, searchParams);
    return new Response(body, { status });
  }
  if (pathname === '/api/chart-live' || pathname === '/api/chart-history') return chart.fetch(input, init);
  return Response.json({ error: 'Offline' }, { status: 503 });
};

try {
  const result = await engine.marketData.daily.run();
  assert.equal(result.updated, symbols.length + 1);
  const pages = provider.calls.length;
  await Promise.all([import('../src/dashboard/NaaimExposure.tsx'), import('../src/dashboard/WorldMap.tsx')]);
  let batches;
  for (const phase of ['open', 'restore']) {
    const start = performance.now();
    const saved = parseWorkspace(localStorage.getItem(key));
    assert.ok(saved, 'workspace must pass restoration checks');
    assert.deepEqual(saved.looseDashboards.find(d => d.id === dashboard.id).panels.map(p => p.kind).sort(), expected);
    await render(createElement(App));
    const grid = byLabel('Panels for Audit');
    setBox(grid, 1080, 1012);
    await settle(chart, { min: 20 });
    const panels = [...grid.querySelectorAll('article[data-kind]')];
    assert.deepEqual(panels.map(p => p.dataset.kind).sort(), expected);
    const content = kind => panels.find(panel => panel.dataset.kind === kind).textContent;
    for (const panel of panels) {
      const kind = panel.dataset.kind;
      assert.equal(panel.querySelector('.grid-panel-placeholder'), null, kind);
      if (kind === 'chart') assert.ok(byLabel('Interactive chart', panel).querySelector('canvas'));
      else if (kind === 'separator') assert.ok(panel.querySelector('hr'));
      else assert.ok(panel.querySelector('.grid-panel-content')?.childElementCount, kind);
      if (phase === 'open') console.log(kind, 'OK');
    }
    assert.doesNotMatch(grid.textContent, /under construction|Simulated data|Demo data|Demo prices|Preview Demo|\b(?:ORBX|NRTX)\b/i);
    assert.match(content('watchlist'), /Audit scan1.*AAPL/);
    assert.doesNotMatch(content('watchlist'), /MSFT|NVDA|AMZN|META/);
    assert.match(content('reports'), /Audit scan1/);
    assert.match(content('performance-chart'), /5 results/);
    assert.match(content('grotection'), /200 SMA/);
    assert.match(content('seasonality'), /AAPL .* WEEKDAY/);
    assert.match(content('theme-tracker'), /1 results/);
    assert.match(content('world-map'), /quotes unavailable/);
    assert.match(content('aaii-sentiment'), /Retry/);
    assert.match(content('news'), /unavailable/);
    assert.match(content('journal-recent-trades'), /No closed trades/);
    for (const kind of ['market-brief', 'market-breadth', 'new-highs-lows', 'stage-analysis', 'top-movers']) {
      assert.match(content(kind), /6\/\d+Retry prices/, kind);
    }
    const tiles = grid.querySelectorAll('.heat-map-tile');
    assert.equal(tiles.length, symbols.length);
    assert.ok(grid.querySelector('.heat-map-tile[aria-label^="AAPL"][data-tone="up"]'));
    const count = calls.get('/api/market-daily');
    assert.ok(count > 0);
    if (phase === 'open') batches = count;
    else assert.equal(count, batches, 'restoring the dashboard reuses the same daily snapshot');
    assert.ok(chart.requests.length > 0 && chart.requests.length < 20, 'no chart fan-out across the universe');
    assert.equal(provider.calls.length, pages);
    console.log(phase, panels.length, 'entries,', Math.round(performance.now() - start), 'ms including settle');
    await cleanup();
  }
  console.log(Object.fromEntries(calls));
} finally {
  await cleanup();
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
  chart.close();
  await engine.stop();
  store.close();
  window.close();
}
