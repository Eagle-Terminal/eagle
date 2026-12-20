import '../../../test/historyPilotEnv.mjs';
import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { cleanup, render } from '../../../test/render.mjs';
import { configureHistoryCache } from '../../chart/historyPilot.ts';
import { HISTORY_SEARCH, HISTORY_PILOT_SYMBOLS } from '../../chart/historyUniverse.ts';
import { createSDKBridge } from '../../eagle/sdk.ts';
import { MAX_HISTORY_DEMANDS, type HistoryDemand } from '../../eagle/historyDemand.ts';
import { emptyPanelData } from '../panelData.ts';
import { usePanelHistory } from '../usePanelHistory.ts';
import { applyHistoryUpdate, historyUpdate, sameRequests } from './panelHistory.ts';

afterEach(async () => {
  await cleanup();
  configureHistoryCache({ reset: true });
});

it('discovers all explicit SDK reads with an empty chart, including cached reads on the next render', () => {
  const calls: HistoryDemand[] = [];
  const sdk = createSDKBridge(emptyPanelData(), undefined, request => calls.push(request));
  const read = (...args: unknown[]) => JSON.parse(sdk.request(JSON.stringify(args)));
  const symbols = HISTORY_PILOT_SYMBOLS.slice(0, 7);
  for (let pass = 0; pass < 2; pass++) {
    sdk.reset();
    calls.length = 0;
    for (const ticker of symbols) {
      assert.deepEqual(read('history', ticker.toLowerCase(), { period: '1D', fields: ['date','close'], limit: 64 }), { result: [] });
    }
    assert.deepEqual(calls, symbols.map(symbol => ({ symbol, period: 'D', limit: 64 })));
    assert.deepEqual(read('get', symbols[0], 'price'), { result: null });
    assert.deepEqual(read('history', symbols[1], { period: '15m' }), { result: [] });
    assert.deepEqual(read('security', symbols[2], 'W', 'close'), { result: [] });
    assert.deepEqual(read('securityLowerTF', symbols[3], '5'), { result: [] });
    assert.deepEqual(calls.slice(7).map(r => r.period), ['D', '15', 'W', '5']);
  }
});

it('limits distinct series, rejects malformed reads before discovery and keeps CSV offline', () => {
  const calls: HistoryDemand[] = [];
  const data = emptyPanelData();
  const sdk = createSDKBridge(data, undefined, demand => calls.push(demand));
  const read = (symbol: string, limit: number) => JSON.parse(sdk.request(JSON.stringify(['history', symbol, { limit }])));
  sdk.reset();
  assert.ok(read(HISTORY_SEARCH[0].ticker, 5001).error);
  assert.ok(read(' ', 10).error);
  assert.equal(calls.length, 0);
  for (const { ticker } of HISTORY_SEARCH.slice(0, MAX_HISTORY_DEMANDS)) {
    assert.deepEqual(read(ticker, 5000), { result: [] });
  }
  assert.ok(read(HISTORY_SEARCH[MAX_HISTORY_DEMANDS].ticker, 1).error);
  assert.equal(calls.length, MAX_HISTORY_DEMANDS);
  const csv = createSDKBridge({ ...data, source: 'csv' }, undefined, () => assert.fail('Unexpected online read'));
  csv.reset();
  assert.deepEqual(JSON.parse(csv.request(JSON.stringify(['history', HISTORY_SEARCH[0].ticker]))), { result: [] });
});

it('transfers only changed series to the panel, discarding deselected symbols', () => {
  const [a,b,c] = HISTORY_PILOT_SYMBOLS.map(symbol => ({ symbol, period: 'D', bars: [] }));
  const initial = [a,b];
  assert.equal(historyUpdate(initial, [a,{...b}]), undefined);
  const update = historyUpdate(initial, [b,c])!;
  assert.equal('bars' in update[0], false);
  assert.equal(update[1].bars, c.bars);
  const next = applyHistoryUpdate(initial, update);
  assert.equal(next[0], b);
  assert.deepEqual(next, [b,c]);
  assert.deepEqual(applyHistoryUpdate(next, historyUpdate(next, [])!), []);
  assert.throws(() => applyHistoryUpdate([], update));
  assert.equal(sameRequests([{...a,limit:10}], [{...a,limit:11}]), false);
});

it('groups requests by native series, ignores unknown tickers and retries unavailable history', async t => {
  const calls: string[] = [];
  const symbols = HISTORY_PILOT_SYMBOLS.slice(0, 7);
  const base = emptyPanelData();
  const requests = symbols.flatMap(symbol => ['D','1D','W'].map(period => ({symbol, period, limit: 20})));
  requests.push({ symbol: 'unknown/asset', period: 'D', limit: 1 });
  let active = 0, peak = 0;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    calls.push(path);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return new Response(null, { status: 503 });
  });
  let result!: ReturnType<typeof usePanelHistory>;
  function Probe() {
    result = usePanelHistory(requests, base);
    return null;
  }
  await render(<Probe/>);
  const expected = symbols.map(symbol => '/api/chart-history?symbol=' + symbol + '&interval=1D').sort();
  assert.deepEqual([...calls].sort(), expected);
  assert.equal(peak, 3);
  assert.equal(result.loading, false);
  assert.deepEqual(result.feeds, []);
  assert.equal(result.missing.length, symbols.length * 2 + 1);
  assert.ok(result.retry);
  await act(async () => result.retry!());
  assert.deepEqual(calls.slice(symbols.length).sort(), expected);
});
