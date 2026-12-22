import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import type { Bar } from './barAggregation.ts';
import { configureHistoryCache, timeframeBars, useTimeframeRange } from './historyPilot.ts';
import type { HistoryTimeframe } from './historyPilot.ts';
import { configureLiveSessions, liveStats, refreshLiveSessions, useLiveSessions } from './liveSession.ts';
import type { LiveSession } from './liveSession.ts';
import { provisionalDaily } from './intraday.ts';

const day = (date: string) => Date.parse(date + 'T00:00:00Z') / 1000;
const at = (date: string, clock: string) => Date.parse(`${date}T${clock}:00Z`) / 1000;
const daily = (date: string, close: number): Bar => ({ time: day(date), open: close - 1, high: close + 1, low: close - 2, close, volume: 1000 });
const minute = (time: number, price: number, volume = 1): Bar => ({ time, open: price, high: price, low: price, close: price, volume });
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
// Tuesday 8 December 2026: the stored daily bars end on Monday the 7th.
const stored = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07'].map((date, index) => daily(date, 100 + index));

function session(minutes: Bar[]): LiveSession {
  return { session: '2026-12-08', day: day('2026-12-08'), bars: minutes, provisional: provisionalDaily(minutes, day('2026-12-08')), through: minutes.at(-1)!.time };
}

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

