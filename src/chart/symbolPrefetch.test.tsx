// Loading the next watchlist tickers ahead: what is asked, in which order, and what is given up.
import '../../test/historyPilotEnv.mjs';
import { byLabel, cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import { configureHistoryCache, historyCacheStats, useChartHistory } from './historyPilot.ts';
import { configurePrefetch, neighbours, prepareSymbol, useChartWants, useSymbolPrefetch } from './symbolPrefetch.ts';
import type { SeriesWant } from './symbolPrefetch.ts';

const LIST = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMD', 'META', 'AMZN', 'GOOGL', 'NFLX', 'PLTR'];
const daily: SeriesWant[] = [{ interval: '1D', bars: 2 }];

function Chart({ symbol, wants = daily }: { symbol: string; wants?: SeriesWant[] }) {
  const { bars, error } = useChartHistory(symbol, wants[0].interval);
  useChartWants(symbol, wants);
  return <p aria-label="Chart">{bars ? `${symbol} ${bars[0].close}` : error ? 'error' : 'loading'}</p>;
}
function List({ selected, symbols = LIST }: { selected: string | null; symbols?: string[] }) {
  useSymbolPrefetch(symbols, selected);
  return null;
}
const Screen = ({ selected, symbols, wants }: { selected: string; symbols?: string[]; wants?: SeriesWant[] }) =>
  <><List selected={selected} symbols={symbols} /><Chart symbol={selected} wants={wants} /></>;

let choose: (symbol: string) => void;
function Terminal() {
  const [selected, setSelected] = useState('AAPL');
  choose = setSelected;
  return <Screen selected={selected} />;
}

const settle = (ms = 0) => act(async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, i ? 0 : ms)); });
/** The close of a ticker's bars is its place in the list, so a chart tells whose bars it draws. */
const closeOf = (symbol: string) => LIST.indexOf(symbol) + 1;

function service({ hold = false } = {}) {
  const calls: string[] = [], aborted: string[] = [], down = new Set<string>();
  const held: { symbol: string; answer: () => void }[] = [];
  mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => new Promise((resolve, reject) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const symbol = params.get('symbol');
    if (!symbol || !url.startsWith('/api/chart-history')) return resolve(Response.json({}));
    calls.push(`${symbol} ${params.get('interval')}${params.has('before') ? ' ' + params.get('priority') : ''}`);
    const close = closeOf(symbol);
    const start = params.has('before') ? 10 : 20;
    const answer = () => down.has(symbol) ? resolve(new Response('{"reason":"alpaca-http-429"}', { status: 502 })) :
      resolve(Response.json({ bars: [0, 1, 2].map(i => ({ time: start + i, open: close, high: close, low: close, close, volume: 1 })),
        ...(params.has('before') ? { coveredUntil: Number(params.get('before')), reachedStart: true } : {}) }, { headers: { 'X-Eagle-History-TTL': '600000' } }));
    init.signal!.addEventListener('abort', () => { aborted.push(symbol); reject(init.signal!.reason); });
    if (hold) held.push({ symbol, answer }); else answer();
  }));
  return { calls, aborted, held, down };
}

afterEach(async () => {
  await cleanup();
  await new Promise(resolve => setTimeout(resolve, 5));
  mock.restoreAll();
  configurePrefetch();
  configureHistoryCache({ reset: true });
});

