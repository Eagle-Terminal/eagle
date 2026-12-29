// The first drawing of a chart at its newest bars holds its history and its session in progress, whichever answers
// first: ChartPanel over the real route, pilot and SQLite (test/chartFlow.mjs), with each answer held by the test.
import { cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import ChartPanel from './ChartPanel.tsx';
import { Chart } from './engine/chart.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, TIMEFRAMES } from './chartSettings.ts';
import type { ChartSettings, Timeframe } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import { configureHistoryCache } from './historyPilot.ts';
import { configureLiveSessions, liveStatus, useLiveSessions } from './liveSession.ts';
import { configureOpeningSession } from './openingSession.ts';
import { isIntraday } from './timeframes.ts';
import { chartService, et, settle } from '../../test/chartFlow.mjs';

type Service = ReturnType<typeof chartService>;
type Draw = { time: number; close: number; volume: number }[];

// Christmas Eve 2026 closes at 13:00: at 13:25 the whole regular session is in progress for the stored history.
const EARLY_CLOSE = et('2026-12-24', '13:25');
const TODAY = Date.parse('2026-12-24T00:00:00Z') / 1000;
const WARNING = /Live session unavailable/;

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
  configureOpeningSession();
});

/** Holds, fails or passes each kind of answer of the service; `live` lists the symbols asked for their session. */
function network(service: Service) {
  const gates: { history?: PromiseWithResolvers<void>; live?: PromiseWithResolvers<void> } = {};
  const state = { liveFails: false };
  const live: string[] = [];
  const history: string[] = [];
  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const kind = pathname === '/api/chart-live' ? 'live' : pathname === '/api/chart-history' ? 'history' : undefined;
    if (kind === 'live') live.push(searchParams.get('symbols')!);
    if (kind === 'history') history.push(url);
    const failing = kind === 'live' && state.liveFails;
    if (kind) await gates[kind]?.promise;
    return failing ? new Response('{"error":"Chart history unavailable"}', { status: 502 }) : service.fetch(url, init);
  });
  return {
    live, history, state,
    hold: (kind: 'history' | 'live') => { gates[kind] = Promise.withResolvers<void>(); },
    release: async (kind: 'history' | 'live') => {
      gates[kind]?.resolve();
      gates[kind] = undefined;
      await settle(service);
    },
  };
}

/** Every non-empty set of bars given to a chart, in order. */
function recordDraws() {
  const draws: Draw[] = [];
  const original = Chart.prototype.setBarSource;
  mock.method(Chart.prototype, 'setBarSource', function (this: Chart, source: Parameters<Chart['setBarSource']>[0]) {
    if (this.times.length) draws.push(this.times.map((time, index) => {
      const bar = source?.(index);
      return { time, close: bar!.close, volume: bar!.volume };
    }));
    return original.call(this, source);
  });
  return draws;
}

/**
 * No drawing shows newest bars that change afterwards: each one ends like the last. A daily one is the last one; an
 * intraday one may still take older bars the service already stores, placed before the view.
 */
function assertComplete(draws: Draw[], timeframe: Timeframe, label: string) {
  assert.ok(draws.length, `${label}: bars drawn`);
  const final = draws.at(-1)!;
  for (const draw of draws) {
    if (!isIntraday(timeframe)) assert.deepEqual(draw, final, `${label}: one composition`);
    else assert.deepEqual(draw, final.slice(-draw.length), `${label}: the newest bars at once`);
  }
}

type Control = { setSymbol: (symbol: string) => void; setTimeframe: (timeframe: Timeframe) => void };
function panel(symbol: string, timeframe: Timeframe, settings: Partial<ChartSettings> = {}) {
  const control = {} as Control;
  function Panel() {
    const [current, setSymbol] = useState(symbol);
    const [value, setSettings] = useState<ChartSettings>({ ...DEFAULT_CHART, ...settings, timeframe });
    control.setSymbol = setSymbol;
    control.setTimeframe = next => setSettings(item => ({ ...item, timeframe: next }));
    return <ChartPanel symbol={current} header={({ timeControls }) => timeControls} settings={value} library={DEFAULT_CHART_LIBRARY}
      update={async patch => { setSettings(patch); return true; }} updateLibrary={() => {}} panelId="opening"
      syncGroup={new ChartSyncGroup()} />;
  }
  return { control, element: <Panel /> };
}