describe('session in progress on the chart', () => {
  it('shows the provisional daily bar in 1D, W and M, and the official bar once, when the stored history has it', () => {
    const live = session([minute(at('2026-12-08', '08:00'), 90, 40), minute(at('2026-12-08', '09:30'), 108), minute(at('2026-12-08', '10:15'), 111, 5)]);
    const provisional = { time: day('2026-12-08'), open: 108, high: 111, low: 108, close: 111, volume: 46 };
    const { bars: oneDay } = timeframeBars(stored, '1D', 'regular', -Infinity, Infinity, live);
    assert.deepEqual(oneDay.at(-1), provisional, 'regular OHLC, the volume of the whole day');
    assert.equal(oneDay.length, 7);
    const week = timeframeBars(stored, '1W', 'regular', -Infinity, Infinity, live).bars.at(-1)!;
    assert.deepEqual([week.time, week.close, week.high, week.volume], [day('2026-12-07'), 111, 111, 1046]);
    const month = timeframeBars(stored, '1M', 'regular', -Infinity, Infinity, live).bars.at(-1)!;
    assert.deepEqual([month.close, month.volume], [111, 5046]);
    // The official bar arrives (the stored head is renewed): it replaces the provisional one, never both.
    const official = { ...provisional, close: 110.5, volume: 60 };
    const renewed = [...stored, official];
    assert.deepEqual(timeframeBars(renewed, '1D', 'regular', -Infinity, Infinity, live).bars.slice(-2), [stored.at(-1), official]);
    const weekAfter = timeframeBars(renewed, '1W', 'regular', -Infinity, Infinity, live).bars.at(-1)!;
    assert.deepEqual([weekAfter.close, weekAfter.volume], [110.5, 1060]);
    // A stretch of older history never takes the session in progress.
    assert.equal(timeframeBars(stored, '1D', 'regular', -Infinity, day('2026-12-08'), live).bars.length, 6);
  });

  it('follows the stored base with the minutes of the session, grouped the same way, the forming bar last', () => {
    const base = [minute(at('2026-12-07', '15:00'), 100, 30), minute(at('2026-12-07', '15:30'), 101, 30)];
    const live = session([minute(at('2026-12-08', '09:30'), 102), minute(at('2026-12-08', '09:59'), 104), minute(at('2026-12-08', '10:02'), 103)]);
    const hour = timeframeBars(base, '1h', 'regular', -Infinity, Infinity, live).bars;
    assert.deepEqual(hour.map(bar => [new Date(bar.time * 1000).toISOString().slice(5, 16), bar.close, bar.volume]),
      [['12-07T14:30', 100, 30], ['12-07T15:30', 101, 30], ['12-08T09:30', 103, 3]]);
    assert.deepEqual(timeframeBars(base, '5m', 'regular', -Infinity, Infinity, live).bars.slice(-2).map(bar => bar.volume), [1, 1], '9:55 and 10:00');
    assert.equal(timeframeBars(base, '1h', 'regular', -Infinity, Infinity, undefined).bars.length, 2);
  });

  it('asks for every chart of the page in one request a minute and stops when the last chart closes', async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const advance = (ms: number) => act(async () => { t.mock.timers.tick(ms); });
    const requests: URLSearchParams[] = [];
    mock.method(globalThis, 'fetch', async (url: string) => {
      const params = new URL(url, 'http://localhost').searchParams;
      requests.push(params);
      const symbols = Object.fromEntries(params.get('symbols')!.split(',').map(symbol =>
        [symbol, { bars: [minute(at('2026-12-08', '09:30'), 100)], provisional: null, through: at('2026-12-08', '09:44') }]));
      return new Response(JSON.stringify({ session: '2026-12-08', symbols }), { status: 200 });
    });
    function Live({ symbol }: { symbol: string }) {
      const sessions = useLiveSessions([symbol]);
      return <p>{sessions.get(symbol)?.bars.length ?? 0}</p>;
    }
    const same = Array.from({ length: 20 }, (_, index) => <Live key={index} symbol="SPY" />);
    const tickers = ['AAPL', 'MSFT', 'NVDA', 'ZTS', 'MU', 'CAT', 'JNJ', 'QQQ', 'AMD', 'KO'];
    const different = tickers.map(symbol => <Live key={symbol} symbol={symbol} />);
    const { unmount } = await render(<>{same}{different}</>);
    await advance(0);
    assert.equal(requests.length, 1, 'thirty charts, eleven symbols, one request');
    const expected = ['SPY', ...tickers].sort();
    assert.deepEqual(requests[0].get('symbols')!.split(',').sort(), expected);
    assert.equal(requests[0].has('after'), false);
    await advance(59_999);
    assert.equal(requests.length, 1, 'no early refresh');
    await advance(1);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1].get('symbols')!.split(',').sort(), expected);
    assert.equal(requests[1].get('after'), String(at('2026-12-08', '09:44') - 15 * 60), 'the last 15 minutes again');
    await unmount();
    assert.deepEqual([liveStats().symbols, liveStats().held, liveStats().polling], [0, 0, false], 'nothing held or asked once the charts close');
    await advance(60_000);
    assert.equal(requests.length, 2);
  });

  it('keeps the minutes it holds when the service fails', async () => {
    let fail = false;
    mock.method(globalThis, 'fetch', async () => fail ? new Response('{}', { status: 502 }) :
      new Response(JSON.stringify({ session: '2026-12-08', symbols: { SPY: { bars: [minute(at('2026-12-08', '09:30'), 100)], provisional: null, through: at('2026-12-08', '09:44') } } })));
    let seen: ReadonlyMap<string, LiveSession> = new Map();
    function Live() { seen = useLiveSessions(['SPY']); return null; }
    await render(<Live />);
    await settle();
    fail = true;
    await act(() => refreshLiveSessions());
    assert.equal(seen.get('SPY')?.bars.length, 1);
    assert.equal(liveStats().failures, 1);
  });

  it('subscribes a chart to its symbol only at the head of its history', async () => {
    const requests: string[] = [];
    mock.method(globalThis, 'fetch', async (url: string) => {
      requests.push(url);
      if (url.startsWith('/api/chart-live')) return new Response(JSON.stringify({ session: null, symbols: {} }));
      return new Response(JSON.stringify({ bars: stored, reachedStart: true }), { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
    });
    function Chart({ timeframe, end }: { timeframe: HistoryTimeframe; end: number | null }) {
      const range = useTimeframeRange('SPY', timeframe, { end, bars: 3 });
      return <p>{range.bars?.length ?? 0}</p>;
    }
    await render(<Chart timeframe="1D" end={null} />);
    await settle();
    assert.equal(requests.filter(url => url.startsWith('/api/chart-live')).length, 1);
  });
});
