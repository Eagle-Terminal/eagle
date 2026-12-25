import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/historyPilotEnv.mjs';
import { byLabel, render } from '../../test/render.mjs';
import { App } from '../App.tsx';
import { configureHistoryCache } from '../chart/historyPilot.ts';
import { HISTORY_PILOT_SYMBOLS } from '../chart/historyUniverse.ts';
import { initialWorkspace } from '../workspace.ts';
import type { DashboardPanel, Workspace } from '../workspace.ts';
import { DEFAULT_MARKET } from './marketData.ts';

test('a saved Heat Map with an empty Universe opens with priced assets from the chart feed', async t => {
  const requested: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input, 'https://eagle.example');
    assert.equal(url.pathname, '/api/chart-history');
    assert.equal(url.searchParams.get('interval'), '1D');
    // This service answers one series at a time: a server without the batch.
    if (url.searchParams.has('heads')) return Response.json({ error: 'Unsupported symbol' }, { status: 400 });
    requested.push(url.searchParams.get('symbol')!);
    return Response.json({ bars: [
      { time: 1796947200, open: 100, close: 100, low: 99, high: 101, volume: 150_000 },
      { time: 1797033600, open: 100, close: 102, low: 99, high: 103, volume: 170_000 },
    ] }, { headers: { 'X-Eagle-History-TTL': '60000' } });
  });
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    value: class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() {
        this.callback([{ contentRect: { width: 900, height: 440 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      disconnect() {}
    },
  });
  t.after(() => {
    Reflect.deleteProperty(window, 'ResizeObserver');
    configureHistoryCache({ reset: true });
    localStorage.clear();
  });
  const panel: DashboardPanel = { id: 'heat-map', kind: 'heat-map', x: 0, y: 0, w: 22, h: 17,
    heatMap: { view: { source: 'list:favorites', color: 'PCT_D', size: 'MARKET_CAP' } } };
  const workspace = initialWorkspace();
  const dashboard = { id: 'heat-map-check', name: 'Heat Map Check', bookmarked: false, marketData: DEFAULT_MARKET, panels: [panel] };
  const key = 'eagle.workspace.v1';
  localStorage.setItem(key, JSON.stringify({
    ...workspace, looseDashboards: [...workspace.looseDashboards, dashboard], activeDashboardId: dashboard.id,
  }));
  const { container, unmount } = await render(<App />);
  try {
    assert.deepEqual([...requested].sort(), [...HISTORY_PILOT_SYMBOLS].sort());
    const map = container.querySelector('section.heat-map')!;
    assert.equal(map.querySelectorAll('.heat-map-tile').length, HISTORY_PILOT_SYMBOLS.length);
    assert.match(map.textContent!, /AAPL\+2%/);
    assert.equal(byLabel('Universe', container).getAttribute('title'), 'US Large Caps & ETFs');
    const saved = (JSON.parse(localStorage.getItem(key)!) as Workspace).looseDashboards.find(item => item.id === dashboard.id)!;
    assert.equal(saved.marketData?.lists[0].symbols.length, 0);
    assert.deepEqual(saved.panels?.[0].heatMap, panel.heatMap);
  } finally {
    await unmount();
  }
});
