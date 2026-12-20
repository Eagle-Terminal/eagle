import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { cleanup, render } from '../../test/render.mjs';
import { HISTORY_SEARCH, historySymbolFor } from '../chart/historyUniverse.ts';
import { dailyRevision, observeDailyRevision } from '../chart/dailyRevision.ts';
import { quoteBudget, quoteParams, type QuoteDemand } from '../eagle/quoteSpec.ts';
import { loadPanelQuotes } from '../chart/sharedQuotes.ts';
import { usePanelQuotes } from './usePanelQuotes.ts';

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

it('respects TTL in milliseconds, backs off on errors and renews a zero TTL before returning data', async t => {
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
  const renewed = await loadPanelQuotes(demand);
  assert.equal(renewed.data.rows[0].values.high, 4);
  assert.equal(renewed.expiresAt, Date.now() + 4_000);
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
  await Promise.resolve(); // let the shared page leave the queue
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
  await Promise.resolve(); // the earlier revision must already be in flight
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

// Separate the daily cache from the tests above, including under mocked timers.
function quoteResponse(page: ReturnType<typeof params>, omit = '', ttl = 3_600_000, retry = 900_000) {
  const values = Object.fromEntries(page.fields.map(f => [f, f === 'price' ? 100 : 55]));
  const rows = page.symbols.filter(s => s !== omit).map(s => ({ ...row(s, values), revision: dailyRevision(s) }));
  return Response.json({ rows }, {
    headers: { 'X-Eagle-History-TTL': String(ttl), 'X-Eagle-History-Retry': String(retry) },
  });
}

it('coalesces a native watchlist with a later worker scan per symbol, including aliases and private columns', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030,0,1) });
  const members = HISTORY_SEARCH.map(s => s.ticker);
  const pages: ReturnType<typeof params>[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    pages.push(page);
    return quoteResponse(page);
  });
  const list = loadPanelQuotes(query(members, ['price','volume']));
  assert.equal(pages.length, 0);
  const worker = loadPanelQuotes(query(members, ['price','sma50','sma200','rsi14']));
  const [a,b] = await Promise.all([list,worker]);
  assert.equal(pages.length, Math.ceil(members.length/100));
  assert.equal(new Set(pages.flatMap(p => p.symbols)).size, members.length);
  assert.ok(pages.every(p => p.fields.join() === 'price,rsi14,sma200,sma50,volume'));
  assert.equal(a.data.rows.length, members.length);
  assert.equal(b.data.rows.length, members.length);
  assert.ok(a.data.rows.every(r => Object.keys(r.values).join() === 'price,volume'));
  assert.ok(b.data.rows.every(r => Object.keys(r.values).join() === 'price,rsi14,sma200,sma50'));
});

it('limits long studies to the overlap and drops a cancelled upgrade before dispatch', async t => {
  t.mock.timers.enable({ apis:['Date'], now:Date.UTC(2030,0,2) });
  const sent: ReturnType<typeof params>[] = [];
  t.mock.method(globalThis,'fetch',async (path:string) => {
    const page = params(path);
    sent.push(page);
    return quoteResponse(page);
  });
  const one = loadPanelQuotes(query(['AAPL','MSFT','NVDA']));
  const two = loadPanelQuotes(query(['AAPL','TSLA'], ['price','rsi14']));
  const controller = new AbortController();
  const three = loadPanelQuotes(query(['MSFT','AMD'], ['sma200']), { signal:controller.signal });
  controller.abort();
  await assert.rejects(three, { name:'AbortError' });
  assert.deepEqual((await one).missing, []);
  assert.deepEqual((await two).missing, []);
  assert.deepEqual(sent, [
    { symbols:['NVDA','MSFT'], fields:['price'] },
    { symbols:['AAPL','TSLA'], fields:['price','rsi14'] },
  ]);
});

it('adds only missing columns after dispatch and widens queued pages before starting them', async t => {
  t.mock.timers.enable({ apis:['Date'], now:Date.UTC(2030,0,3) });
  const members = HISTORY_SEARCH.slice(300,705).map(s => s.ticker);
  const sent: ReturnType<typeof params>[] = [];
  const first = Promise.withResolvers<void>();
  t.mock.method(globalThis,'fetch',async (path:string) => {
    const page = params(path);
    sent.push(page);
    if (page.fields.join()==='price') await first.promise;
    return quoteResponse(page);
  });
  const list = loadPanelQuotes(query(members));
  await Promise.resolve();
  assert.equal(sent.length, 3);
  const worker = loadPanelQuotes(query(members,['price','sma50','sma200','rsi14']));
  first.resolve();
  const [a,b] = await Promise.all([list,worker]);
  assert.equal(a.data.rows.length,405);
  assert.equal(b.data.rows.length,405);
  assert.ok(b.data.rows.every(r=>r.values.price===100 && r.values.rsi14===55));
  assert.equal(sent.filter(p=>p.fields.join()==='rsi14,sma200,sma50').length,3);
  assert.equal(sent.filter(p=>p.fields.length===4).flatMap(p=>p.symbols).length,105);
  const cells = sent.flatMap(p=>p.symbols.flatMap(s=>p.fields.map(f=>s+'/'+f)));
  assert.equal(cells.length,405*4);
  assert.equal(new Set(cells).size,cells.length);
});

