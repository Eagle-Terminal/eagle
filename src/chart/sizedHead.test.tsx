import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import type { Bar } from './barAggregation.ts';
import ChartPanel from './ChartPanel.tsx';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, newIndicator } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import { configureHistoryCache, useTimeframeRange } from './historyPilot.ts';
import { sessionLimits } from './intraday.ts';
import { configureLiveSessions } from './liveSession.ts';

// jsdom has no canvas: a 2D context that draws nothing lets the engine lay out (as in test/chartFlow.mjs), and every
// panel has the box of a 1280 × 500 chart.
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
for (let day = Date.parse('2026-12-07T00:00:00Z') / 1000; stored.length < 6000; day -= 86_400) {
  if (sessionLimits(day, 'extended')?.end !== 1200) continue;
  stored.unshift(...Array.from({ length: 32 }, (_, i) => ({ time: day + (240 + 30 * i) * 60, open: 10, high: 11, low: 9, close: 10, volume: 1 })));
}

/** The history requests of the 30m series. `sized` false: a service that ignores headBars. */
function service(sized = true) {
  const requests: URLSearchParams[] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('/api/chart-live')) return new Response(JSON.stringify({ session: null, symbols: {} }));
    const params = new URL(url, 'http://localhost').searchParams;
    if (params.get('interval') !== '30m') return new Response(JSON.stringify({ bars: [], reachedStart: true }));
    requests.push(params);
    if (params.get('source') === 'stored') return new Response(JSON.stringify({ bars: [] }));
    const before = Number(params.get('before') ?? Infinity);
    const count = Number(params.get('bars') ?? (sized ? params.get('headBars') : null) ?? 640);
    return new Response(JSON.stringify({ bars: stored.filter(bar => bar.time < before).slice(-count),
      coveredUntil: params.has('before') ? before : undefined }), { headers: { 'X-Eagle-History-TTL': '600000' } });
  });
  return requests;
}
const fetched = (requests: URLSearchParams[]) => requests.filter(params => params.get('source') !== 'stored');

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

describe('sized intraday head', () => {
  // AAPL, regular 1h, with the 49 bars of warm-up of an SMA 50.
  for (const [visible, headBars] of [[78, null], [79, '645'], [150, '1000'], [300, '1750']] as const) {
    it(`opens ${visible} visible bars with one head`, async () => {
      const requests = service();
      function View() {
        useTimeframeRange('AAPL', '1h', { end: null, bars: visible + 49 }, false, 'regular', 0, 0, true);
        return null;
      }
      await render(<View />);
      await settle();
      assert.equal(fetched(requests).length, 1);
      assert.equal(requests[0].get('headBars'), headBars);
      assert.equal(requests[0].has('before'), false);
    });
  }

  it('asks for the rest as a range when the service ignores the size', async () => {
    const requests = service(false);
    function View() {
      useTimeframeRange('AAPL', '1h', { end: null, bars: 199 }, false, 'regular', 0, 0, true);
      return null;
    }
    await render(<View />);
    await settle();
    const [head, range, ...rest] = fetched(requests);
    assert.equal(head.get('headBars'), '1000');
    assert.equal(range.get('bars'), '360');
    assert.equal(range.has('headBars'), false);
    assert.equal(rest.length, 0);
  });

  /** AAPL regular 1h with SMA 50 and EMA 21 on the real panel; returns the engine chart it drew. */
  async function panel(visible?: number) {
    const settings = { ...DEFAULT_CHART, timeframe: '1h' as const,
      indicators: [{ ...newIndicator('sma'), period: 50 }, { ...newIndicator('ema'), period: 21 }],
      appearance: { ...DEFAULT_CHART.appearance, advanced: { ...DEFAULT_CHART.appearance.advanced, rightMargin: 10 } } };
    const views = visible ? { '1h': { symbol: 'AAPL', interval: '1h' as const, follow: true, bars: visible, offset: 10, from: 0, to: 0 } } : undefined;
    const group = new ChartSyncGroup();
    let chart: Parameters<ChartSyncGroup['add']>[1] | undefined;
    mock.method(group, 'add', (_id: string, added: NonNullable<typeof chart>) => { chart = added; return () => {}; });
    await render(<ChartPanel symbol="AAPL" header={() => null} settings={settings} library={DEFAULT_CHART_LIBRARY}
      update={async () => true} updateLibrary={() => {}} panelId="sized" syncGroup={group} syncSettings={{ crosshair: true }} views={views} />);
    await settle();
    return chart!;
  }
  const mandatory = (requests: URLSearchParams[]) => fetched(requests).filter(params => params.get('priority') !== 'background');

  for (const [visible, headBars] of [[78, null], [79, '645'], [150, '1000'], [300, '1750']] as const) {
    it(`opens a saved view of ${visible} bars and a right margin with its head alone`, async () => {
      const requests = service();
      const chart = await panel(visible);
      // The view is placed, blank slots included: only then could they enlarge the need.
      assert.ok(chart.times.length > visible);
      assert.equal(chart.timeScale.rightOffset, 10);
      assert.equal(Math.round(chart.timeScale.width / chart.timeScale.spacing), visible + 10);
      assert.deepEqual(mandatory(requests).map(params => [params.get('headBars'), params.has('before')]), [[headBars, false]]);
    });
  }

  it('asks the plain head when no view tells the size', async () => {
    const requests = service();
    await panel();
    assert.equal(mandatory(requests)[0].has('headBars'), false);
  });
});
