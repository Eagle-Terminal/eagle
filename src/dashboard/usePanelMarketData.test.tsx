import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { act, useState } from 'react';
import { observeDeliveries } from '../monitor/delivery.ts';
import type { Delivery } from '../monitor/catalog.ts';
import { usePanelQuotes } from '../builder/usePanelQuotes.ts';
import { configureHistoryCache } from '../chart/historyPilot.ts';
import { observeDailyRevision } from '../chart/dailyRevision.ts';
import { projectBatchMetrics } from '../eagle/batchMetrics.ts';
import type { DashboardPanel } from '../workspace.ts';
import { DEFAULT_MARKET, watchFormulaValue, watchSelection, type MarketData } from './marketData.ts';
import { applyPanelPrices } from './panelMarketData.ts';
import { usePanelMarketData, useWatchPrices } from './usePanelMarketData.ts';
import { useWatchlistMarket } from './useWatchlistMarket.ts';
import { applyWatchQuotes, pricePlan } from './watchPricePlan.ts';

afterEach(async () => { await cleanup(); configureHistoryCache({ reset: true }); });

const panels: DashboardPanel[] = [{ id: 'list', kind: 'watchlist', x: 0, y: 0, w: 6, h: 8 }];
const today = '2026-12-10';
const list = (symbols: string[], formula = 'PRICE'): MarketData => ({
  ...DEFAULT_MARKET, listId: 'desk', lists: [{ id: 'desk', name: 'Desk', folderId: null, symbols,
    columns: [{ id: 'Ticker' }, { id: 'custom:Formula:one', formula }] }],
});
const bars = Array.from({ length: 750 }, (_, i) => {
  const close = 80 + Math.sin(i / 3) * 2 + i / 20;
  return { time: Date.UTC(2026, 11, 10 - 749 + i) / 1000, close, high: close + 2, low: close - 1, open: close, volume: i + 1 };
});

function fixture(t: TestContext, missing = new Set<string>(), hold?: Promise<void>) {
  const requests: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const params = new URL(input, 'https://local.test').searchParams;
    requests.push(params);
    await hold;
    const symbol = params.get('symbol');
    const headers = { 'X-Eagle-History-TTL': '60000' };
    if (symbol) return Response.json({ bars, complete: !missing.has(symbol), reachedStart: true }, { headers });
    const symbols = params.get('symbols')!.split(',');
    const fields = params.get('fields')!.split(',');
    const rows = symbols.filter(s => !missing.has(s)).map(symbol => ({
      symbol, asOf: today, values: projectBatchMetrics({ bars, symbol }, fields),
    }));
    return Response.json({ rows }, { headers });
  });
  return requests;
}

test('monitor waits for visible watchlist data and separates missing stocks from delivered crypto', async t => {
  const submitted: Delivery[] = [];
  let flush!: () => Promise<void>;
  const timer = window.setInterval;
  try {
    window.setInterval = ((send: typeof flush) => { flush = send; return 0; }) as typeof window.setInterval;
    observeDeliveries(async batch => { submitted.push(...batch); return true; });
  } finally { window.setInterval = timer; }
  t.after(() => observeDeliveries());
  const gate = Promise.withResolvers<void>();
  // The quote cache is shared across mounts. Use symbols distinct from the retry case.
  const saved = list(['KO','PEP','BTCUSD']);
  fixture(t, new Set(['PEP']), gate.promise);
  let expand!: () => void;
  function Probe() {
    const [open, setOpen] = useState(false);
    expand = () => setOpen(true);
    usePanelMarketData(saved, panels, today, open ? panels : []);
    return null;
  }
  await render(<Probe/>);
  await flush();
  assert.equal(submitted.length,0);
  await act(async () => gate.resolve());
  await flush();
  assert.equal(submitted.length,0);
  await act(async () => expand());
  await flush();
  assert.deepEqual(submitted,[
    {source:'stocks',panel:'watchlist',state:'partial'},
    {source:'crypto',panel:'watchlist',state:'ok'},
  ]);
});

test('a received Watchlist row with a null quote stays partial without removing its date',async t=>{
  const submitted:Delivery[]=[];
  let flush!:()=>Promise<void>;
  const timer=window.setInterval;
  try {
    window.setInterval=((fn:typeof flush)=>{flush=fn;return 0;}) as typeof window.setInterval;
    observeDeliveries(async batch=>{submitted.push(...batch);return true;});
  } finally { window.setInterval=timer; }
  t.after(()=>observeDeliveries());
  const saved=list(['VZ']);
  t.mock.method(globalThis,'fetch',async(input:string)=>{
    const fields=new URL(input,'https://local.test').searchParams.get('fields')!.split(',');
    return Response.json({rows:[{symbol:'VZ',asOf:today,values:Object.fromEntries(fields.map(key=>[key,null]))}]},
      {headers:{'X-Eagle-History-TTL':'60000'}});
  });
  let date:string|undefined;
  function Probe(){
    date=usePanelMarketData(saved,panels,today).history.quoteDates.VZ;
    return null;
  }
  await render(<Probe/>);
  await flush();
  assert.equal(date,today);
  assert.deepEqual(submitted,[{source:'stocks',panel:'watchlist',state:'partial'}]);
});