const text = () => document.body.textContent!;
const retryButton = () => [...document.querySelectorAll<HTMLButtonElement>('.chart-history-note button')]
  .find(button => button.textContent === 'Retry')!;

describe('first drawing on an early close, for every timeframe', () => {
  for (const { id: timeframe } of TIMEFRAMES) {
    it(`${timeframe}: history first, nothing is drawn until the session is in`, async () => {
      configureOpeningSession({ deadlineMs: 600_000 });
      const service = chartService({ at: EARLY_CLOSE });
      const net = network(service);
      const draws = recordDraws();
      net.hold('live');
      await render(panel('AAPL', timeframe).element);
      await settle(service);
      assert.deepEqual(net.live, ['AAPL'], 'asked along with the history');
      assert.equal(draws.length, 0, 'no partial drawing');
      assert.match(text(), /Loading historical bars/);
      await net.release('live');
      assertComplete(draws, timeframe, timeframe);
      if (timeframe === '1D') assert.equal(draws.at(-1)!.at(-1)!.time, TODAY, 'with the session in progress');
      if (timeframe === '1m') assert.equal(draws.at(-1)!.at(-1)!.time, TODAY + (13 * 60 - 1) * 60, 'to the early close');
      service.close();
    });
  }

  for (const timeframe of ['1m', '1D', '1W', '12M'] as Timeframe[]) {
    it(`${timeframe}: session first, nothing is drawn until the history is in`, async () => {
      configureOpeningSession({ deadlineMs: 600_000 });
      const service = chartService({ at: EARLY_CLOSE });
      const net = network(service);
      const draws = recordDraws();
      net.hold('history');
      await render(panel('AAPL', timeframe).element);
      await settle(service);
      assert.deepEqual(net.live, ['AAPL']);
      assert.equal(draws.length, 0);
      await net.release('history');
      assertComplete(draws, timeframe, timeframe);
      service.close();
    });
  }

  for (const timeframe of ['1m', '1D', '1W'] as Timeframe[]) {
    it(`BTCUSD ${timeframe}: a pair waits for its UTC day too`, async () => {
      configureOpeningSession({ deadlineMs: 600_000 });
      const service = chartService({ at: Date.parse('2026-12-13T15:00:00Z') });
      const net = network(service);
      const draws = recordDraws();
      net.hold('live');
      await render(panel('BTCUSD', timeframe).element);
      await settle(service);
      assert.equal(draws.length, 0);
      await net.release('live');
      assertComplete(draws, timeframe, timeframe);
      service.close();
    });
  }
});

