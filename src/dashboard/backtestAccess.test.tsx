import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { observeDeliveries } from '../monitor/delivery.ts';
import type { Delivery } from '../monitor/catalog.ts';
import { fetchDailyBars, runBacktest } from './backtestHistory.ts';
import { DEFAULT_STRATEGY_COLUMNS, emptyStrategy, type Strategy } from './strategies.ts';
import { StrategiesPanel } from './StrategiesPanel.tsx';

const strategy: Strategy = {
  ...emptyStrategy('study', 'Study', 'AAPL', '2026-01-01T00:00:00Z'),
  entry: [{ left: 'close', op: '>', right: '10' }],
  exit: [{ left: 'close', op: '<', right: '10' }],
};
const bars = [11, 12, 9, 8].map((close, i) => ({
  time: Math.floor(Date.now() / 1000) - (4 - i) * 86400,
  open: close, high: close, low: close, close, volume: 1000,
}));
const original = globalThis.fetch;
let events: Delivery[];
let flush: () => void;
let calls: RequestInit[];
let symbols: (string | null)[];
let answer: () => Response;
beforeEach(t => {
  events = [];
  calls = [];
  symbols = [];
  answer = () => Response.json({ bars });
  globalThis.fetch = async (input, options) => {
    symbols.push(new URL(String(input), 'http://localhost').searchParams.get('symbol'));
    calls.push(options ?? {});
    return answer();
  };
  setAccessTokenProvider(async () => 'current');
  t.mock.method(window, 'setInterval', (callback: () => void) => { flush = callback; return 0; });
  observeDeliveries(async batch => { events.push(...batch); return true; });
});
afterEach(async () => {
  await cleanup();
  observeDeliveries();
  setAccessTokenProvider(null);
  globalThis.fetch = original;
});

test('authenticated history uses chart symbols and reports stock and crypto separately', async () => {
  const result = await runBacktest(strategy, ['AAPL', 'BF-B', 'BTCUSD']);
  assert.ok(typeof result !== 'string');
  assert.deepEqual(result.symbols, ['AAPL', 'BF-B', 'BTCUSD']);
  assert.deepEqual(symbols, ['AAPL', 'BF.B', 'BTC/USD']);
  assert.equal(calls.length, 3);
  for (const options of calls) {
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer current');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
  }
  flush();
  assert.deepEqual(events, [
    { source: 'stocks', panel: 'strategy-results', state: 'ok' },
    { source: 'crypto', panel: 'strategy-results', state: 'ok' },
  ]);
});

test('a later successful instrument does not hide a failure in the same backtest',async()=>{
  answer=()=>calls.length===1 ? new Response(null,{status:503}) : Response.json({bars});
  await runBacktest(strategy,['AAPL','MSFT']);
  flush();
  assert.deepEqual(events,[{source:'stocks',panel:'strategy-results',state:'partial'}]);
});

test('an actual history failure still reaches the API monitor', async () => {
  answer = () => new Response(null, { status: 503 });
  assert.match(String(await runBacktest(strategy, ['AAPL'])), /history service is unavailable/);
  flush();
  assert.deepEqual(events, [{ source: 'stocks', panel: 'strategy-results', state: 'error' }]);
});

test('a storage error while reading the session stops the run before history or monitoring', async () => {
  for (const provider of [
    async () => { throw new Error('Storage unavailable'); },
    () => { throw new Error('Storage unavailable'); },
  ]) {
    setAccessTokenProvider(provider);
    assert.match(String(await runBacktest(strategy, ['AAPL', 'MSFT'])), /session/);
  }
  assert.equal(calls.length, 0);
  flush();
  assert.deepEqual(events, []);
});

test('a network failure after reading the session still reaches the history monitor', async () => {
  answer = () => { throw new TypeError('Failed to fetch'); };
  assert.match(String(await runBacktest(strategy, ['AAPL'])), /history service did not answer/);
  assert.equal(calls.length, 1);
  flush();
  assert.deepEqual(events, [{ source: 'stocks', panel: 'strategy-results', state: 'error' }]);
});

test('a locked session or missing token prevents the entire run without reporting a provider outage', async () => {
  for (const provider of [null, async () => null]) {
    setAccessTokenProvider(provider);
    assert.match(String(await runBacktest(strategy, ['AAPL', 'MSFT'])), /session/);
  }
  assert.equal(calls.length, 0);
  flush();
  assert.deepEqual(events, []);
});