test('the Watchlist, an active screen and a Builder projection share quotes, missing rows and manual retries', async t => {
  const gate = Promise.withResolvers<void>();
  const missing = new Set(['IRDM']);
  const calls = fixture(t, missing, gate.promise);
  const symbols = ['AAPL', 'IRDM', 'BF-B'];
  const saved = list(symbols, 'RATIO');
  saved.customWatchMetrics = { RATIO: 'SMA50 / MA200' };
  saved.lists[0].columns![1].booleanFormula = 'RSI > 30';
  saved.lists[0].screen = { condition: 'PRICE > 100' };
  saved.watchMetrics = { 'BF-B': { PRICE: 99 } };
  let result!: ReturnType<typeof usePanelMarketData>, builder!: ReturnType<typeof usePanelQuotes>;
  function Probe() {
    result = usePanelMarketData(saved, panels, today);
    builder = usePanelQuotes({ symbols, fields: ['price', 'sma50', 'sma200', 'rsi14'], directory: false });
    return null;
  }
  await render(<Probe/>);
  assert.equal(result.history.loading, true);
  assert.equal(result.history.error, false);
  await act(async () => gate.resolve());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].get('symbols'), 'AAPL,BF.B,IRDM');
  assert.equal(calls[0].get('fields'), 'price,rsi14,sma200,sma50');
  assert.deepEqual(builder.missing, ['IRDM']);
  assert.deepEqual(result.history.failedSymbols, ['IRDM']);
  assert.equal(result.history.loading, false);
  assert.equal(result.history.error, true);
  assert.deepEqual(result.history.quoteDates, { AAPL: today, 'BF.B': today });
  assert.deepEqual(result.history.bars, {});
  assert.equal(result.watchMarket.priceBars, undefined);
  assert.equal(result.watchMarket.priceHistory, undefined);
  assert.equal(result.watchMarket.watchMetrics?.['BF-B'].PRICE, 99);
  assert.equal(result.watchMarket.watchMetrics?.IRDM, undefined);
  assert.equal(typeof watchFormulaValue(result.watchMarket, 'AAPL', 'RATIO'), 'number');
  assert.deepEqual(watchSelection(result.watchMarket, { kind: 'list', id: 'desk' }),
    { symbols: ['AAPL'], excluded: 1, unresolved: 1 });
  missing.clear();
  await act(async () => result.history.retry());
  assert.deepEqual(calls.map(call => call.get('symbols')), ['AAPL,BF.B,IRDM', 'IRDM']);
  assert.equal(result.history.error, false);
  assert.equal(result.history.loading, false);
  assert.equal(result.watchMarket.watchMetrics?.IRDM.PRICE, bars.at(-1)!.close);
  assert.deepEqual(saved.watchMetrics, { 'BF-B': { PRICE: 99 } });
});

test('overlapping panels use one real series and keep incomplete closes out of the Watchlist', async t => {
  const calls = fixture(t, new Set(['MSFT']));
  const saved = list(['MSFT', 'NVDA']);
  saved.symbol = 'MSFT';
  saved.watchMetrics = { MSFT: { EPS: 12 } };
  const mixed: DashboardPanel[] = [...panels, { id: 'size', kind: 'position-size-calculator', x: 6, y: 0, w: 6, h: 8 }];
  let result!: ReturnType<typeof usePanelMarketData>;
  function Probe() { result = usePanelMarketData(saved, mixed, today); return null; }
  await render(<Probe/>);
  assert.deepEqual(calls.map(call => call.get('symbol') ?? call.get('symbols')).sort(), ['MSFT', 'NVDA']);
  assert.equal(calls.find(call => call.has('symbols'))?.get('symbols'), 'NVDA');
  assert.equal(result.history.loading, false);
  assert.deepEqual(result.history.incompleteSymbols, ['MSFT']);
  assert.deepEqual(result.history.failedSymbols, ['MSFT']);
  assert.deepEqual(result.history.bars.MSFT, bars);
  assert.equal(result.market.priceBars?.MSFT.daily?.length, bars.length);
  assert.equal(result.market.watchMetrics?.MSFT.PRICE, undefined);
  assert.equal(watchFormulaValue(result.watchMarket, 'MSFT', 'PRICE'), undefined);
  assert.equal(watchFormulaValue(result.watchMarket, 'MSFT', 'RSI14'), undefined);
  assert.equal(watchFormulaValue(result.watchMarket, 'MSFT', 'EPS'), 12);
  assert.equal(watchFormulaValue(result.watchMarket, 'NVDA', 'PRICE'), bars.at(-1)!.close);
});