describe('the wait for the session', () => {
  for (const timeframe of ['1W', '1M'] as const) {
    it(`1D to ${timeframe}: only a complete cached viewport may draw before the older daily reserve`, async () => {
      const service = chartService({ at: EARLY_CLOSE });
      const net = network(service);
      const { control, element } = panel('AAPL', '1D', { indicators: [] });
      try {
        await render(element);
        await settle(service);
        const draws = recordDraws();
        net.hold('history');
        await act(async () => control.setTimeframe(timeframe));
        await settle(service);
        assert.ok(net.history.some(url => url.includes('before=')));
        const first = draws.at(-1);
        if (timeframe === '1W') assert.ok(first && first.length > 100 && first.length < 300);
        else assert.equal(draws.length, 0, 'too few cached months');
        await net.release('history');
        const final = draws.at(-1)!;
        assert.ok(final.length);
        if (first) {
          assert.ok(final.length > first.length);
          assert.deepEqual(first, final.slice(-first.length));
        }
      } finally { service.close(); }
    });
  }

  for (const timeframe of ['1D', '1W'] as Timeframe[]) {
    it(`${timeframe}: a history already in the browser still waits for the session`, async () => {
      configureOpeningSession({ deadlineMs: 600_000 });
      const service = chartService({ at: EARLY_CLOSE });
      const net = network(service);
      const first = await render(panel('AAPL', timeframe).element);
      await settle(service);
      await first.unmount();
      configureLiveSessions({ reset: true });
      const asked = net.history.length;
      const draws = recordDraws();
      net.hold('live');
      await render(panel('AAPL', timeframe).element);
      await settle(service);
      assert.equal(net.history.length, asked, 'the history comes from the cache');
      assert.equal(draws.length, 0);
      await net.release('live');
      assertComplete(draws, timeframe, timeframe);
      service.close();
    });
  }

  it('ends at its deadline: the history is drawn with a warning, and the session joins it when it arrives', async () => {
    configureOpeningSession({ deadlineMs: 20 });
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const draws = recordDraws();
    net.hold('live');
    await render(panel('AAPL', '1D').element);
    await settle(service);
    assert.ok(draws.length, 'drawn without the session');
    assert.ok(draws.at(-1)!.at(-1)!.time < TODAY);
    assert.match(text(), WARNING);
    assert.ok(retryButton());
    const chart = mock.method(Chart.prototype, 'setTimes');
    await net.release('live');
    assert.equal(draws.at(-1)!.at(-1)!.time, TODAY);
    assert.doesNotMatch(text(), WARNING);
    assert.equal((chart.mock.calls.at(-1)!.this as Chart).timeScale.rightOffset, 10, 'the margin stays');
    service.close();
  });

  it('ends at once on a failure, warns, and Retry brings the session', async () => {
    configureOpeningSession({ deadlineMs: 600_000 });
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const draws = recordDraws();
    net.state.liveFails = true;
    await render(panel('AAPL', '1D').element);
    await settle(service);
    assert.ok(draws.length, 'no wait after a failure');
    assert.match(text(), WARNING);
    net.state.liveFails = false;
    await click(retryButton());
    await settle(service);
    assert.equal(draws.at(-1)!.at(-1)!.time, TODAY);
    assert.doesNotMatch(text(), WARNING);
    service.close();
  });

  it('after a failure, another timeframe opens at once and asks for the session again', async () => {
    configureOpeningSession({ deadlineMs: 600_000 });
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const draws = recordDraws();
    net.state.liveFails = true;
    const { control, element } = panel('AAPL', '1D');
    await render(element);
    await settle(service);
    const asked = net.live.length;
    net.state.liveFails = false;
    await act(async () => control.setTimeframe('1W'));
    await settle(service);
    assert.equal(net.live.length, asked + 1);
    assert.ok(draws.length);
    assert.equal(liveStatus('AAPL'), 'session');
    assert.doesNotMatch(text(), WARNING);
    service.close();
  });

  it('starts again on each ticker, also going back to one before it was drawn', async () => {
    configureOpeningSession({ deadlineMs: 600_000 });
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const { control, element } = panel('AAPL', '1D');
    await render(element);
    await settle(service);
    const draws = recordDraws();
    net.hold('live');
    await act(async () => control.setSymbol('ZTS'));
    await settle(service);
    await act(async () => control.setSymbol('AAPL'));
    await settle(service);
    assert.equal(draws.length, 0, 'neither ticker without its session');
    await net.release('live');
    assertComplete(draws, '1D', 'AAPL again');
    assert.equal(draws.at(-1)!.at(-1)!.time, TODAY);
    service.close();
  });

  it('is shared by the charts of one ticker: one request', async () => {
    configureOpeningSession({ deadlineMs: 600_000 });
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const draws = recordDraws();
    net.hold('live');
    await render(<>{panel('AAPL', '1D').element}{panel('AAPL', '5m').element}</>);
    await settle(service);
    assert.deepEqual(net.live, ['AAPL']);
    assert.equal(draws.length, 0);
    await net.release('live');
    assert.ok(draws.length >= 2);
    assert.deepEqual(net.live, ['AAPL']);
    service.close();
  });

  it('changes Static Period on the selected historical dates without waiting for the newest session', async () => {
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const setTimes = mock.method(Chart.prototype, 'setTimes');
    const staticRange = { kind: 'dates', start: '2026-10-28', end: '2026-10-30' } as const;
    net.hold('live');
    try {
      const { container } = await render(panel('AAPL', '1D', { staticMode: true, staticRange, staticRightMargin: 7 }).element);
      await settle(service);
      const select = container.querySelector<HTMLSelectElement>('.chart-static-field select')!;
      for (const [period, lastDay, minutes] of [
        ['2m', '2026-10-30', 2], ['10m', '2026-10-30', 10], ['1W', '2026-10-26', 0],
        ['1M', '2026-10-01', 0], ['12M', '2026-01-01', 0],
      ] as const) {
        select.value = period;
        await dispatch(select, new window.Event('change', { bubbles: true }));
        await settle(service);
        const chart = setTimes.mock.calls.at(-1)!.this as Chart;
        const { from, to } = chart.timeScale.visibleDataRange();
        assert.ok(to >= from, period);
        const scale = chart.timeScale;
        assert.ok(Math.abs(scale.width - scale.indexToX(to) - 7.5 * scale.spacing) < 1e-6, period);
        assert.equal(new Date(chart.times[to] * 1000).toISOString().slice(0, 10), lastDay);
        if (minutes) assert.equal(chart.times[from + 1] - chart.times[from], minutes * 60);
        assert.match(container.textContent!, /Select start\/end/);
      }
    } finally {
      await net.release('live');
      service.close();
    }
  });

  it('does not apply to a range of past dates, which asks for no session', async () => {
    configureOpeningSession({ deadlineMs: 600_000 });
    const service = chartService({ at: EARLY_CLOSE });
    const net = network(service);
    const draws = recordDraws();
    net.hold('live');
    await render(panel('AAPL', '1D', { staticMode: true, staticRange: { kind: 'dates', start: '2026-09-01', end: '2026-10-30' } }).element);
    await settle(service);
    assert.ok(draws.length);
    assert.deepEqual(net.live, []);
    service.close();
  });
});