for (const status of [401, 403]) test('access refusal ' + status + ' stops the watchlist without a partial result', async () => {
  answer = () => calls.length === 1 ? Response.json({ bars }) : new Response(null, { status });
  assert.match(String(await runBacktest(strategy, ['AAPL', 'MSFT', 'TSLA'])), /session/);
  assert.equal(calls.length, 2);
  flush();
  assert.deepEqual(events, [{ source: 'stocks', panel: 'strategy-results', state: 'ok' }]);
});

test('a session switch during the response body discards the bars and stops the run', async () => {
  answer = () => {
    const response = Response.json({ bars });
    response.json = async () => {
      setAccessTokenProvider(async () => 'replacement');
      return { bars };
    };
    return response;
  };
  assert.match(String(await fetchDailyBars('AAPL', strategy.window)), /session/);
  assert.match(String(await runBacktest(strategy, ['AAPL', 'MSFT'])), /session/);
  assert.equal(calls.length, 2);
  flush();
  assert.deepEqual(events, []);
});

test('cancellation never starts another request or reports a failed provider', async () => {
  const controller = new AbortController();
  answer = () => { controller.abort(); return Response.json({ bars }); };
  assert.match(String(await runBacktest(strategy, ['AAPL', 'MSFT'], controller.signal)), /cancelled/);
  assert.equal(calls.length, 1);
  flush();
  assert.deepEqual(events, []);
});

test('a folder that could not be saved keeps the typed name until it is saved', async () => {
  let saved = false;
  let rejected = true;
  const opened: (string | null)[] = [];
  const noop = () => {};
  await render(<StrategiesPanel strategies={[]} folders={[]} lists={[]} selected={null}
    onSelect={noop} symbol="AAPL" columns={DEFAULT_STRATEGY_COLUMNS} onColumns={noop}
    folderId={null} onFolder={id => opened.push(id)} treeCollapsed={false} onTreeCollapsed={noop}
    apply={async () => {
      if (rejected) throw new Error('Storage unavailable');
      return saved;
    }} />);
  await click(byLabel('Create folder'));
  const input = byLabel('New folder name') as HTMLInputElement;
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'Swing');
  await dispatch(input, new window.Event('input', { bubbles: true }));
  const create = () => click([...document.querySelectorAll('button')].find(button => button.textContent === 'Create')!);
  await create();
  assert.equal((byLabel('New folder name') as HTMLInputElement).value, 'Swing');
  assert.deepEqual(opened, []);
  rejected = false;
  await create();
  assert.equal((byLabel('New folder name') as HTMLInputElement).value, 'Swing');
  assert.deepEqual(opened, []);
  saved = true;
  await create();
  assert.equal(document.querySelector('[aria-label="New folder name"]'), null);
  assert.equal(opened.length, 1);
});

test('a late run updates only the latest matching strategy of the same session', async () => {
  let update: ((current: Strategy[]) => Strategy[]) | undefined;
  const noop = () => {};
  await render(<StrategiesPanel strategies={[strategy]} folders={[]} lists={[]} selected={null}
    onSelect={noop} symbol="AAPL" columns={DEFAULT_STRATEGY_COLUMNS} onColumns={noop}
    folderId={null} onFolder={noop} treeCollapsed={false} onTreeCollapsed={noop}
    apply={async action => {
      if (action.type === 'update-strategies') update = action.update;
      return true;
    }} />);
  await click(byLabel('Options for Study'));
  await click([...document.querySelectorAll('button')].find(button => button.textContent === 'Run backtest')!);
  assert.ok(update);
  const changed = [{ ...strategy, updated: '2026-02-01T00:00:00Z' }];
  const deleted: Strategy[] = [];
  assert.equal(update(changed), changed);
  assert.equal(update(deleted), deleted);
  const [saved] = update([{ ...strategy, pinned: true }]);
  assert.equal(saved.pinned, true);
  assert.equal(saved.lastRun?.trades, 1);
  setAccessTokenProvider(async () => 'replacement');
  const replacement = [strategy];
  assert.equal(update(replacement), replacement);
});