it('honours the separate retry interval for a missing ticker and keeps its successful peers until session TTL', async t => {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:Date.UTC(2030,0,4) });
  const started=Date.now();
  const sent: string[][] = [];
  t.mock.method(globalThis,'fetch',async (path:string) => {
    const page = params(path);
    sent.push(page.symbols);
    return quoteResponse(page,sent.length<3?'IRDM':'',3_600_000,2_000_000);
  });
  const demand=query(['IRDM','SPY','MSFT'],['price','rsi14']);
  let active!: ReturnType<typeof usePanelQuotes>;
  function Probe() { active=usePanelQuotes(demand); return null; }
  await render(<Probe/>);
  assert.deepEqual(active.missing,['IRDM']);
  assert.equal((await loadPanelQuotes(query(['IRDM']))).expiresAt,started+900_000);
  await act(async()=>t.mock.timers.tick(899_999));
  assert.equal(sent.length,1);
  await act(async()=>t.mock.timers.tick(20));
  assert.deepEqual(active.missing,['IRDM']);
  await act(async()=>active.retry());
  assert.deepEqual(active.missing,[]);
  assert.deepEqual(sent,[['IRDM','MSFT','SPY'],['IRDM'],['IRDM']]);
  assert.equal((await loadPanelQuotes(demand)).expiresAt,started+3_600_000);
});

it('keeps partial successes across failed extensions, respects session TTL and never mixes sessions', async t => {
  t.mock.timers.enable({ apis:['Date'], now:Date.UTC(2030,0,5) });
  const sent: string[][]=[];
  t.mock.method(globalThis,'fetch',async (path:string) => {
    const page=params(path);
    sent.push(page.fields);
    if (sent.length===2) return quoteResponse(page,'MSFT',1000,1000);
    if (sent.length===3) return response([{...row('MSFT',{rsi14:55}),asOf:'2025-03-11'}]);
    if (sent.length===4) return response([{...row('MSFT'),asOf:'2025-03-11'}]);
    return quoteResponse(page);
  });
  const price=query(['MSFT']), extra=query(['MSFT'],['price','rsi14']);
  await loadPanelQuotes(price);
  const first=await loadPanelQuotes(extra);
  assert.deepEqual(first.missing,['MSFT']);
  assert.equal(first.expiresAt,Date.now()+1000);
  assert.equal((await loadPanelQuotes(price)).data.rows[0].values.price,100);
  await loadPanelQuotes(extra);
  assert.equal(sent.length,2);
  t.mock.timers.tick(1001);
  assert.deepEqual((await loadPanelQuotes(extra)).missing,['MSFT']);
  assert.deepEqual((await loadPanelQuotes(extra)).data.rows,[{...row('MSFT',{price:42,rsi14:55}),asOf:'2025-03-11'}]);
  assert.deepEqual(sent,[['price'],['rsi14'],['rsi14'],['price']]);
});

it('keeps a missing market on its own retry calendar and shares a successful manual recovery across hooks', async t => {
  t.mock.timers.enable({ apis: ['Date','setTimeout'], now: Date.UTC(2030,0,6) });
  const sent: ReturnType<typeof params>[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page);
    return quoteResponse(page, sent.length === 1 ? 'BTC/USD' : '', sent.length === 1 ? 1000 : 60_000, 30_000);
  });
  let list!: ReturnType<typeof usePanelQuotes>, builder!: ReturnType<typeof usePanelQuotes>;
  function Probe() {
    list = usePanelQuotes(query(['BTCUSD','AAPL']));
    builder = usePanelQuotes(query(['BTCUSD','AAPL'], ['price','rsi14']));
    return null;
  }
  await render(<Probe/>);
  assert.deepEqual(builder.missing, ['BTCUSD']);
  await act(async () => t.mock.timers.tick(1010));
  assert.deepEqual(sent.map(page => page.symbols), [['AAPL','BTC/USD'],['AAPL']]);
  assert.deepEqual(list.missing, ['BTCUSD']);
  await act(async () => list.retry());
  assert.deepEqual(list.missing, []);
  assert.deepEqual(builder.missing, []);
  assert.deepEqual(builder.data?.rows[1].values, { price:100, rsi14:55 });
  assert.deepEqual(sent.slice(2), [
    { symbols:['BTC/USD'], fields:['price'] },
    { symbols:['BTC/USD'], fields:['rsi14'] },
  ]);
});

it('invalidates a negative cache entry when a daily adjustment arrives', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030,0,7) });
  const sent: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page.symbols);
    return quoteResponse(page, sent.length === 1 ? 'IRDM' : '');
  });
  let active!: ReturnType<typeof usePanelQuotes>;
  function Probe() { active = usePanelQuotes(query(['IRDM','SPY'])); return null; }
  await render(<Probe/>);
  assert.deepEqual(active.missing, ['IRDM']);
  await act(async () => { observeDailyRevision('IRDM', 1); });
  assert.deepEqual(sent, [['IRDM','SPY'],['IRDM']]);
  assert.deepEqual(active.missing, []);
  assert.equal(active.data?.rows[0].revision, 1);
});