test('a preview resolves nested active filters without loading table columns or inactive lists', async t => {
  const calls = fixture(t);
  const saved = list([], 'EMA99');
  saved.lists[0].screen = { source: { kind: 'list', id: 'source' }, rules: [
    { field: 'metric:PRICE', operator: '>', mode: 'metric', value: 'metric:MA200' },
    { field: 'metric:PRICE', operator: '>', mode: 'code', value: 'VALUE > 100' },
  ] };
  saved.lists.push({ id: 'source', name: 'Source', folderId: null, symbols: ['TSLA'],
    screen: { condition: 'CLOSE > 100' } },
    { id: 'other', name: 'Other', folderId: null, symbols: ['GOOGL'], screen: { condition: 'PRICE > 50' } });
  saved.screener = { kind: 'list', id: 'desk', direction: 'up' };
  let market!: MarketData;
  function Probe() { market = useWatchlistMarket(saved, 'preview'); return null; }
  await render(<Probe/>);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].get('symbols'), 'TSLA');
  assert.equal(calls[0].get('fields'), 'changePct,price,sma200');
  assert.deepEqual(watchSelection(market, saved.screener), watchSelection(applyPanelPrices(saved, ['TSLA'], { TSLA: bars }), saved.screener));
  assert.equal(market.priceBars, undefined);
});

test('incompatible studies and imported histories keep their original bars, historical lists request nothing', async t => {
  const calls = fixture(t);
  const saved = list(['NFLX'], 'EMA99');
  const past = { ...saved, watchDate: '2000-01-01' };
  let result!: ReturnType<typeof usePanelMarketData>;
  function Probe() {
    result = usePanelMarketData(saved, panels, today);
    usePanelMarketData(past, panels, today);
    useWatchlistMarket(past, 'preview');
    return null;
  }
  await render(<Probe/>);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].get('symbol'), 'NFLX');
  assert.equal(typeof watchFormulaValue(result.watchMarket, 'NFLX', 'EMA99'), 'number');
  const imported = list(['AAPL', 'MSFT']);
  imported.priceHistory = { MSFT: { '2025-01-01': 80 } };
  assert.deepEqual(pricePlan(imported, imported.lists[0].symbols, [], 'dashboard').canonical, ['MSFT']);
  imported.lists[0].screen = { rules: [{ field: 'indicator:rsi', mode: 'value', operator: '>', value: '50' }] };
  assert.equal(pricePlan(imported, ['AAPL'], [], 'dashboard').demand, undefined);
  const custom = { ...list(['MSFT'], 'RSI + RSI14'), customWatchMetrics: { RSI14: 'PRICE * 2' } };
  assert.equal(pricePlan(custom, ['MSFT'], [], 'dashboard').demand, undefined);
});

test('a Metric preview with literal arrays reuses projections and keeps results stable', async t => {
  const calls = fixture(t);
  const saved = list(['QQQ']);
  const values: MarketData[] = [];
  let redraw!: () => void;
  function Probe() {
    const [, set] = useState(0);
    redraw = () => set(value => value + 1);
    const result = useWatchPrices(saved, ['QQQ'], [], ['PRICE', 'MA200', 'SMA50 / MA200']);
    if (!result.history.loading) values.push(result.watchMarket);
    return null;
  }
  await render(<Probe/>);
  await act(async () => redraw());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].get('fields'), 'price,sma200,sma50');
  assert.equal(values.length, 2);
  assert.equal(values[0], values[1]);
  assert.equal(values[0].watchMetrics?.QQQ.PRICE, bars.at(-1)!.close);
});

