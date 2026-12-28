import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { TestContext } from 'node:test';
import { act, useState } from 'react';
import { configureHistoryCache, coversStudyWindow, historyCacheStats, historyIntervalsFor, historySearch, historySymbolFor, mergeSegment, planHistory, useChartHistory, useChartRange, useHistorySeries, useStoredRanges } from './historyPilot.ts';
import { HISTORY_PILOT_SYMBOLS, HISTORY_SYMBOLS } from './historyUniverse.ts';
import type { HistoryNeed } from './chartView.ts';
import type { HistoryInterval, HistorySymbol } from './historyPilot.ts';

const bar = { time: 1, open: 10, high: 11, low: 9, close: 10.5, volume: 100 };
// The pilot assets, the only ones with 1h bars: every chart below may switch to any of them.
const SWITCHES: readonly HistorySymbol[] = HISTORY_PILOT_SYMBOLS;

function Chart({ name, symbol: initial, interval }: { name: string; symbol: HistorySymbol; interval: HistoryInterval }) {
  const [symbol, setSymbol] = useState(initial);
  const history = useChartHistory(symbol, interval);
  return <div>
    <p aria-label={name}>
      {history.bars ? `${history.bars.length} ${symbol} bars` : history.error ? 'Could not load historical bars' : 'Loading'}
    </p>
    {history.error && <button type="button" aria-label={'Retry ' + name} onClick={history.retry}>Retry</button>}
    {SWITCHES.map(ticker => <button key={ticker} type="button" aria-label={`${name} ${ticker}`} onClick={() => setSymbol(ticker)} />)}
  </div>;
}

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); });

/** Stand-in for /api/chart-history: as many bars as the symbol has letters; fails for the series listed in `down`. */
function service() {
  const calls: string[] = [];
  const down = new Set<string>();
  mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const symbol = params.get('symbol')!;
    const key = `${symbol} ${params.get('interval')}`;
    calls.push(key);
    if (down.has(key) || down.has('*')) return new Response('{"error":"Chart history unavailable"}', { status: 502 });
    const bars = Array.from({ length: symbol.length }, (_, i) => ({ ...bar, time: i + 1 }));
    return new Response(JSON.stringify({ symbol, bars }), { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
  });
  return { calls, down };
}

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  mock.timers.reset();
  configureHistoryCache({ reset: true });
});

