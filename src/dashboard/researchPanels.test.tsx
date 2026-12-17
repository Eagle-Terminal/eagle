import '../../test/historyPilotEnv.mjs';
import { render, cleanup } from '../../test/render.mjs';
import { act } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChainFeed } from './ChainFeed.tsx';
import { normalizeChain } from '../../server/engine/research/onChain.mjs';
import { App } from '../App.tsx';
import { initialWorkspace } from '../workspace.ts';
import { DEFAULT_MARKET } from './marketData.ts';

test('two depth panels share a request, while the transfer panel reads only on-chain events', async t => {
  t.after(cleanup);
  const calls: string[] = [];
  const now = Date.parse('2026-12-16T10:00:00Z');
  const at = new Date(now - 30000).toISOString();
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input, 'http://localhost');
    calls.push(input);
    const kind = url.searchParams.get('kind');
    assert.equal(url.pathname, '/api/chain');
    return Response.json(normalizeChain({ kind, network: 'eth', source: 'Test indexer', token: 'WETH', pool: 'pool-A',
      book: { token: 'WETH', price: 3000, at, steps: [{ bps: 100, bid: 100000, ask: 40000 }] },
      events: [{ id: 'one', usd: 120000, direction: 'toExchange', at }] }, 'WETH', kind, '100K', now));
  });
  const { container } = await render(<><ChainFeed kind="depth" /><ChainFeed kind="transfers" /><ChainFeed kind="depth" /></>);
  await act(async () => {});
  assert.equal(calls.length, 2);
  assert.equal(container.querySelectorAll('.panel-price-source').length, 3);
  assert.equal([...container.querySelectorAll('.panel-price-source')].filter(el => el.textContent?.includes('pool-A')).length, 2);
});

test('both macro cycle panels on a saved dashboard receive their own series', async t => {
  t.after(async () => { await cleanup(); localStorage.clear(); });
  const feeds: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname !== '/api/research') return new Response(null, { status: 503 });
    const kind = url.searchParams.get('feed')!;
    feeds.push(kind);
    return Response.json({ source: 'FRED fixture', series: [1,2,3,4,5,6].map(i => ({
      month: '2026-0' + i, ...(kind === 'credit' ? { spread: 3 + i } : { gap: .2 * i, inflation: 2 + i / 10 }),
    })) });
  });
  const state = initialWorkspace();
  const dashboard = { id: 'cycles', name: 'Cycles', bookmarked: false, marketData: DEFAULT_MARKET,
    panels: ['investment-clock', 'credit-cycle'].map((kind, i) => ({ kind, id: 'p' + i, x: 12 * i, y: 0, w: 12, h: 12 })) };
  localStorage.setItem('eagle.workspace.v1', JSON.stringify({ ...state, activeDashboardId: dashboard.id,
    looseDashboards: [...state.looseDashboards, dashboard] }));
  const { container } = await render(<App />);
  await act(async () => {});
  assert.deepEqual(feeds.sort(), ['clock', 'credit']);
  assert.equal(container.querySelectorAll('.quadrant[data-current]').length, 2);
});
