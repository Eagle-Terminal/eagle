import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { cleanup, render } from '../../test/render.mjs';
import { HISTORY_SEARCH, historySymbolFor } from '../chart/historyUniverse.ts';
import { observeDailyRevision } from '../chart/dailyRevision.ts';
import { quoteBudget, quoteParams, type QuoteDemand } from '../eagle/quoteSpec.ts';
import { loadPanelQuotes, usePanelQuotes } from './usePanelQuotes.ts';

afterEach(cleanup);

function query(symbols: string[], fields = ['price'], directory = false): QuoteDemand {
  return { symbols, fields, directory };
}
function params(path: string) {
  const url = new URL(path, 'http://localhost');
  assert.equal(url.pathname, '/api/chart-history');
  const batch = quoteParams(url.searchParams);
  assert.ok(batch);
  return batch;
}
const row = (symbol: string, values: object = { price: 42 }) => ({ symbol, asOf: '2025-03-10', values });
const response = (rows: unknown[], ttl = 60_000) =>
  new Response(JSON.stringify({ rows }), { headers: { 'X-Eagle-History-TTL': String(ttl) } });

it('shares overlapping projections, sends groups of at most 100, and limits concurrent fetches to three', async t => {
  // Do not leak projected columns from this mock into unrelated tests.
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2020, 0, 1) });
  const symbols = HISTORY_SEARCH.slice(0, 307).map(s => s.ticker);
  const fields = ['price', 'open'];
  const pages: string[][] = [];
  let active = 0, peak = 0;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const batch = params(path);
    pages.push(batch.symbols);
    assert.deepEqual(batch.fields, ['open','price']);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return response(batch.symbols.map(symbol => row(symbol, { open: 1, price: 2 })));
  });
  const [a, b] = await Promise.all([
    loadPanelQuotes(query(symbols, fields)),
    loadPanelQuotes(query(symbols.slice(10).reverse(), fields.slice().reverse())),
  ]);
  assert.equal(peak, 3);
  assert.deepEqual(pages.map(page => page.length), [100, 100, 100, 7]);
  assert.deepEqual(a.data.rows.map(r => r.symbol), symbols.slice().sort());
  assert.deepEqual(b.data.rows.map(r => r.symbol), symbols.slice(10).sort());
  assert.equal(a.missing.length + b.missing.length, 0);
  const added = HISTORY_SEARCH[307].ticker;
  const c = await loadPanelQuotes(query([added, ...symbols], fields));
  assert.equal(c.data.rows.length, 308);
  assert.deepEqual(pages[4], [historySymbolFor(added)]);
});

it('maps aliases back, discards unrequested rows and malformed projections, and retries only missing members', async t => {
  const batches: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const { symbols } = params(path);
    batches.push(symbols);
    return response(batches.length === 1 ? [
      row('BTC/USD'), row('BF.B', { price: null }), row('SPY'),
      row('AAPL', { price: 4, extra: 7 }), row('META', {}), row('MSFT', { price: [] }),
      row('NVDA'), row('NVDA'), { ...row('GOOGL'), asOf: '2026-02-31' },
    ] : symbols.map(s => row(s)));
  });
  const demand = query(['BTCUSD','BTC/USD','BF-B','????','AAPL','META','MSFT','NVDA','GOOGL']);
  const first = await loadPanelQuotes(demand);
  assert.deepEqual(first.data.rows, [row('BF-B', { price: null }),row('BTC/USD'),row('BTCUSD')]);
  assert.deepEqual(first.missing, ['????','AAPL','GOOGL','META','MSFT','NVDA']);
  assert.ok(first.expiresAt <= Date.now() + 30_000);
  assert.deepEqual(batches[0], ['AAPL','BF.B','BTC/USD','GOOGL','META','MSFT','NVDA']);
  const next = await loadPanelQuotes(demand, { retry: true });
  assert.deepEqual(batches[1], ['AAPL','GOOGL','META','MSFT','NVDA']);
  assert.deepEqual(next.missing, ['????']);
  assert.equal(next.data.rows.length, 8);
});

it('handles empty directory-only discovery, normalizes memberships and refreshes the directory independently', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2020, 0, 2) });
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    paths.push(path);
    return Response.json(paths.length === 1 ? {} : { 'BF.B': { sp500: 1, industry: 'Beverages' } });
  });
  const first = await loadPanelQuotes(query([], ['volume'], true));
  assert.deepEqual(first.data, { rows: [], directory: {} });
  assert.deepEqual(first.missing, []);
  const demand = query([], [], true);
  await loadPanelQuotes(demand);
  t.mock.timers.tick(300_001);
  const second = await loadPanelQuotes(demand);
  assert.deepEqual(second.data.directory, { 'BF-B': { sp500: 1, industry: 'Beverages' } });
  assert.deepEqual(paths, ['/api/metric-inputs?universe=1','/api/metric-inputs?universe=1']);
});

