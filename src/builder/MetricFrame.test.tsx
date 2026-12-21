import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it, mock } from 'node:test';
import { act } from 'react';
import { DEFAULT_MARKET } from '../dashboard/marketData.ts';
import { PreviewMarket } from './previewMarket.ts';
import MetricFrame from './MetricFrame.tsx';

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
});

it('previews a metric with its price and average in a single daily quote page', async () => {
  const calls: URLSearchParams[] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url, 'http://localhost').searchParams;
    calls.push(params);
    const rows = ['AAPL', 'MSFT'].map(symbol => ({
      symbol, asOf: '2026-12-18', values: { price: 125, sma200: 100, rsi14: 52 },
    }));
    return Response.json({ rows }, { headers: { 'X-Eagle-History-TTL': '60000' } });
  });
  const market = { ...DEFAULT_MARKET, symbol: 'AAPL', listId: 'desk',
    lists: [{ id: 'desk', name: 'Desk', folderId: null, symbols: ['AAPL', 'MSFT'] }] };
  const { container } = await render(<PreviewMarket.Provider value={market}>
    <MetricFrame code="RSI14 + PRICE - MA200" name="Test" header={<div/>} projects={[]}/>
  </PreviewMarket.Provider>);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 120)); });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].get('symbols')?.split(',').sort(), ['AAPL', 'MSFT']);
  assert.deepEqual(calls[0].get('fields')?.split(',').sort(), ['price', 'rsi14', 'sma200']);
  const values = [...container.querySelectorAll('td[data-column="custom:Formula:result"]')];
  assert.equal(values.length, 2);
  for (const cell of values) assert.match(cell.textContent ?? '', /77/);
});
