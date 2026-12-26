import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import type { Bar } from './barAggregation.ts';
import ChartPanel from './ChartPanel.tsx';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, newBuilderIndicator, newIndicator } from './chartSettings.ts';
import type { ChartSettings } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import type { ChartViews } from './chartView.ts';
import { configureHistoryCache, preloadHistory } from './historyPilot.ts';
import { initialHeadBars } from './initialHead.ts';
import { sessionLimits } from './intraday.ts';
import { configureLiveSessions } from './liveSession.ts';

// jsdom has no canvas: a 2D context that draws nothing lets the engine lay out, on the box of a 1280 × 500 chart.
const context: any = new Proxy({ canvas: document.createElement('canvas') } as Record<string | symbol, unknown>, {
  get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) :
    typeof key === 'string' && /^(create|get)/.test(key) ? () => ({ addColorStop() {} }) : () => {},
  set: (target, key, value) => { target[key] = value; return true; },
});
HTMLCanvasElement.prototype.getContext = (() => context) as never;
HTMLDivElement.prototype.getBoundingClientRect = () =>
  ({ x: 0, y: 0, left: 0, top: 0, right: 1280, bottom: 500, width: 1280, height: 500, toJSON() {} }) as DOMRect;

const settle = () => act(async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 15)); });
// 30m bars of the extended day, on full NYSE sessions before 8 December 2026.
const stored: Bar[] = [];
for (let day = Date.parse('2026-12-07T00:00:00Z') / 1000; stored.length < 3000; day -= 86_400) {
  if (sessionLimits(day, 'extended')?.end !== 1200) continue;
  stored.unshift(...Array.from({ length: 32 }, (_, i) => ({ time: day + (240 + 30 * i) * 60, open: 10, high: 11, low: 9, close: 10, volume: 1 })));
}

/** The mandatory history requests of the 30m series. */
function service() {
  const requests: URLSearchParams[] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('/api/chart-live')) return new Response(JSON.stringify({ session: null, symbols: {} }));
    const params = new URL(url, 'http://localhost').searchParams;
    if (params.get('interval') !== '30m') return new Response(JSON.stringify({ bars: [], reachedStart: true }));
    if (params.get('source') === 'stored') return new Response(JSON.stringify({ bars: [] }));
    if (params.get('priority') !== 'background') requests.push(params);
    const before = Number(params.get('before') ?? Infinity);
    const count = Number(params.get('bars') ?? params.get('headBars') ?? 640);
    return new Response(JSON.stringify({ bars: stored.filter(bar => bar.time < before).slice(-count),
      coveredUntil: params.has('before') ? before : undefined }), { headers: { 'X-Eagle-History-TTL': '600000' } });
  });
  return requests;
}

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

/** A 1h chart with SMA 50 (49 bars of warm-up). */
const chartSettings = (advanced: Record<string, string | number> = {}): ChartSettings => ({ ...DEFAULT_CHART, timeframe: '1h',
  indicators: [{ ...newIndicator('sma'), period: 50 }],
  appearance: { ...DEFAULT_CHART.appearance, advanced: { ...DEFAULT_CHART.appearance.advanced, ...advanced } } });
const savedViews = (bars: number, offset = 10): ChartViews =>
  ({ '1h': { symbol: 'AAPL', interval: '1h', follow: true, bars, offset, from: 0, to: 0 } });

describe('initial head size', () => {
  it('follows the saved view, the right margin and the warm-up', () => {
    // 150 visible bars plus 49 of warm-up.
    assert.equal(initialHeadBars('AAPL', chartSettings({ rightMargin: 10 }), savedViews(150)), 1000);
    assert.equal(initialHeadBars('AAPL', chartSettings(), savedViews(150)), 1000, 'the default margin');
    // The same 160 slots without a margin: 10 more bars.
    assert.equal(initialHeadBars('AAPL', chartSettings({ rightMargin: 0 }), savedViews(150)), 1050);
    assert.equal(initialHeadBars('AAPL', { ...chartSettings(), indicators: [] }, savedViews(150)), 755, 'without warm-up');
  });

  it('keeps the plain head when the size is not above it, not allowed or unknown', () => {
    const views = savedViews(150);
    assert.equal(initialHeadBars('AAPL', chartSettings(), savedViews(78)), undefined, 'within the default head');
    assert.equal(initialHeadBars('AAPL', chartSettings(), savedViews(2000)), undefined, 'above one request');
    assert.equal(initialHeadBars('AAPL', chartSettings()), undefined, 'no saved view');
    assert.equal(initialHeadBars('AAPL', { ...chartSettings(), timeframe: '1D' },
      { '1D': { ...views['1h']!, interval: '1D', bars: 2000 } }), undefined, 'daily');
    assert.equal(initialHeadBars('AAPL', { ...chartSettings(), staticMode: true }, views), undefined, 'static');
    assert.equal(initialHeadBars('AAPL', { ...chartSettings(), indicators: [newBuilderIndicator({ id: 'x', name: 'X' } as never)] }, views),
      undefined, 'builder');
    assert.equal(initialHeadBars('AAPL', chartSettings(), { '1h': { ...views['1h']!, bars: NaN } }), undefined, 'invalid view');
    assert.equal(initialHeadBars('NOT-A-SYMBOL', chartSettings(), views), undefined);
  });

  for (const [bars, headBars] of [[78, null], [150, '1000']] as const) {
    it(`shares one head between the preload and the chart of ${bars} saved bars`, async () => {
      const requests = service();
      const settings = chartSettings({ rightMargin: 10 }), views = savedViews(bars);
      const preload = preloadHistory('AAPL', '30m', 1, () => true, initialHeadBars('AAPL', settings, views));
      await render(<ChartPanel symbol="AAPL" header={() => null} settings={settings} library={DEFAULT_CHART_LIBRARY}
        update={async () => true} updateLibrary={() => {}} panelId="preloaded" syncGroup={new ChartSyncGroup()}
        syncSettings={{ crosshair: true }} views={views} />);
      await settle();
      await preload;
      assert.deepEqual(requests.map(params => [params.get('headBars'), params.has('before')]), [[headBars, false]]);
    });
  }

  it('does not resize or repeat the head of a cached series', async () => {
    const requests = service();
    await preloadHistory('AAPL', '30m', 1, () => true);
    await preloadHistory('AAPL', '30m', 1, () => true, 1000);
    assert.deepEqual(requests.map(params => params.get('headBars')), [null]);
  });
});
