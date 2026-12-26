import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it, mock } from 'node:test';
import { act } from 'react';
import { configureHistoryCache, useTimeframeRange } from './historyPilot.ts';
import { configureLiveSessions, liveStats } from './liveSession.ts';
import { configurePrefetch, useSearchHead } from './symbolPrefetch.ts';

const settle = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configurePrefetch();
  configureHistoryCache({ reset: true });
});

function Search({ query, ticker = 'NVDA' }: { query: string; ticker?: string }) {
  useSearchHead(query, ticker, 'AAPL', '5m');
  return null;
}
function Prices({ end = null }: { end?: number | null }) {
  const view = useTimeframeRange('NVDA', '5m', { end, bars: 1 });
  return <div>{view.bars?.length ?? 0}</div>;
}

function holdHistory() {
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/chart-live')) return Response.json({ session: null, symbols: {} });
    await gate;
    return Response.json({ bars: [], reachedStart: true }, { headers: { 'X-Eagle-History-TTL': '60000' } });
  });
  return { calls, release };
}

it('warms only the matching head and shares a pending request when selected', async () => {
  const { calls, release } = holdHistory();
  await render(<Search query=" nvda " />);
  await settle(180);
  assert.deepEqual(calls, ['/api/chart-history?symbol=NVDA&interval=5m']);
  assert.equal(liveStats().symbols, 0);
  await cleanup();
  await render(<Prices />);
  await settle(35);
  assert.deepEqual(calls, ['/api/chart-history?symbol=NVDA&interval=5m', '/api/chart-live?symbols=NVDA']);
  release();
  await settle(25);
  assert.equal(calls.length, 2);
});

it('does not warm partial queries, the current ticker, hidden searches or dismissed results', async () => {
  const { calls, release } = holdHistory();
  await render(<><Search query="NVD"/><Search query="MS" ticker="MS"/><Search query="AAPL" ticker="AAPL"/></>);
  await settle(170);
  await cleanup();
  await render(<Search query="NVDA"/>);
  await cleanup();
  mock.getter(document, 'hidden', () => true);
  await render(<Search query="NVDA"/>);
  await settle(180);
  assert.deepEqual(calls, []);
  release();
});

it('starts one live request for two latest views before the first history response', async () => {
  const { calls, release } = holdHistory();
  await render(<><Prices/><Prices/></>);
  await settle(40);
  assert.equal(calls.filter(s => s.startsWith('/api/chart-history')).length, 1);
  assert.equal(calls.filter(s => s.startsWith('/api/chart-live')).length, 1);
  release();
  await settle(25);
  assert.equal(calls.length, 2);
});

it('does not request the live session for a historical date', async () => {
  const { calls, release } = holdHistory();
  await render(<Prices end={1700000000}/>);
  await settle(40);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /before=/);
  release();
  await settle(25);
  assert.equal(liveStats().symbols, 0);
});

it('asks for the session along with the stored head for crypto and daily views too', async () => {
  const { calls, release } = holdHistory();
  function Rollovers() {
    useTimeframeRange('BTC/USD', '1m', { end: null, bars: 1 });
    useTimeframeRange('NVDA', '1D', { end: null, bars: 1 });
    return null;
  }
  await render(<Rollovers/>);
  await settle(40);
  assert.equal(calls.filter(s => s.startsWith('/api/chart-history')).length, 2);
  assert.equal(liveStats().symbols, 2);
  assert.equal(calls.filter(s => s.startsWith('/api/chart-live')).length, 1, 'one request for both, before either head');
  release();
  await settle(25);
  assert.equal(calls.length, 3);
});