describe('chart history', () => {
  it('retains the bars of an incomplete session but reports it separately until renewal', async () => {
    const requests: string[] = [];
    let complete = false;
    mock.method(globalThis, 'fetch', async (url: string) => {
      const symbol = new URL(url, 'http://localhost').searchParams.get('symbol')!;
      requests.push(symbol);
      return Response.json({ bars: [bar], complete: symbol === 'MSFT' || complete },
        { headers: { 'X-Eagle-History-TTL': '900000' } });
    });
    function Series() {
      const result = useHistorySeries(['AAPL', 'MSFT'], '1D');
      return <button aria-label="renew" onClick={result.retry}>
        {[result.bars.AAPL?.length, result.failedSymbols.length, ...result.incompleteSymbols].join('/')}
      </button>;
    }
    await render(<Series />);
    await settle();
    assert.equal(byLabel('renew').textContent, '1/0/AAPL');
    complete = true;
    await click(byLabel('renew'));
    await settle();
    assert.equal(byLabel('renew').textContent, '1/0');
    assert.deepEqual(requests, ['AAPL', 'MSFT', 'AAPL']);
  });

  it('shares an incomplete status with the Builder, including a stale cache or a zero TTL, until Retry', async () => {
    let count = 0;
    mock.method(globalThis, 'fetch', async () => {
      count++;
      return Response.json({ bars: [bar], complete: true, reachedStart: true }, { headers: {
        'X-Eagle-History-TTL': count === 1 ? '0' : '60000',
        'X-Eagle-History-Cache': count === 2 ? 'stale' : 'hit',
      } });
    });
    let ranges!: ReturnType<typeof useStoredRanges>, chart!: ReturnType<typeof useChartRange>,
      head!: ReturnType<typeof useChartHistory>;
    const demand = [{ symbol: 'AAPL', interval: '1D' as const, bars: 1 }];
    function Probe() {
      head = useChartHistory('AAPL', '1D');
      chart = useChartRange('AAPL', '1D', { end: null, bars: 1 });
      ranges = useStoredRanges(demand);
      return null;
    }
    await render(<Probe/>);
    for (let n = 1; n <= 3; n++) {
      await settle();
      assert.equal(count, n);
      assert.equal(chart.incomplete, n < 3);
      assert.equal(head.incomplete, n < 3);
      assert.equal(ranges.incomplete.has(0), n < 3);
      assert.equal(ranges.segments?.[0]?.bars.length, 1);
      assert.equal(chart.bars?.length, 1);
      if (n < 3) await act(async () => chart.retry());
    }
  });

  it('does not renew the lifetime of a head that expired before its body was decoded', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.UTC(2032, 0, 1) });
    mock.method(globalThis, 'fetch', async () => {
      const result = Response.json({ bars: [bar] }, { headers: { 'X-Eagle-History-TTL': '100' } });
      const decode = result.json.bind(result);
      result.json = () => { mock.timers.tick(101); return decode(); };
      return result;
    });
    let head!: ReturnType<typeof useChartHistory>;
    function Probe() { head = useChartHistory('AAPL', '1D'); return null; }
    await render(<Probe/>);
    assert.equal(head.bars?.length, 1);
    assert.equal(head.incomplete, true);
  });

  it('recovers every chart showing the series with one request when one of them retries', async () => {
    const { calls, down } = service();
    down.add('*');
    await render(<>
      <Chart name="Chart A" symbol="AAPL" interval="1D" />
      <Chart name="Chart B" symbol="AAPL" interval="1D" />
      <Chart name="Chart C" symbol="AAPL" interval="1h" />
    </>);
    await settle();
    for (const name of ['Chart A', 'Chart B', 'Chart C']) assert.equal(byLabel(name).textContent, 'Could not load historical bars', name);
    assert.deepEqual(calls.sort(), ['AAPL 1D', 'AAPL 1h'], 'charts showing the same series share the failed request');

    down.clear();
    down.add('AAPL 1h');
    await click(byLabel('Retry Chart A'));
    await settle();
    assert.equal(byLabel('Chart A').textContent, '4 AAPL bars');
    assert.equal(byLabel('Chart B').textContent, '4 AAPL bars', 'chart B recovers without its own Retry');
    assert.equal(byLabel('Chart C').textContent, 'Could not load historical bars', 'another series is not affected');
    assert.deepEqual(calls.filter(call => call === 'AAPL 1D'), ['AAPL 1D', 'AAPL 1D'], 'one request for the retry');
    assert.equal(calls.length, 3);
  });

  it('loads each new ticker once, shares it among four charts and reuses it on return', async () => {
    const { calls } = service();
    await render(<>
      {['A', 'B', 'C', 'D'].map(name => <Chart key={name} name={'Chart ' + name} symbol="NVDA" interval="1D" />)}
      <Chart name="Chart E" symbol="TSLA" interval="1D" />
    </>);
    await settle();
    for (const name of ['A', 'B', 'C', 'D']) assert.equal(byLabel('Chart ' + name).textContent, '4 NVDA bars');
    assert.equal(byLabel('Chart E').textContent, '4 TSLA bars');
    assert.deepEqual(calls.sort(), ['NVDA 1D', 'TSLA 1D'], 'one request per series');

    await click(byLabel('Chart A AMD'));
    await settle();
    assert.equal(byLabel('Chart A').textContent, '3 AMD bars');
    await click(byLabel('Chart A NVDA'));
    assert.equal(byLabel('Chart A').textContent, '4 NVDA bars', 'a recent ticker is drawn from the browser cache');
    await click(byLabel('Chart A TSLA'));
    assert.equal(byLabel('Chart A').textContent, '4 TSLA bars', 'so is a series another chart loaded');
    await settle();
    assert.deepEqual(calls.sort(), ['AMD 1D', 'NVDA 1D', 'TSLA 1D']);
  });

  it('drops the least recently used series past the limit but never one an open chart shows', async () => {
    const { calls } = service();
    configureHistoryCache({ maxSeries: 2 });
    await render(<>
      <Chart name="Chart A" symbol="AAPL" interval="1D" />
      <Chart name="Chart B" symbol="MSFT" interval="1D" />
      <Chart name="Chart C" symbol="NVDA" interval="1D" />
    </>);
    await settle();
    const stats = () => historyCacheStats();
    assert.deepEqual([stats().series, stats().inUse, stats().evictions], [3, 3, 0], 'over the limit while three charts show three series');

    await click(byLabel('Chart C TSLA'));
    await settle();
    // NVDA is no longer shown and is the least recently used series nobody shows.
    assert.deepEqual(stats().keys, ['AAPL|1D', 'MSFT|1D', 'TSLA|1D']);
    await click(byLabel('Chart C AMD'));
    await settle();
    assert.deepEqual(stats().keys, ['AAPL|1D', 'MSFT|1D', 'AMD|1D']);
    assert.equal(byLabel('Chart A').textContent, '4 AAPL bars');
    assert.equal(byLabel('Chart B').textContent, '4 MSFT bars');

    await click(byLabel('Chart C NVDA'));
    await settle();
    assert.equal(byLabel('Chart C').textContent, '4 NVDA bars');
    assert.equal(calls.filter(call => call === 'NVDA 1D').length, 2, 'a dropped series loads again');
    assert.equal(stats().evictions, 3);
  });

  it('keeps the pilot assets in 1D and 1h by default and draws every return from the browser', async () => {
    const { calls } = service();
    // The bars bound the memory; the count leaves room for a dashboard of 100 assets besides these (docs/eagle-performance-integration.md).
    assert.deepEqual([historyCacheStats().maxSeries, historyCacheStats().maxBars], [300, 150_000]);
    await render(<>
      <Chart name="Chart A" symbol="AAPL" interval="1D" />
      <Chart name="Chart B" symbol="AAPL" interval="1h" />
    </>);
    await settle();
    for (const symbol of SWITCHES.slice(1)) {
      await click(byLabel('Chart A ' + symbol));
      await click(byLabel('Chart B ' + symbol));
      await settle();
    }
    assert.deepEqual([historyCacheStats().series, historyCacheStats().evictions, calls.length], [34, 0, 34], 'one request per series');
    for (const symbol of SWITCHES) {
      await click(byLabel('Chart A ' + symbol));
      await click(byLabel('Chart B ' + symbol));
      assert.equal(byLabel('Chart A').textContent, `${symbol.length} ${symbol} bars`, symbol);
      assert.equal(byLabel('Chart B').textContent, `${symbol.length} ${symbol} bars`, symbol);
    }
    await settle();
    assert.equal(calls.length, 34, 'no requests on return');
    assert.equal(historyCacheStats().evictions, 0);
  });

  it('opens a spreadsheet ticker with a hyphen in the series of its Alpaca symbol', async () => {
    // The four tickers the Deep Price × Alpaca cross spells differently; the rest of the app keeps the spreadsheet ticker.
    // Berkshire is spelled as Alpaca does, in both classes, and has no alias.
    assert.deepEqual(['BF-B', 'BH-A', 'MOG-A', 'UHAL-B'].map(historySymbolFor), ['BF.B', 'BH.A', 'MOG.A', 'UHAL.B']);
    assert.deepEqual(['BRK.A', 'AAPL', 'BRK-B', 'BRK.B', 'ZZZZ', 'toString', undefined, null].map(historySymbolFor),
      ['BRK.A', 'AAPL', undefined, 'BRK.B', undefined, undefined, undefined, undefined]);
    assert.deepEqual(historyIntervalsFor(historySymbolFor('BF-B')), ['1D', '1m', '5m', '30m']);
    // The chart search lists the spreadsheet ticker, found by either spelling, and every other asset as itself; a crypto
    // pair as its ticker without a slash, with no alias.
    assert.equal(historySearch.length, HISTORY_SYMBOLS.length);
    assert.deepEqual(historySearch.filter(item => item.alias),
      [['BF-B', 'BF.B'], ['BH-A', 'BH.A'], ['MOG-A', 'MOG.A'], ['UHAL-B', 'UHAL.B']].map(([ticker, alias]) => ({ ticker, alias })));
    assert.ok(['JNJ', 'BRK.A', 'BRK.B', 'BTCUSD', 'AAVEUSD'].every(ticker => historySearch.some(item => item.ticker === ticker)));
    assert.ok(!historySearch.some(item => item.ticker.includes('/') || item.ticker === 'BF.B'));
    assert.equal(historySymbolFor('BTCUSD'), 'BTC/USD');
    const { calls } = service();
    // The chart opens the history under historySymbolFor(symbol), as ChartPanel does.
    await render(<Chart name="Hyphen" symbol={historySymbolFor('BF-B')!} interval="1D" />);
    await settle();
    await render(<>
      <Chart name="Hyphen" symbol={historySymbolFor('BF-B')!} interval="1D" />
      <Chart name="Dot" symbol="BF.B" interval="1D" />
    </>);
    await settle();
    assert.deepEqual(calls, ['BF.B 1D'], 'one series, asked under the Alpaca symbol');
    assert.deepEqual([byLabel('Hyphen').textContent, byLabel('Dot').textContent], ['4 BF.B bars', '4 BF.B bars']);
  });

  it('keeps an expired series on screen while its renewal fails', async () => {
    const { calls, down } = service();
    mock.timers.enable({ apis: ['Date'], now: 0 });
    await render(<Chart name="Chart A" symbol="XOM" interval="1h" />);
    await settle();
    assert.equal(byLabel('Chart A').textContent, '3 XOM bars');
    await click(byLabel('Chart A AMD'));
    await settle();
    mock.timers.tick(600_001);
    down.add('XOM 1h');
    await click(byLabel('Chart A XOM'));
    await settle();
    assert.equal(byLabel('Chart A').textContent, '3 XOM bars', 'the expired bars stay while the renewal fails');
    assert.deepEqual(calls, ['XOM 1h', 'AMD 1h', 'XOM 1h']);
  });
});