it('splits a cross-panel union above the column limit without requesting or exposing duplicates', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030,0,8) });
  const fields = Array.from({length: 33}, (_, i) => 'value' + i);
  const sent: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page.fields);
    return quoteResponse(page);
  });
  const sets = [fields.slice(0,30),fields.slice(25),fields.slice(31)];
  const results = await Promise.all(sets.map(cols => loadPanelQuotes(query(['AAPL'], cols))));
  assert.equal(sent.length, 2);
  assert.ok(sent.every(page => page.length <= 32));
  assert.deepEqual(sent.flat().sort(), fields.sort());
  for (const [i, result] of results.entries()) {
    assert.deepEqual(Object.keys(result.data.rows[0].values).sort(), sets[i].sort());
  }
});

it('rechecks just the first 100 rows when a page expires as the next session starts', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2031, 0, 1) });
  const members = HISTORY_SEARCH.slice(100, 201).map(s => s.ticker);
  const pages: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const { symbols } = params(path);
    pages.push(symbols);
    const old = pages.length === 1;
    return response(symbols.map(symbol => ({
      ...row(symbol), asOf: old ? '2026-12-04' : '2026-12-07', revision: dailyRevision(symbol),
    })), old ? 0 : 60_000);
  });
  const [watchlist, builder] = await Promise.all([loadPanelQuotes(query(members)), loadPanelQuotes(query(members))]);
  assert.deepEqual(pages.map(page => page.length), [100, 1, 100]);
  assert.deepEqual(pages[0], pages[2]);
  assert.deepEqual(watchlist.data, builder.data);
  assert.equal(watchlist.data.rows.length, members.length);
  assert.ok(watchlist.data.rows.every(r => r.asOf === '2026-12-07'));
});

it('bounds retries for an always-expired page and retains the other market', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2031, 0, 2) });
  const sent: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page.symbols);
    return quoteResponse(page, '', page.symbols.includes('AAPL') ? 0 : 60_000);
  });
  const demand = query(['AAPL', 'BTCUSD'], ['price', 'open']);
  demand.groups = [{ symbols: ['AAPL'], fields: ['price'] }, { symbols: ['BTCUSD'], fields: ['open'] }];
  let active!: ReturnType<typeof usePanelQuotes>;
  function Probe() { active = usePanelQuotes(demand); return null; }
  await render(<Probe/>);
  assert.deepEqual(active.data?.rows.map(r => r.symbol), ['BTCUSD']);
  assert.deepEqual(active.missing, ['AAPL']);
  assert.deepEqual(sent, [['AAPL'], ['BTC/USD'], ['AAPL']]);
  await act(async () => t.mock.timers.tick(29_999));
  assert.equal(sent.length, 3);
});

it('replans expired cached rows while another page is in flight without losing successful fields', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2031, 0, 3) });
  const sent: string[][] = [];
  const gate = Promise.withResolvers<void>();
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page.symbols);
    if (page.symbols.includes('QQQ')) await gate.promise;
    return quoteResponse(page, '', sent.length === 1 ? 1_000 : 60_000);
  });
  await loadPanelQuotes(query(['AAPL']));
  const pending = loadPanelQuotes(query(['AAPL', 'QQQ']));
  await Promise.resolve();
  t.mock.timers.tick(1_001);
  gate.resolve();
  const result = await pending;
  assert.deepEqual(sent, [['AAPL'], ['QQQ'], ['AAPL']]);
  assert.equal(result.data.rows.length, 2);
  assert.equal(result.expiresAt, Date.now() + 60_000);
});

it('removes expired peers during an ongoing revision without cancelling its pending request', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2031, 0, 4) });
  const sent: string[][] = [];
  const gate = Promise.withResolvers<void>();
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const page = params(path);
    sent.push(page.symbols);
    if (sent.length === 2) await gate.promise;
    return quoteResponse(page, '', sent.length === 1 ? 1_000 : 60_000);
  });
  let active!: ReturnType<typeof usePanelQuotes>;
  function Probe() { active = usePanelQuotes(query(['qqq', 'AAPL'])); return null; }
  await render(<Probe/>);
  assert.equal(active.data?.rows.length, 2);
  await act(async () => { observeDailyRevision('QQQ', 11); });
  assert.equal(active.loading, true);
  assert.deepEqual(active.data?.rows.map(r => r.symbol), ['AAPL']);
  await act(async () => t.mock.timers.tick(1_001));
  assert.deepEqual(active.data?.rows, []);
  await act(async () => gate.resolve());
  assert.deepEqual(sent, [['AAPL', 'QQQ'], ['QQQ'], ['AAPL']]);
  assert.equal(active.loading, false);
  assert.deepEqual(active.data?.rows.map(r => r.symbol), ['AAPL', 'qqq']);
  assert.equal(active.data?.rows[1].revision, 11);
});