describe('the requests of the sessions in progress', () => {
  function Live({ symbols }: { symbols: string[] }) {
    useLiveSessions(symbols);
    return null;
  }
  const tick = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
  /** A session service whose answers the test gives one by one. */
  function held() {
    const calls: { symbols: string; answer: (status?: number) => Promise<void> }[] = [];
    mock.method(globalThis, 'fetch', (url: string) => new Promise<Response>(resolve => {
      const symbols = new URL(url, 'http://localhost').searchParams.get('symbols')!;
      calls.push({ symbols, answer: async (status = 200) => {
        resolve(new Response(JSON.stringify({ session: null, symbols: {} }), { status }));
        await tick();
      } });
    }));
    return calls;
  }

  it('one symbol never waits for the request of another, and each tells how its own ended', async () => {
    const calls = held();
    await render(<Live symbols={['AAPL']} />);
    await tick();
    await render(<Live symbols={['MSFT']} />);
    await tick();
    assert.deepEqual(calls.map(call => call.symbols), ['AAPL', 'MSFT']);
    assert.deepEqual([liveStatus('AAPL'), liveStatus('MSFT')], ['pending', 'pending']);
    await calls[1].answer(502);
    assert.deepEqual([liveStatus('AAPL'), liveStatus('MSFT')], ['pending', 'failed']);
    await calls[0].answer();
    assert.deepEqual([liveStatus('AAPL'), liveStatus('MSFT')], ['none', 'failed']);
  });

  it('a chart that comes back shares the request still out', async () => {
    const calls = held();
    const first = await render(<Live symbols={['AAPL']} />);
    await tick();
    await first.unmount();
    await render(<Live symbols={['AAPL']} />);
    await tick();
    assert.equal(calls.length, 1);
    await calls[0].answer();
    assert.equal(liveStatus('AAPL'), 'none');
  });
});