/** Stand-in for the service with ranges: bars at times 1..total; the head is the newest `head` bars. */
function rangeService(total: number, head: number) {
  const calls: string[] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const all = Array.from({ length: total }, (_, i) => ({ ...bar, time: i + 1 }));
    if (!params.has('before')) {
      calls.push('head');
      return new Response(JSON.stringify({ bars: all.slice(-head), reachedStart: head >= total }),
        { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
    }
    const before = Number(params.get('before'));
    const after = params.has('after') ? Number(params.get('after')) : 0;
    const wanted = Number(params.get('bars'));
    calls.push(`before ${before} bars ${wanted}` + (params.has('after') ? ` after ${after}` : ''));
    const window = all.filter(item => item.time < before && item.time > after);
    return new Response(JSON.stringify({ bars: window.slice(-wanted), reachedStart: window.length <= wanted, coveredUntil: before,
      after: params.has('after') ? after : undefined }), { status: 200 });
  });
  return calls;
}

function RangeChart({ name, need, prefetch }: { name: string; need: HistoryNeed; prefetch?: boolean }) {
  const history = useChartRange('SPY', '1D', need, prefetch);
  const bars = history.bars;
  return <p aria-label={name}>
    {bars ? `${bars.length} bars ${bars[0].time}-${bars.at(-1)!.time}` : 'Loading'}
    {history.loading ? ' loading' : ''}{history.limited ? ' limited' : ''}
  </p>;
}