it('respects TTL in milliseconds and backs off on errors and missing or zero TTLs', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    const rows = [row('TSLA', { high: calls })];
    if (calls === 1) return new Response(null, { status: 503 });
    if (calls === 2) return Response.json({ rows });
    return response(rows, calls === 3 ? 0 : 4_000);
  });
  const demand = query(['TSLA'], ['high']);
  const failed = await loadPanelQuotes(demand);
  assert.deepEqual(failed.missing, ['TSLA']);
  assert.equal(failed.expiresAt, Date.now() + 30_000);
  const ok = await loadPanelQuotes(demand, { retry: true });
  assert.equal(ok.data.rows[0].values.high, 2);
  assert.equal(ok.expiresAt, Date.now() + 30_000);
  t.mock.timers.tick(30_001);
  assert.equal((await loadPanelQuotes(demand)).expiresAt, Date.now() + 30_000);
  t.mock.timers.tick(30_001);
  assert.equal((await loadPanelQuotes(demand)).expiresAt, Date.now() + 4_000);
  t.mock.timers.tick(3_999);
  await loadPanelQuotes(demand);
  assert.equal(calls, 4);
  t.mock.timers.tick(1);
  await loadPanelQuotes(demand);
  assert.equal(calls, 5);
});

it('preserves a shared in-flight request after one panel leaves', async t => {
  let complete!: (result: Response) => void, signal!: AbortSignal;
  const fetch = t.mock.method(globalThis, 'fetch', (_: string, options: RequestInit) => {
    signal = options.signal!;
    return new Promise<Response>(resolve => { complete = resolve; });
  });
  const controller = new AbortController();
  const demand = query(['SPY'], ['low']);
  const first = loadPanelQuotes(demand, { signal: controller.signal });
  const second = loadPanelQuotes(demand);
  controller.abort();
  assert.equal(signal.aborted, false);
  complete(response([row('SPY', { low: 10 })]));
  await assert.rejects(first, {name:'AbortError'});
  assert.equal((await second).data.rows[0].values.low, 10);
  assert.equal(fetch.mock.callCount(), 1);
});

it('keeps the active hook result stable and ignores a replaced response even if the server ignores abort', async t => {
  let slow!: (result: Response) => void, signal!: AbortSignal;
  const fetch = t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    const { symbols } = params(path);
    if (symbols.includes('AMD')) {
      signal = options.signal!;
      return new Promise<Response>(resolve => { slow = resolve; });
    }
    return response(symbols.map(symbol => row(symbol, { volume: 0 })));
  });
  let result!:ReturnType<typeof usePanelQuotes>;
  let change!:(d?:QuoteDemand)=>void;
  function Probe() {
    const [d, set] = useState<QuoteDemand | undefined>(query(['AMD'], ['volume']));
    change = set;
    result = usePanelQuotes(d);
    return null;
  }
  await render(<Probe/>);
  assert.ok(result.loading);
  await act(async () => change(query(['SPY','QQQ'], ['volume'])));
  assert.equal(signal.aborted, true);
  const stored = result;
  assert.deepEqual(result.data?.rows.map(r=>r.symbol), ['QQQ','SPY']);
  await act(async () => {
    slow(response([row('AMD', { volume: 99 })]));
    change(query(['QQQ','SPY'], ['volume']));
  });
  assert.equal(result, stored);
  assert.equal(fetch.mock.callCount(), 2);
  await act(async () => change());
  assert.equal(result.loading, false);
  assert.equal(result.data, undefined);
});

it('renews a hook after expiration without refetching on every render', async t => {
  t.mock.timers.enable({ apis: ['Date','setTimeout'], now: Date.now() });
  let count = 0;
  t.mock.method(globalThis,'fetch',async () => response([row('JPM', { open: ++count })], 10_000));
  let result!:ReturnType<typeof usePanelQuotes>;
  function Probe() {
    result = usePanelQuotes(query(['JPM'],['open']));
    return null;
  }
  const panel = await render(<Probe/>);
  assert.equal(result.data?.rows[0].values.open, 1);
  await act(async () => t.mock.timers.tick(9_999));
  assert.equal(count, 1);
  await act(async () => t.mock.timers.tick(12));
  assert.equal(result.data?.rows[0].values.open, 2);
  await panel.unmount();
  t.mock.timers.tick(20_000);
  assert.equal(count, 2);
});