describe('loading watchlist tickers ahead', () => {
  it('takes the tickers in the direction of travel, nearest first, then the one behind', () => {
    assert.deepEqual(neighbours(LIST, 'NVDA', 1, 3), ['TSLA', 'AMD', 'META', 'MSFT']);
    assert.deepEqual(neighbours(LIST, 'NVDA', -1, 3), ['MSFT', 'AAPL', 'TSLA']);
    assert.deepEqual(neighbours(LIST, 'PLTR', 1, 3), ['NFLX']);
    assert.deepEqual(neighbours(LIST, 'SPY', 1, 3), [], 'a ticker outside the list has no neighbours');
    assert.deepEqual(neighbours(LIST, 'NVDA', 1, 0), []);
  });

  it('draws the next ticker from the cache in the commit that chooses it, with its own candles', async () => {
    const { calls } = service();
    await render(<Terminal />);
    await settle();
    assert.deepEqual(calls, ['AAPL 1D', 'MSFT 1D'], 'the chosen ticker first, then the next one while nobody walks the list');
    for (const symbol of LIST.slice(1, 6)) {
      await act(async () => choose(symbol));
      assert.equal(byLabel('Chart').textContent, `${symbol} ${closeOf(symbol)}`);
      await settle();
    }
    assert.equal(new Set(calls).size, calls.length, 'no series is asked for twice');
  });

  it('asks for every series the charts of the ticker need, older bars at background priority', async () => {
    const { calls } = service();
    await render(<Screen selected="AMZN" wants={[{ interval: '1D', bars: 5 }, { interval: '1h', bars: 1 }]} />);
    await settle(5);
    assert.deepEqual(calls.filter(call => call.startsWith('GOOGL')), ['GOOGL 1D', 'GOOGL 1h', 'GOOGL 1D background']);
  });

  it('gives up what the list moved away from, never the chosen ticker', async () => {
    const { calls, aborted, held } = service({ hold: true });
    configurePrefetch(3);
    await render(<Terminal />);
    await settle();
    assert.deepEqual(calls, ['AAPL 1D', 'MSFT 1D', 'NVDA 1D', 'TSLA 1D']);
    await act(async () => choose('NVDA'));
    await settle();
    assert.deepEqual(aborted, ['AAPL'], 'MSFT is still behind, NVDA is chosen and the others are ahead');
    assert.equal(calls.filter(call => call === 'NVDA 1D').length, 1, 'the chart joins the request already made');
    await act(async () => choose('NFLX'));
    await settle();
    assert.ok(['MSFT', 'NVDA', 'TSLA'].every(symbol => aborted.includes(symbol)) && !aborted.includes('NFLX'));
    assert.ok(calls.includes('NFLX 1D'));
    await act(async () => { for (const { answer } of held) answer(); });
    await settle();
    assert.equal(byLabel('Chart').textContent, `NFLX ${closeOf('NFLX')}`, 'late answers of other tickers never reach the chart');
  });

  it('goes deeper while the list is walked ticker by ticker, and back to one after a jump', async () => {
    const { calls } = service();
    await render(<Terminal />);
    await settle(220);
    await act(async () => choose('MSFT'));
    await settle();
    assert.deepEqual(calls, ['AAPL 1D', 'MSFT 1D', 'NVDA 1D', 'TSLA 1D', 'AMD 1D'], 'three ahead');
    await act(async () => choose('NVDA'));
    await settle();
    assert.deepEqual(calls.slice(5), ['META 1D', 'AMZN 1D', 'GOOGL 1D'], 'five ahead when it is run through');
    await act(async () => choose('PLTR'));
    await settle();
    await act(async () => choose('AAPL'));
    await settle();
    assert.deepEqual(calls.slice(8), ['PLTR 1D', 'NFLX 1D'], 'after a jump, the tickers beside it only');
  });

  it('asks for a ticker when the pointer goes down on it, once', async () => {
    const { calls } = service({ hold: true });
    await render(<Terminal />);
    await settle();
    calls.length = 0;
    prepareSymbol('NFLX', 'AAPL');
    prepareSymbol('BTCUSD', 'AAPL');
    prepareSymbol('AAPL', 'AAPL');
    assert.deepEqual(calls, ['NFLX 1D']);
    await act(async () => choose('NFLX'));
    await settle();
    assert.equal(calls.filter(call => call === 'NFLX 1D').length, 1, 'the chart joins that request');
  });

  it('stops for a while when the service refuses work, without an error on the chart', async () => {
    const { calls, down } = service();
    for (const symbol of LIST.slice(1)) down.add(symbol);
    await render(<Screen selected="AAPL" />);
    await settle();
    assert.ok(calls.length <= 4, 'nothing is retried');
    assert.equal(byLabel('Chart').textContent, 'AAPL 1');
    const asked = calls.length;
    await cleanup();
    await render(<Screen selected="AAPL" symbols={['PLTR', 'AAPL', 'NFLX']} />);
    await settle();
    assert.equal(calls.length, asked);
  });

  it('does nothing in a hidden tab, for a mixed calendar, or without a chart', async () => {
    const { calls } = service();
    const hidden = mock.getter(document, 'hidden', () => true);
    await render(<Screen selected="AAPL" />);
    await settle();
    assert.deepEqual(calls, ['AAPL 1D']);
    hidden.mock.restore();
    await act(async () => { document.dispatchEvent(new window.Event('visibilitychange')); });
    await settle();
    assert.deepEqual(calls, ['AAPL 1D', 'MSFT 1D'], 'and starts once the tab is shown');
    await cleanup();
    await render(<Screen selected="AMZN" symbols={['AMZN', 'BTCUSD']} />);
    await settle();
    assert.ok(!calls.some(call => call.startsWith('BTC')));
    await cleanup();
    await render(<List selected="META" />);
    await settle();
    assert.ok(!calls.includes('GOOGL 1D'));
  });

  it('never holds the cache: tickers loaded ahead leave it like any other', async () => {
    service();
    configureHistoryCache({ maxSeries: 2 });
    await render(<Screen selected="AAPL" />);
    await settle();
    const { series, inUse, keys } = historyCacheStats();
    assert.deepEqual([series, inUse, keys.includes('AAPL|1D')], [2, 1, true]);
  });
});