describe('withdrawn requests', () => {
  it('aborts a series request once no chart shows it, and keeps it while another chart does', async () => {
    const signals: AbortSignal[] = [];
    mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    });
    function Pair() {
      const [panels, setPanels] = useState(2);
      return <>
        {panels > 0 && <Chart name="Chart A" symbol="NVDA" interval="1D" />}
        {panels > 1 && <Chart name="Chart B" symbol="NVDA" interval="1D" />}
        <button type="button" aria-label="Close one" onClick={() => setPanels(value => value - 1)} />
      </>;
    }
    await render(<Pair />);
    await settle();
    assert.equal(signals.length, 1, 'both charts share one request');
    await click(byLabel('Close one'));
    await settle();
    assert.equal(signals[0].aborted, false, 'chart A still shows the series');
    await click(byLabel('Close one'));
    await settle();
    assert.equal(signals[0].aborted, true, 'the last chart closed');
  });
});

describe('chart history ranges', () => {
  it('prefetches one reserve near the edge without requiring a second load on the next pan', async () => {
    const calls = rangeService(2000, 300);
    await render(<RangeChart name="Chart" need={{ end: null, bars: 255 }} prefetch />);
    await settle();
    assert.deepEqual(calls, ['head', 'before 1701 bars 115']);
    assert.equal(byLabel('Chart').textContent, '415 bars 1586-2000');
    await cleanup();
    await render(<RangeChart name="Moved" need={{ end: 1940, bars: 255 }} prefetch />);
    await settle();
    assert.equal(byLabel('Moved').textContent, '415 bars 1586-2000');
    assert.deepEqual(calls, ['head', 'before 1701 bars 115']);
  });

  it('needs an older page at the same pan without the reserve', async () => {
    const calls = rangeService(2000, 300);
    await render(<RangeChart name="Chart" need={{ end: null, bars: 255 }} />);
    await settle();
    assert.deepEqual(calls, ['head']);
    await cleanup();
    await render(<RangeChart name="Moved" need={{ end: 1940, bars: 255 }} />);
    await settle();
    assert.deepEqual(calls, ['head', 'before 1701 bars 15']);
  });

  it('stays within the unused cache budget when prefetching', async () => {
    const calls = rangeService(2000, 300);
    configureHistoryCache({ maxBars: 420 });
    await render(<RangeChart name="Chart" need={{ end: null, bars: 255 }} prefetch />);
    await settle();
    assert.deepEqual(calls, ['head'], 'skip the optional reserve when it would exceed the budget');
    assert.equal(byLabel('Chart').textContent, '300 bars 1701-2000');
  });

  it('fetches a historical range again after evicting its series', async () => {
    const calls = rangeService(2000, 300);
    configureHistoryCache({ maxSeries: 1 });
    const need = { end: 500, bars: 100 };
    await render(<RangeChart name="Old" need={need} />);
    await settle();
    assert.equal(byLabel('Old').textContent, '100 bars 401-500');
    await cleanup();
    await render(<Chart name="Other" symbol="AAPL" interval="1D" />);
    await settle();
    assert.deepEqual(historyCacheStats().keys, ['AAPL|1D']);
    await cleanup();
    await render(<RangeChart name="Old" need={need} />);
    await settle();
    assert.equal(byLabel('Old').textContent, '100 bars 401-500');
    assert.deepEqual(calls, ['before 501 bars 100', 'head', 'before 501 bars 100']);
  });

  it('trims inactive dates of a mounted series and preserves both open windows and their warm-ups', async () => {
    const calls = rangeService(2000, 300);
    await render(<RangeChart name="Warm-up" need={{ end: 1500, bars: 1000 }} />);
    await settle();
    await cleanup();
    await render(<>
      <RangeChart name="Chart A" need={{ end: 800, bars: 200 }} />
      <RangeChart name="Chart B" need={{ end: 1300, bars: 120 }} />
    </>);
    await settle();
    await act(async () => configureHistoryCache({ maxBars: 320 }));
    await settle();
    assert.equal(historyCacheStats().bars, 320);
    assert.equal(byLabel('Chart A').textContent, '200 bars 601-800');
    assert.equal(byLabel('Chart B').textContent, '120 bars 1181-1300');
    assert.deepEqual(calls, ['before 1501 bars 1000']);
  });

  it('evicts inactive series on bar count even when there are free series slots', async () => {
    const calls = rangeService(2000, 300);
    configureHistoryCache({ maxBars: 450 });
    await render(<RangeChart name="Old" need={{ end: 500, bars: 200 }} />);
    await settle();
    await cleanup();
    await render(<Chart name="Other" symbol="AAPL" interval="1D" />);
    await settle();
    assert.deepEqual(historyCacheStats().keys, ['AAPL|1D']);
    assert.equal(historyCacheStats().bars, 300);
    assert.deepEqual(calls, ['before 501 bars 200', 'head']);
  });

  it('checks auxiliary history against the active range and compares daily studies by trading date', () => {
    const prices = [3600, 86400 + 7200, 2 * 86400 + 7200].map(time => ({ ...bar, time }));
    const daily = [0, 86400, 2 * 86400].map(time => ({ ...bar, time }));
    const need = { end: null, bars: 2 };
    assert.equal(coversStudyWindow(prices, daily, need), false);
    assert.equal(coversStudyWindow(prices, daily, need, true), true);
    assert.equal(coversStudyWindow(prices, daily.slice(0, 2), need, true), false);
    assert.equal(coversStudyWindow(prices, prices.slice(1), { end: prices[1].time, bars: 2 }), false);
    assert.equal(coversStudyWindow(prices, prices, need), true);
  });

  it('plans only what the cache lacks', () => {
    const bars = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ ...bar, time: from + i }));
    const headOnly = [{ from: 1701, to: Infinity, bars: bars(1701, 2000) }];
    assert.deepEqual(planHistory([], { end: null, bars: 10 }).request, 'head');
    assert.deepEqual(planHistory(headOnly, { end: null, bars: 702 }).request, { before: 1701, bars: 402, after: undefined });
    assert.equal(planHistory(headOnly, { end: null, bars: 300 }).request, undefined, 'covered');
    assert.equal(planHistory(headOnly, { end: null, bars: 300 }, false).request, 'head', 'renewed after its session');
    const old = [{ from: 401, to: 501, bars: bars(401, 500) }, ...headOnly];
    assert.deepEqual(planHistory(old, { end: 1800, bars: 200 }).request, { before: 1701, bars: 100, after: 500 },
      'up to the stretch already held');
    assert.deepEqual(planHistory(old, { end: 900, bars: 50 }).request, { before: 901, bars: 50, after: 500 }, 'a date between stretches');
    const start = [{ from: -Infinity, to: Infinity, bars: bars(1, 2000) }];
    assert.deepEqual([planHistory(start, { end: null, bars: 3000 }).request, planHistory(start, { end: null, bars: 3000 }).limited], [undefined, true]);
    const joined = mergeSegment(old, { from: 500, to: 1701, bars: bars(501, 1700) });
    assert.deepEqual(joined.map(item => [item.from, item.to, item.bars.length]), [[401, Infinity, 1600]], 'touching stretches join');
  });

  it('keeps the first answer on screen and completes it with the older bars the view and its SMA 200 need', async () => {
    const calls = rangeService(2000, 300);
    await render(<RangeChart name="Chart A" need={{ end: null, bars: 504 + 199 }} />);
    await settle();
    assert.deepEqual(calls, ['head', 'before 1701 bars 403']);
    assert.equal(byLabel('Chart A').textContent, '703 bars 1298-2000');
    assert.equal(historyCacheStats().receivedBars, 703);
  });

  it('reuses the cache when a covered view reopens and asks only for the part a wider view lacks', async () => {
    const calls = rangeService(2000, 300);
    await render(<RangeChart name="Chart A" need={{ end: null, bars: 703 }} />);
    await settle();
    await cleanup();
    calls.length = 0;
    await render(<RangeChart name="Chart B" need={{ end: null, bars: 500 }} />);
    await settle();
    assert.deepEqual(calls, [], 'covered by the cache');
    assert.equal(byLabel('Chart B').textContent, '703 bars 1298-2000');
    await cleanup();
    await render(<RangeChart name="Chart C" need={{ end: 1500, bars: 900 }} />);
    await settle();
    assert.deepEqual(calls, ['before 1298 bars 697'], 'the 203 bars up to the date come from the cache');
    assert.equal(byLabel('Chart C').textContent, '1400 bars 601-2000');
  });

  it('asks for an older stretch directly and joins it with the bars that follow', async () => {
    const calls = rangeService(2000, 300);
    await render(<RangeChart name="Chart A" need={{ end: 500, bars: 100 }} />);
    await settle();
    assert.deepEqual(calls, ['before 501 bars 100'], 'without the newest bars');
    assert.equal(byLabel('Chart A').textContent, '100 bars 401-500');
    await cleanup();
    await render(<RangeChart name="Chart B" need={{ end: 560, bars: 150 }} />);
    await settle();
    assert.deepEqual(calls.slice(1), ['before 561 bars 150 after 500'], 'only the gap after the stretch held');
    assert.equal(byLabel('Chart B').textContent, '160 bars 401-560');
  });

  it('tells when the history starts before the view is covered', async () => {
    const calls = rangeService(400, 300);
    await render(<RangeChart name="Chart A" need={{ end: null, bars: 600 }} />);
    await settle();
    assert.deepEqual(calls, ['head', 'before 101 bars 300']);
    assert.equal(byLabel('Chart A').textContent, '400 bars 1-400 limited');
  });
});

