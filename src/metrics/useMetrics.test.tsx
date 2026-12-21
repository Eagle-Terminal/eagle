import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { act } from 'react';
import { configureHistoryCache, useChartHistory } from '../chart/historyPilot.ts';
import { observeDailyRevision } from '../chart/dailyRevision.ts';
import { useMetricSnapshots } from './useMetrics.ts';

afterEach(async () => { await cleanup(); configureHistoryCache({ reset: true }); });

const first = '2026-10-12', next = '2026-10-13';
const spy = '/api/chart-history?symbol=SPY&interval=1D';
function history(close: number, revision = 0, date = first, ttl = 60_000) {
  const bar = (date: string, value: number) => ({
    time: Date.parse(date) / 1000, open: value, high: value, low: value, close: value, volume: 100,
  });
  return Response.json({ bars: [bar('2026-01-05', 100), bar(date, close)], revision },
    { headers: { 'X-Eagle-History-TTL': String(ttl) } });
}

function service(t: TestContext, daily: (path: string) => Response | Promise<Response>) {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    calls.push(path);
    if (path.includes('metric-inputs')) return Response.json({ profile: { sharesOutstanding: 100 } });
    if (path.includes('chart-live')) return Response.json({});
    if (path.includes('interval=1m')) return history(100);
    return daily(path);
  });
  return (fragment: string) => calls.filter(path => path.includes(fragment)).length;
}

async function settle(done: () => boolean) {
  for (let i = 0; i < 80 && !done(); i++) await act(async () => { await new Promise(resolve => setImmediate(resolve)); });
  assert.ok(done(), 'metrics did not settle');
}

test('two consumers share positive daily revisions without restarting history or live requests', async t => {
  const symbols = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'META'];
  const count = service(t, path => history(path === spy ? 100 : 150, 1));
  const results: ReturnType<typeof useMetricSnapshots>[] = [];
  function Probe({ id }: { id: number }) {
    useChartHistory('SPY', '1D');
    results[id] = useMetricSnapshots(symbols, true);
    return null;
  }
  await render(<><Probe id={0}/><Probe id={1}/></>);
  await settle(() => results.every(result => !!result.META));
  assert.equal(results[0].META.values['LAB-20569'], 50);
  assert.equal(count(spy), 1);
  assert.equal(count('bars=1600'), symbols.length);
  assert.equal(count('chart-live'), symbols.length);
});

test('a mounted metric follows the SPY session boundary even inside its five-minute cache', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 9, 13, 19, 59, 59) });
  let date = first;
  const count = service(t, path => path === spy
    ? history(date === first ? 100 : 125, 0, date, 1_000) : history(150, 0, date));
  let result!: ReturnType<typeof useMetricSnapshots>;
  function Probe() { result = useMetricSnapshots(['ADBE'], true); return null; }
  await render(<Probe/>);
  await settle(() => !!result.ADBE);
  assert.equal(result.ADBE.values['LAB-20569'], 50);
  date = next;
  await act(async () => t.mock.timers.tick(1_001));
  await settle(() => result.ADBE?.asOf === next);
  assert.equal(result.ADBE.values['LAB-20569'], 25);
  assert.equal(count(spy), 2);
  assert.equal(count('bars=1600'), 2);
  assert.equal(count('chart-live'), 2);
  assert.equal(count('metric-inputs'), 1);
});

test('a same-day adjustment of SPY refreshes dependent metrics once and leaves independent summaries alone', async t => {
  let adjusted = false;
  const count = service(t, path => path === spy
    ? history(adjusted ? 125 : 100, adjusted ? 2 : 1) : history(150));
  let result!: ReturnType<typeof useMetricSnapshots>, summary!: ReturnType<typeof useMetricSnapshots>;
  function Probe() {
    result = useMetricSnapshots(['GOOGL'], true);
    summary = useMetricSnapshots(['V'], 'capitalization');
    return null;
  }
  await render(<Probe/>);
  await settle(() => !!result.GOOGL && !!summary.V);
  assert.equal(result.GOOGL.values['LAB-20569'], 50);
  const prior = summary.V;
  adjusted = true;
  await act(async () => { observeDailyRevision('SPY', 2); });
  await settle(() => result.GOOGL?.values['LAB-20569'] === 25);
  assert.equal(summary.V, prior);
  assert.equal(count(spy), 2);
  assert.equal(count('bars=1600'), 2);
  assert.equal(count('chart-live'), 2);
});

test('a failed SPY request is shared across batches and the next mount can recover', async t => {
  let down = true;
  const count = service(t, path => path === spy
    ? down ? new Response(null, { status: 502 }) : history(100) : history(150));
  let result!: ReturnType<typeof useMetricSnapshots>;
  function Probe() { result = useMetricSnapshots(['AMD', 'COST', 'JPM', 'NFLX', 'XOM', 'QQQ'], true); return null; }
  const firstView = await render(<Probe/>);
  await settle(() => !!result.QQQ);
  assert.equal(result.QQQ.values['LAB-20569'], undefined);
  assert.equal(count(spy), 1);
  await firstView.unmount();
  down = false;
  await render(<Probe/>);
  await settle(() => result.QQQ?.values['LAB-20569'] === 50);
  assert.equal(count(spy), 2);
});

test('a late response from an earlier adjustment cannot evict its replacement', async t => {
  const old = Promise.withResolvers<Response>();
  let adjusted = false;
  const count = service(t, path => path === spy ? history(100) : adjusted ? history(125, 2) : old.promise);
  let result!: ReturnType<typeof useMetricSnapshots>;
  function Probe() { result = useMetricSnapshots(['AVGO'], true); return null; }
  await render(<Probe/>);
  adjusted = true;
  await act(async () => { observeDailyRevision('AVGO', 2); });
  await settle(() => !!result.AVGO);
  assert.equal(result.AVGO.values['LAB-20569'], 25);
  await act(async () => old.resolve(history(150, 1)));
  await render(<Probe/>);
  await settle(() => !!result.AVGO);
  assert.equal(result.AVGO.values['LAB-20569'], 25);
  assert.equal(count('bars=1600'), 2);
  assert.equal(count('chart-live'), 2);
});

test('a summary retains its own adjusted close and replaces only the close on a later revision', async t => {
  let revision = 1;
  const count = service(t, () => history(revision === 1 ? 100 : 50, revision));
  let result!: ReturnType<typeof useMetricSnapshots>;
  function Probe() { result = useMetricSnapshots(['LLY'], 'capitalization'); return null; }
  await render(<><Probe/><Probe/></>);
  await settle(() => !!result.LLY);
  assert.equal(result.LLY.values['LAB-10003'], 10_000);
  assert.equal(count('bars=1'), 1);
  revision++;
  await act(async () => { observeDailyRevision('LLY', revision); });
  await settle(() => !!result.LLY);
  assert.equal(result.LLY.values['LAB-10003'], 5_000);
  assert.equal(count('bars=1'), 2);
  assert.equal(count('metric-inputs'), 1);
  assert.equal(count(spy), 0);
});
