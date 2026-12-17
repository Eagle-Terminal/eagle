import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { publishInputs, readInputs } from './research/revisions.mjs';
import { normalizeChain, createChainRoute } from './research/onChain.mjs';
import { cycleFeed } from './research/cycles.mjs';
import { createMetricInputsRoute } from '../metricInputsRoute.mjs';
import { createHistoryProxy } from '../historyProxy.mjs';
import { dailyQueryResponse } from './marketData/dailyQuery.mjs';

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'eagle-feeds-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
async function request(route, url) {
  const res = { writeHead(status) { this.status = status; return this; }, end(text) { this.data = JSON.parse(text); } };
  await route({ method: 'GET', headers: {}, url }, res);
  return res;
}
test('batch reads preserve historical observations, source, zero and publication cutoff after revisions', async t => {
  const dir = scratch(t);
  const old = { symbol: 'AAPL', sources: { quarter: 'SEC' }, quarter: [{ published: '2026-12-10', eps: 0 },
    { published: '2026-12-12', eps: 8 }] };
  await publishInputs(dir, old, Date.parse('2026-12-10T12:00Z'));
  await publishInputs(dir, { ...old, quarter: [{ published: '2026-12-10', eps: 2 }] }, Date.parse('2026-12-13T12:00Z'));
  const route = createMetricInputsRoute(dir);
  const head = await readInputs(dir, 'AAPL');
  assert.equal(head.quarter[0].eps, 2);
  const { data } = await request(route, '/?symbols=AAPL,MSFT,AAPL&asOf=2026-12-11');
  assert.deepEqual(data.rows.AAPL.quarter, [old.quarter[0]]);
  assert.notEqual(head.observation.version, data.rows.AAPL.observation.version);
  assert.equal(data.rows.AAPL.observation.sources.quarter, 'SEC');
  assert.deepEqual(data.rows.MSFT, {});
  assert.deepEqual((await request(route, '/?symbol=AAPL&asOf=2026-12-09')).data, {});
  for (const q of ['symbols=AAPL', 'symbols=AAPL&asOf=2026-02-31', 'symbols=../&asOf=2026-12-10',
    'symbols=' + Array(33).fill('AAPL').join(',') + '&asOf=2026-12-10'])
    assert.equal((await request(route, '/?' + q)).status, 400);
  const proxy = createHistoryProxy({ base: 'https://history.example', token: 't'.repeat(48), metrics: true,
    fetch: async url => { assert.equal(url.searchParams.get('asOf'), '2026-12-11'); assert.equal(url.searchParams.get('extra'), null);
      return Response.json((await request(route, url)).data); } });
  assert.deepEqual((await request(proxy, '/?symbols=AAPL,MSFT&asOf=2026-12-11&extra=secret')).data, data);
});
test('network transfers require event identity, separate exchange directions and never substitute swaps or depth', async t => {
  const root = scratch(t), now = Date.parse('2026-12-16T10:00Z');
  const event = { at: '2026-12-16T09:30Z', id: 'tx:1', direction: 'between', usd: 150000 };
  const input = { kind: 'transfers', network: 'eth', token: 'WETH', source: 'test',
    events: [event, event, { ...event, id: 'tx:2', direction: 'toExchange', usd: 800000 }] };
  const read = value => normalizeChain(value, 'WETH', 'transfers', '100K', now);
  const sample = read(input);
  assert.equal(sample.transfers[0].count, 2);
  assert.equal(sample.transfers[0].between, 150000);
  assert.equal(sample.transfers[0].toExchange, 800000);
  assert.equal(sample.stale, false);
  assert.throws(() => read({ ...input, events: [event, { ...event, usd: 1 }] }));
  assert.throws(() => read({ ...input, kind: 'depth' }));
  const book = { at: event.at, token: 'WETH', price: 2500, steps: [{ bps: 10, bid: 5, ask: 7 }] };
  writeFileSync(join(root, 'WETH.depth.json'), JSON.stringify({ ...input, kind: 'depth', pool: 'pool-1', book }));
  const route = createChainRoute(root, () => now);
  const depth = await request(route, '/?kind=depth&token=WETH');
  assert.deepEqual(depth.data.book, book);
  assert.equal(depth.data.stale, true);
  assert.equal((await request(route, '/?kind=transfers&token=WETH&tier=500K')).status, 404);
  assert.equal((await request(route, '/?kind=depth&token=../')).status, 400);
});
test('macro cycles align quarterly GDP with year-on-year CPI, drop open months and refuse gaps', async () => {
  const months = ['01','02','03','04','05','06','07'];
  const download = async url => 'observation_date,value\n' + (url.endsWith('CPIAUCSL')
    ? months.map(m => '2025-' + m + '-01,100\n2026-' + m + '-01,105')
    : url.endsWith('BAMLH0A0HYM2') ? months.map(m => '2026-' + m + '-10,3.8')
    : ['01','04'].map(m => '2026-' + m + '-01,' + (url.endsWith('GDPC1') ? 110 : 100))).join('\n');
  const clock = await cycleFeed('clock', download, '2026-07-12');
  assert.equal(clock.series.length, 6);
  assert.ok(Math.abs(clock.series[0].gap - 10) < 1e-8 && Math.abs(clock.series[0].inflation - 5) < 1e-8);
  assert.equal((await cycleFeed('credit', download, '2026-07-12')).series.at(-1).month, '2026-06');
  await assert.rejects(cycleFeed('credit', async url => (await download(url)).replace('04-10,3.8','04-10,.'), '2026-07-12'));
});
test('compact transport preserves numeric zero and reduces daily payload', async () => {
  const bars = Array.from({ length: 260 }, (_, index) => ({ time: 1700000000 + index * 86400, open: 100, high: 102, low: 99, close: 101, volume: 0 }));
  const query = { available: true, query: async () => ({ rows: [{ bars }] }) };
  const params = new URLSearchParams({ symbols: 'AAPL', at: String(Date.now()) });
  const normal = await dailyQueryResponse(query, params);
  params.set('format', 'tuple');
  const compact = await dailyQueryResponse(query, params);
  assert.deepEqual(JSON.parse(compact.body).rows[0].bars[0], [1700000000,100,102,99,101,0]);
  assert.ok(compact.body.length < normal.body.length * .6);
  console.log('Daily payload, bytes:', normal.body.length, compact.body.length);
});