// The browser cache against the real route, pilot and SQLite store, with a daily Alpaca stand-in.
describe('chart history with the stored service', () => {
  type Shown = { time: number; open: number; close: number; volume: number }[] | undefined;
  let shown: Shown;
  function StoredChart({ need }: { need: HistoryNeed }) {
    const history = useChartRange('AAPL', '1D', need);
    shown = history.bars;
    return <p aria-label="Stored">
      {history.bars ? `${history.bars.length} bars` : 'Loading'}{history.error ? ' error' : ''}{history.loading ? ' loading' : ''}
      <button type="button" aria-label="Retry stored" onClick={history.retry} />
    </p>;
  }

  async function storedService(t: TestContext, split: { date: string; factor: number }) {
    const { createHistoryPilot } = await import('../../server/historyPilot.mjs');
    const { historyResponse } = await import('../../server/historyRoute.mjs');
    const { openHistoryStore } = await import('../../server/historyStore.mjs');
    const { dailyAlpaca, et } = await import('../../test/dailyAlpaca.mjs');
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const clock = { t: et('2026-12-04', '21:00') };
    const options = { headers: {}, now: () => clock.t, initialBars: { '1D': 300 } };
    const alpaca = dailyAlpaca({ published: '2026-12-04', split: { ...split } });
    const dir = mkdtempSync(join(tmpdir(), 'eagle-browser-'));
    let store: ReturnType<typeof openHistoryStore> | undefined;
    // Close before removing: Windows cannot delete an open database.
    t.after(() => {
      try { store?.close(); }
      finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    });
    store = openHistoryStore(join(dir, 'h.sqlite'));
    const pilot = createHistoryPilot({ ...options, fetch: alpaca.fetch, store });
    // What a fresh load would serve with the split in effect: every bar the browser shows must equal it.
    const adjusted = createHistoryPilot({ ...options, fetch: dailyAlpaca({ published: '2026-12-04', split: { ...split, on: true } }).fetch });
    const reference = new Map<number, unknown>();
    for (const bar of JSON.parse((await adjusted.range('AAPL', '1D', { before: 4_102_444_799, bars: 3000 })).entry.json).bars) reference.set(bar.time, bar);
    const calls: string[] = [];
    mock.method(globalThis, 'fetch', async (url: string) => {
      const params = new URL(url, 'http://localhost').searchParams;
      calls.push(params.has('before') ? `before ${params.get('before')} bars ${params.get('bars')}` : 'head');
      const { status, body, headers } = await historyResponse(pilot, params);
      return new Response(body, { status, headers });
    });
    return { alpaca, pilot, reference, calls };
  }

  it('drops the whole series when an older range reveals a split, and shows only adjusted bars', async t => {
    const { alpaca, reference, calls } = await storedService(t, { date: '2026-12-01', factor: 4 });
    await render(<StoredChart need={{ end: null, bars: 250 }} />);
    await settle();
    assert.equal(byLabel('Stored').textContent, '300 bars');
    const before = shown!;
    assert.ok(before.some(bar => bar.close !== (reference.get(bar.time) as { close: number }).close), 'the head holds the old adjustment');

    // The split takes effect; the view then needs older bars than the cached head holds.
    alpaca.state.split.on = true;
    await cleanup();
    await render(<StoredChart need={{ end: null, bars: 400 }} />);
    await settle();
    await settle();
    assert.equal(byLabel('Stored').textContent, '400 bars');
    assert.deepEqual(calls, ['head', `before ${before[0].time} bars 100`, 'head'],
      'the range reveals the new revision, the browser drops what it held and reloads the head');
    assert.ok(shown!.every(bar => JSON.stringify(bar) === JSON.stringify(reference.get(bar.time))), 'no bar of the old adjustment');
    assert.equal(historyCacheStats().revisionResets, 1);
    assert.deepEqual(historyCacheStats().segments['AAPL|1D'].map(segment => segment.bars), [400], 'one stretch, one adjustment');
  });

  it('asks again for the stretch a failure left out of a range once Alpaca answers', async t => {
    const { alpaca, pilot, reference, calls } = await storedService(t, { date: '2000-01-01', factor: 1 });
    // The service already stores the head and the 200 bars before it.
    const head = JSON.parse((await pilot.get('AAPL', '1D')).entry.json).bars;
    await pilot.range('AAPL', '1D', { before: head[0].time, bars: 200 });
    alpaca.state.fail = true;
    await render(<StoredChart need={{ end: null, bars: 700 }} />);
    await settle();
    await settle();
    assert.equal(byLabel('Stored').textContent, '500 bars error', 'the stored bars on screen, the missing stretch failed');
    const partial = shown![0].time;
    assert.deepEqual(calls, ['head', `before ${head[0].time} bars 400`, `before ${partial} bars 200`]);

    alpaca.state.fail = false;
    await click(byLabel('Retry stored'));
    await settle();
    await settle();
    assert.equal(byLabel('Stored').textContent, '700 bars');
    assert.deepEqual(calls.slice(3), [`before ${partial} bars 200`], 'only the stretch that was missing');
    assert.ok(shown!.every(bar => JSON.stringify(bar) === JSON.stringify(reference.get(bar.time))));
    assert.ok(shown!.every((bar, i) => !i || bar.time > shown![i - 1].time), 'in order, without repeats');
  });
});