it('rejects invalid columns and budgets before contacting the service', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 500 }));
  await assert.rejects(loadPanelQuotes(query(['MSFT'], ['price,volume'])));
  await assert.rejects(loadPanelQuotes(query(['MSFT'], ['industry'])));
  await assert.rejects(loadPanelQuotes(query(Array.from({length:5001},(_,i)=>'X'+i))));
  await assert.rejects(loadPanelQuotes(query(Array.from({length:5000},(_,i)=>'X'+i),Array.from({length:25},(_,i)=>'value'+i))));
  assert.equal(fetch.mock.callCount(), 0);
});

it('sends long indicators only for their own tickers and projects smaller queries from cache or a pending batch', async t => {
  const members = HISTORY_SEARCH.slice(-500).map(s => s.ticker);
  const target = members[0];
  const budget = quoteBudget();
  budget.add(query(members, ['price']));
  budget.add(query([target], ['sma200', 'rsi14']));
  const sent: { symbols: string[]; fields: string[] }[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page);
    return response(page.symbols.map(symbol => row(symbol, Object.fromEntries(page.fields.map(f => [f, 20])))));
  });
  const full = budget.current()!;
  const [a, b] = await Promise.all([loadPanelQuotes(full), loadPanelQuotes(query(members))]);
  assert.equal(sent.length, 6);
  assert.deepEqual(sent.filter(page => page.fields.length > 1), [{
    symbols: [historySymbolFor(target)], fields: ['price','rsi14','sma200'],
  }]);
  assert.equal(a.data.rows.reduce((n, r) => n + Object.keys(r.values).length, 0), 502);
  assert.equal(b.data.rows.length, members.length);
  assert.ok(b.data.rows.every(r => Object.keys(r.values).join() === 'price'));
  await loadPanelQuotes(query(members));
  await loadPanelQuotes(full);
  assert.equal(sent.length, 6);
  const groups = [{ symbols: [target], fields: ['price'] }, { symbols: members, fields: full.fields }];
  await assert.rejects(loadPanelQuotes({ ...full, groups }));
  assert.equal(sent.length, 6);
});

it('does not combine an adjusted close with old columns or accept a delayed older revision', async t => {
  const first = query(['LLY'], ['low']);
  const next = query(['LLY'], ['high']);
  let finish!: (value: Response) => void;
  const calls = t.mock.method(globalThis, 'fetch', async (path: string) => {
    const { fields } = params(path);
    if (fields[0] === 'low') return new Promise<Response>(resolve => { finish = resolve; });
    return response([{ ...row('LLY', { high: 50 }), revision: 1 }]);
  });
  const pending = loadPanelQuotes(first);
  const adjusted = await loadPanelQuotes(next);
  finish(response([row('LLY', { low: 98 })]));
  assert.deepEqual((await pending).missing, ['LLY']);
  assert.deepEqual((await loadPanelQuotes(next)).data, adjusted.data);
  assert.equal(calls.mock.callCount(), 2);
});

it('refreshes a mounted quote on chart adjustment and respects remaining directory validity', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (path.includes('universe=1')) return Response.json({}, { headers: { 'X-Eagle-History-TTL': '1500' } });
    return response([calls++ ? { ...row('COST', { price: 50 }), revision: 2 } : row('COST', { price: 100 })]);
  });
  let active!: ReturnType<typeof usePanelQuotes>;
  function Probe() { active = usePanelQuotes(query(['COST'])); return null; }
  await render(<Probe/>);
  assert.equal(active.data?.rows[0].values.price, 100);
  await act(async () => { observeDailyRevision('COST', 2); });
  assert.equal(active.data?.rows[0].values.price, 50);
  assert.equal(calls, 2);
  const directory = await loadPanelQuotes(query([], [], true));
  assert.ok(directory.expiresAt <= Date.now() + 1500);
});

it('waits for capacity without dropping the tail of a sparse plan or scheduling it twice', async t => {
  const members = HISTORY_SEARCH.slice(500,627).map(s => s.ticker);
  const fields = ['price','open','high','low','volume','sma50','sma200'];
  const budget = quoteBudget();
  for (const [i,symbol] of members.entries()) {
    budget.add(query([symbol], fields.filter((_,bit) => (i + 1) & (1 << bit))));
  }
  const sent = new Set<string>();
  const fetch = t.mock.method(globalThis,'fetch',async (path:string) => {
    const { symbols, fields } = params(path);
    await Promise.resolve();
    return response(symbols.map(symbol => {
      sent.add(symbol);
      return row(symbol,Object.fromEntries(fields.map(field => [field,75])));
    }));
  });
  const a = budget.current()!;
  const [first, other] = await Promise.all([loadPanelQuotes(a),loadPanelQuotes(a)]);
  assert.deepEqual(first.missing,[]);
  assert.deepEqual(other.data,first.data);
  assert.equal(first.data.rows.length,127);
  assert.equal(sent.size,127);
  assert.equal(fetch.mock.callCount(),127);
});
