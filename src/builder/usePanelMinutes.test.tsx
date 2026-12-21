import '../../test/historyPilotEnv.mjs';
import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import { cleanup, render } from '../../test/render.mjs';
import { configureHistoryCache } from '../chart/historyPilot.ts';
import { emptyPanelData } from './panelData.ts';
import { panelConfig } from './program/panelConfig.ts';
import { startPanel } from './program/runtime.ts';
import { usePanelHistory } from './usePanelHistory.ts';

afterEach(async () => {
  await cleanup();
  configureHistoryCache({ reset: true });
});

function candles(start: number, minutes: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    time: start / 1000 + i * minutes * 60, open: i, high: i + 2, low: i, close: i + 1, volume: i + 1,
  }));
}
function response(bars: ReturnType<typeof candles>, reachedStart = true) {
  return Response.json({ bars, reachedStart }, { headers: { 'X-Eagle-History-TTL': '60000' } });
}

it('hydrates a standalone 10m history from the same 5m page as 15m, respecting the chart cutoff and unfinished bucket', async t => {
  const engine = await newQuickJSWASMModuleFromVariant(variant);
  const code = 'function Panel({symbol,eagle}) { const rows=eagle.history(symbol,{period:"10m",limit:2}); eagle.history(symbol,{period:"15",limit:1}); return <p>{rows.length}</p> }';
  assert.equal(panelConfig(code).needsChart, false);
  const base = emptyPanelData('MSFT', '5');
  const panel = startPanel(engine, code, { ...base, width: 400, accent: 'blue' });
  t.after(() => panel.dispose());
  panel.render();
  const requests = panel.requests();
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    calls.push(path);
    // Monday after the DST switch. Includes a premarket bar and only the
    // first half of the 09:50-10:00 candle at the end of the page.
    return response(candles(Date.UTC(2025, 2, 10, 9, 25), 5, 6));
  });
  let result!: ReturnType<typeof usePanelHistory>;
  let rewind!: (through: number) => void;
  function Probe() {
    const [liveThrough, set] = useState<number>();
    rewind = set;
    result = usePanelHistory(requests, { ...base, liveThrough });
    return null;
  }
  await render(<Probe/>);
  assert.deepEqual(result.missing, []);
  const ten = result.feeds.find(row => row.period === '10')!.bars;
  assert.equal(ten.length, 2);
  assert.deepEqual(ten[0], {
    date: '2025-03-10', openTime: Date.UTC(2025, 2, 10, 13, 30), closeTime: Date.UTC(2025, 2, 10, 13, 40) - 1,
    open: 1, high: 4, low: 1, close: 3, volume: 5,
  });
  const view = panel.render({ history: result.feeds });
  assert.ok(typeof view === 'object');
  assert.deepEqual(view.children, ['2']);
  await act(async () => rewind(Date.UTC(2025, 2, 10, 13, 48)));
  assert.deepEqual(result.feeds.find(row => row.period === '10')!.bars, [ten[0]]);
  assert.deepEqual(result.missing, ['MSFT · 10']);
  assert.deepEqual(calls, ['/api/chart-history?symbol=MSFT&interval=5m']);
});

it('selects only supported bases and respects early closes, partial left edges and weekend crypto', async t => {
  const inputs = new Map([
    ['AAPL|5m', candles(Date.UTC(2025, 6, 3, 12, 30), 5, 7)],
    ['SPY|1m', candles(Date.UTC(2025, 2, 10, 9, 31), 1, 13)],
    ['BTC/USD|30m', candles(Date.UTC(2025, 2, 9), 30, 3)],
  ]);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const params = new URL(path, 'http://localhost').searchParams;
    const key = params.get('symbol') + '|' + params.get('interval');
    calls.push(key);
    // The first SPY bucket starts before the available stretch. A failure
    // to load the previous page must not turn it into a complete candle.
    if (params.has('before')) return new Response(null, {status:503});
    return response(inputs.get(key)!, key !== 'SPY|1m');
  });
  const requests = [
    {symbol:'AAPL',period:'45',limit:1}, {symbol:'SPY',period:'7',limit:2},
    {symbol:'BTCUSD',period:'90',limit:1}, {symbol:'UNKNOWN/ASSET',period:'10',limit:1},
  ];
  let result!: ReturnType<typeof usePanelHistory>;
  function Probe() {
    result = usePanelHistory(requests, emptyPanelData());
    return null;
  }
  await render(<Probe/>);
  assert.deepEqual(calls.sort(), [...inputs.keys(), 'SPY|1m'].sort());
  assert.deepEqual(result.missing, ['SPY · 7', 'UNKNOWN/ASSET · 10']);
  const bar = (symbol: string) => result.feeds.find(f => f.symbol === symbol)!.bars[0];
  assert.equal(bar('AAPL').closeTime, Date.UTC(2025, 6, 3, 17) - 1);
  assert.equal(bar('AAPL').close, 6);
  assert.equal(bar('SPY').openTime, Date.UTC(2025, 2, 10, 13, 37));
  assert.equal(bar('BTCUSD').closeTime, Date.UTC(2025, 2, 9, 1, 30) - 1);
});

it('does not aggregate misaligned source bars or publish future candles', async t => {
  const requests = ['AAPL','MSFT'].map(symbol => ({symbol,period:'10',limit:1}));
  t.mock.method(globalThis, 'fetch', async (path: string) => response(
    candles(path.includes('AAPL') ? Date.UTC(2025, 2, 10, 9, 31) : Date.UTC(2099, 2, 10, 9, 30), 5, 2)));
  let result!: ReturnType<typeof usePanelHistory>;
  function Probe() {
    result = usePanelHistory(requests, emptyPanelData());
    return null;
  }
  await render(<Probe/>);
  assert.deepEqual(result.feeds, []);
  assert.deepEqual(result.missing, ['AAPL · 10','MSFT · 10']);
  assert.ok(result.retry);
});