test('native price aliases preserve formula values across the series and scalar paths', () => {
  const names = ['PRICE', 'CLOSE', 'OPEN', 'LOW', 'HIGH', 'VOLUME', 'PREVIOUS_CLOSE', 'PCT_D', 'CHANGE', 'PCT_WTD',
    'MA20', 'SMA20', 'SMA50', 'MA50', 'MA200', 'SMA200', 'EMA20', 'RSI14', 'RSI', 'ATR', 'ADR'];
  const saved = list(['SPY']);
  const plan = pricePlan(saved, ['SPY'], [], names);
  const projected = projectBatchMetrics({ symbol: 'SPY', bars }, plan.demand!.fields);
  const market = applyWatchQuotes(saved, plan.fields, { rows: [{ symbol: 'SPY', asOf: today, values: projected }] });
  const original = applyPanelPrices(saved, ['SPY'], { SPY: bars });
  for (const name of names) {
    const actual = watchFormulaValue(market, 'SPY', name);
    const expected = watchFormulaValue(original, 'SPY', name);
    assert.ok(typeof actual === 'number' && typeof expected === 'number' && Math.abs(actual - expected) < 1e-9,
      name + ': ' + actual + ' vs ' + expected);
  }
});

test('keeps expired bars for charts, excludes old prices from a screen through a 502, and retries just that symbol', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2032, 0, 1) });
  const calls: string[] = [];
  const waiting = Promise.withResolvers<Response>();
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const symbol = new URL(input, 'https://local.test').searchParams.get('symbol')!;
    calls.push(symbol);
    if (symbol === 'AAPL' && calls.length === 3) return waiting.promise;
    const ttl = symbol === 'AAPL' && calls.length < 3 ? 1000 : 60_000;
    return Response.json({ bars, complete: true, reachedStart: true },
      { headers: { 'X-Eagle-History-TTL': String(ttl) } });
  });
  const saved = list(['AAPL', 'MSFT'], 'EMA99');
  saved.lists[0].screen = { condition: 'PRICE > 100' };
  let result!: ReturnType<typeof usePanelMarketData>;
  const prices = () => watchSelection(result.watchMarket, { kind: 'list', id: 'desk' });
  function Probe() { result = usePanelMarketData(saved, panels, today); return null; }
  await render(<Probe/>);
  assert.deepEqual(prices().symbols, ['AAPL', 'MSFT']);
  await act(async () => t.mock.timers.tick(1001));
  assert.deepEqual(prices(), { symbols: ['MSFT'], excluded: 0, unresolved: 1 });
  assert.equal(result.history.bars.AAPL?.length, 750);
  await act(async () => waiting.resolve(new Response(null, { status: 502 })));
  assert.equal(result.history.error, true);
  assert.deepEqual(result.history.failedSymbols, ['AAPL']);
  assert.deepEqual(result.history.incompleteSymbols, ['AAPL']);
  assert.equal(watchFormulaValue(result.watchMarket, 'AAPL', 'PRICE'), undefined);
  assert.equal(result.market.priceBars?.AAPL.daily?.length, 750);
  assert.deepEqual(prices(), { symbols: ['MSFT'], excluded: 0, unresolved: 1 });
  await act(async () => result.history.retry());
  assert.deepEqual(prices().symbols, ['AAPL', 'MSFT']);
  assert.equal(result.history.error, false);
  assert.deepEqual(calls, ['AAPL', 'MSFT', 'AAPL', 'AAPL']);
});

test('excludes a revised price immediately, keeps valid peers and recomputes the filter after renewal', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2032, 0, 2) });
  const updated = Promise.withResolvers<Response>();
  const calls: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const symbols = new URL(input, 'https://local.test').searchParams.get('symbols')!.split(',');
    calls.push(symbols);
    if (calls.length > 1) return updated.promise;
    return Response.json({ rows: symbols.map(symbol => ({ symbol, asOf: today, values: { price: 119 } })) },
      { headers: { 'X-Eagle-History-TTL': '60000' } });
  });
  const saved = list(['AAPL', 'MSFT']);
  saved.lists[0].screen = { condition: 'PRICE > 100' };
  let result!: ReturnType<typeof usePanelMarketData>;
  const prices = () => watchSelection(result.watchMarket, { kind: 'list', id: 'desk' });
  function Probe() { result = usePanelMarketData(saved, panels, today); return null; }
  await render(<Probe/>);
  assert.deepEqual(prices().symbols, ['AAPL', 'MSFT']);
  await act(async () => { observeDailyRevision('AAPL', 1); });
  assert.equal(result.history.loading, true);
  assert.deepEqual(result.history.quoteDates, { MSFT: today });
  assert.deepEqual(prices(), { symbols: ['MSFT'], excluded: 0, unresolved: 1 });
  await act(async () => updated.resolve(Response.json({
    rows: [{ symbol: 'AAPL', revision: 1, asOf: today, values: { price: 59 } }],
  }, { headers: { 'X-Eagle-History-TTL': '60000' } })));
  assert.equal(result.history.loading, false);
  assert.deepEqual(prices(), { symbols: ['MSFT'], excluded: 1, unresolved: 0 });
  assert.deepEqual(calls, [['AAPL', 'MSFT'], ['AAPL']]);
});
