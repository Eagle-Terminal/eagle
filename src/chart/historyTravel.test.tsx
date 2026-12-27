// Moving through the history of an asset (docs/requirements.md, "Navegação pelo histórico"), through the real flow:
// ChartPanel, the browser cache, the route, the pilot and SQLite, over an Alpaca stand-in.
import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import ChartPanel from './ChartPanel.tsx';
import { Chart } from './engine/chart.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, newIndicator } from './chartSettings.ts';
import type { ChartSettings, IndicatorKind, Timeframe } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import type { ChartViews, SavedChartView } from './chartView.ts';
import type { Bar } from './barAggregation.ts';
import { configureHistoryCache, historyCacheStats } from './historyPilot.ts';
import { travelBlock } from './historyTravel.ts';
import { configureLiveSessions } from './liveSession.ts';
import { chartService, settle, shownBars } from '../../test/chartFlow.mjs';
import { SESSIONS } from '../../test/alpacaMarket.mjs';

type Service = ReturnType<typeof chartService>;
const day = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);
const closeOf = new Map(SESSIONS.map(session => [session.day, session.close]));

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

const SYNC = { panZoom: true };
type Panel = { chart: Chart; views: ChartViews; saves: number; setSymbol(symbol: string): void; setTimeframe(timeframe: Timeframe): void };
async function open(service: Service, symbol: string, timeframe: Timeframe,
  { indicators = [], session = 'Regular', charts = 1 }: { indicators?: ChartSettings['indicators']; session?: 'Regular' | 'Extended'; charts?: number } = {}) {
  mock.method(globalThis, 'fetch', service.fetch);
  const found: Chart[] = [];
  const setTimes = Chart.prototype.setTimes;
  mock.method(Chart.prototype, 'setTimes', function (this: Chart, times: number[]) { if (!found.includes(this)) found.push(this); setTimes.call(this, times); });
  const control = { views: {}, saves: 0 } as Panel;
  const group = new ChartSyncGroup();
  function One({ id }: { id: number }) {
    const [current, setSymbol] = useState(symbol);
    const [settings, setSettings] = useState<ChartSettings>({ ...DEFAULT_CHART, timeframe, indicators,
      appearance: { ...DEFAULT_CHART.appearance, advanced: { ...DEFAULT_CHART.appearance.advanced, session } } });
    const [views, setViews] = useState<ChartViews>({});
    if (!id) Object.assign(control, { views, setSymbol, setTimeframe: (value: Timeframe) => setSettings(item => ({ ...item, timeframe: value })) });
    return <ChartPanel symbol={current} header={() => null} settings={settings} library={DEFAULT_CHART_LIBRARY} update={async patch => { setSettings(patch); return true; }}
      updateLibrary={() => {}} panelId={'travel-' + id} syncGroup={group} syncSettings={charts > 1 ? SYNC : undefined} views={views}
      saveView={(view: SavedChartView) => { control.saves++; setViews(item => ({ ...item, [view.interval]: view })); }} />;
  }
  const view = await render(<>{Array.from({ length: charts }, (_, id) => <One key={id} id={id} />)}</>);
  await settle(service);
  Object.defineProperty(control, 'chart', { get: () => found.findLast(chart => chart.el.isConnected) });
  return { control, view, all: () => found.filter(chart => chart.el.isConnected) };
}

const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
const pointer = (chart: Chart, type: string, x: number, y = 200) => chart.el.dispatchEvent(Object.assign(
  new MouseEvent(type, { bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }), { pointerId: 1 }));
/** Drags `px` pixels (to the right: the past) in small steps. With `held`, the button stays down. */
async function drag(chart: Chart, px: number, { held = false, steps = 20, dy = 0 } = {}) {
  const from = px > 0 ? 20 : 900;
  await act(async () => { pointer(chart, 'pointerdown', from); });
  for (let i = 1; i <= steps; i++) await act(async () => {
    pointer(chart, 'pointermove', from + px * i / steps, 200 + dy * i / steps);
    await new Promise(resolve => setTimeout(resolve, 9));
  });
  if (!held) await act(async () => { pointer(chart, 'pointerup', from + px, 200 + dy); });
}
const zoom = (chart: Chart, deltaY: number, times: number) => act(async () => {
  for (let i = 0; i < times; i++) chart.el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 300, clientY: 200, deltaY }));
});
const older = (service: Service) => service.requests.filter(params => params.has('before') && params.get('source') !== 'stored');
const leftDate = (chart: Chart) => day(chart.timeAt(Math.max(0, Math.round(chart.timeScale.xToIndex(0))))!);
async function travelTo(service: Service, chart: Chart, date: string, px = 800) {
  const there = () => px > 0 ? leftDate(chart) <= date || chart.timeScale.xToIndex(0) < 0 && !service.state.pending : leftDate(chart) >= date;
  for (let i = 0; i < 80 && !there(); i++) await drag(chart, px, { steps: 8 });
  assert.ok(there(), `${date} was not reached: ${leftDate(chart)}`);
  await settle(service);
}

/** Every bar shown is the stand-in's bar of that time, drawn with its prices, none missing and none repeated. */
function assertBars(chart: Chart, expected: Bar[], label: string) {
  const shown = shownBars(chart);
  const byTime = new Map(expected.map(bar => [bar.time, bar]));
  const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
  for (const bar of shown) {
    const want = byTime.get(bar.time);
    assert.ok(want, `${label}: ${new Date(bar.time * 1000).toISOString()} exists`);
    for (const field of ['open', 'high', 'low', 'close', 'volume'] as const) assert.ok(near(bar[field], want[field]), `${label}: ${field} of ${day(bar.time)}`);
    assert.deepEqual(bar.drawn, [bar.open, bar.high, bar.low, bar.close], label + ': the candle drawn is the bar');
  }
  assert.deepEqual(shown.map(bar => bar.time), expected.map(bar => bar.time).filter(time => time >= shown[0].time && time <= shown.at(-1)!.time), label + ': none missing or repeated');
}
const daily = (service: Service, symbol: string) => service.alpaca.chartBars(symbol, '1Day', '2016-01-01', '2026-12-07', service.clock.t) as Bar[];
/** The official days; the session in progress is not part of what this file looks at. */
const closed = (chart: Chart) => shownBars(chart).filter(bar => day(bar.time) < '2026-12-08');
function grouped(bars: Bar[], start: (bar: Bar) => number | undefined) {
  const groups = new Map<number, Bar>();
  for (const bar of bars) {
    const time = start(bar);
    if (time === undefined) continue;
    const held = groups.get(time);
    if (!held) groups.set(time, { ...bar, time });
    else Object.assign(held, { high: Math.max(held.high, bar.high), low: Math.min(held.low, bar.low), close: bar.close, volume: held.volume + bar.volume });
  }
  return [...groups.values()];
}
const minutesOf = (service: Service, symbol: string) => service.alpaca.chartBars(symbol, '1Min', '2026-09-01', '2026-12-08',
  service.clock.t - (symbol.includes('/') ? 0 : 16 * 60_000)) as Bar[];
const intraday = (service: Service, symbol: string, size: number, extended = false) => grouped(minutesOf(service, symbol), bar => {
  const midnight = Math.floor(bar.time / 86400) * 86400, minute = (bar.time - midnight) / 60;
  if (symbol.includes('/')) return Math.floor(bar.time / (size * 60)) * size * 60;
  const close = closeOf.get(day(bar.time))!, [first, last] = extended ? [240, close + 240] : [570, close];
  return minute < first || minute >= last ? undefined : midnight + (first + Math.floor((minute - first) / size) * size) * 60;
});

describe('when a block is asked for, and how large', () => {
  const place = { left: 600, visible: 100, count: 750 };
  it('at rest one screen beyond the warm-up is enough', () => {
    assert.equal(travelBlock(place, 0, 0, 400), 0);
    assert.equal(travelBlock({ ...place, left: 350 }, 199, 0, 400), 0);
    assert.ok(travelBlock({ ...place, left: 290 }, 199, 0, 400) >= 200, 'two screens at least');
  });
  it('a faster drag and a slower connection ask earlier, and for more', () => {
    assert.equal(travelBlock(place, 0, 300, 400), 0);
    assert.ok(travelBlock(place, 0, 300, 1200) > 0, 'the connection');
    assert.ok(travelBlock(place, 0, 1000, 400) > 0, 'the speed');
    assert.ok(travelBlock({ ...place, left: 50 }, 0, 1000, 1200) > travelBlock({ ...place, left: 50 }, 0, 300, 400));
  });
});

describe('daily chart', () => {
  it('asks for older bars with the button still down, adds them without moving the chart, and saves only at the end', async () => {
    const service = chartService();
    const { control } = await open(service, 'AAPL', '1D');
    const { chart } = control;
    await zoom(chart, 100, 14);
    await settle(service);
    // The rest of the history is left out: what the drag needs has to come from the drag.
    const before = { count: chart.timeScale.count, asked: older(service).length, saves: control.saves };
    let release = () => {};
    service.state.hold = new Promise<void>(resolve => { release = resolve; });
    for (let i = 0; i < 12 && older(service).length === before.asked; i++) await drag(chart, 800, { held: true, steps: 40, dy: 30 }).then(() => older(service).length === before.asked ? act(async () => pointer(chart, 'pointerup', 820, 230)) : undefined);
    assert.ok(older(service).length > before.asked, 'asked before the button came up');
    const saves = control.saves;
    chart.panes[0].scale.setAutoScale(false);
    await wait(20);
    const seen = [100, 480, 900].map(x => chart.timeAt(Math.max(0, Math.round(chart.timeScale.xToIndex(x))))!);
    const at = () => seen.map(time => +chart.timeScale.indexToX(chart.indexAtTime(time)).toFixed(6));
    const [xs, spacing, prices] = [at(), chart.timeScale.spacing, [0, 300].map(y => chart.panes[0].scale.yToPrice(y))];
    release();
    await settle(service);
    assert.ok(chart.timeScale.count > before.count, 'the older bars are in, the button still down');
    assert.deepEqual(at(), xs, 'the same candles under the same pixels');
    assert.equal(chart.timeScale.spacing, spacing);
    assert.deepEqual([0, 300].map(y => chart.panes[0].scale.yToPrice(y)), prices, 'the manual price scale stays');
    assert.equal(control.saves, saves, 'nothing is saved while the button is down');
    await act(async () => { pointer(chart, 'pointerup', 820, 230); });
    await wait(600);
    assert.ok(control.saves > saves, 'the end of the gesture is');
    assert.equal(control.views['1D']!.follow, false);
    service.close();
  });

  it('AAPL from 2026 to 2020, back to 2024 and to 2020 again: each bar is asked for once', async () => {
    const service = chartService();
    const { control } = await open(service, 'AAPL', '1D');
    const { chart } = control;
    await zoom(chart, 100, 8);
    await travelTo(service, chart, '2020-01-10');
    const asked = older(service).length, pages = service.alpaca.calls.length;
    assert.ok(asked >= 1 && asked <= 4, `${asked} requests for five years`);
    await travelTo(service, chart, '2024-01-10', -800);
    await travelTo(service, chart, '2020-01-10');
    assert.equal(older(service).length, asked, 'nothing is asked again');
    assert.equal(service.alpaca.calls.length, pages);
    const official = daily(service, 'AAPL');
    assert.deepEqual(closed(chart).map(bar => bar.time), official.slice(-closed(chart).length).map(bar => bar.time));
    // Back to the newest bar.
    await act(async () => { chart.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); });
    await settle(service);
    assert.ok(chart.timeScale.lastCenterVisible());
    service.close();
  });

  it('another panel over the same SQLite file asks Alpaca for nothing already stored', async () => {
    const service = chartService();
    const first = await open(service, 'AAPL', '1D');
    await zoom(first.control.chart, 100, 8);
    await travelTo(service, first.control.chart, '2021-01-10');
    await first.view.unmount();
    configureHistoryCache({ reset: true });
    const pages = service.alpaca.calls.length, asked = older(service).length;
    const again = await open(service, 'AAPL', '1D');
    await zoom(again.control.chart, 100, 8);
    await travelTo(service, again.control.chart, '2022-01-10');
    assert.ok(older(service).length > asked, 'the browser asks the service');
    assert.equal(service.alpaca.calls.length, pages, 'and the service answers from SQLite');
    service.close();
  });
});

it('weekly chart: through the whole history to its first bar, and nothing is asked past it', async () => {
  const service = chartService();
  const { control } = await open(service, 'MSFT', '1W');
  const { chart } = control;
  for (let i = 0; i < 25 && day(chart.times[0]) > '2016-01-04'; i++) await drag(chart, 800, { steps: 8 });
  await settle(service);
  const weeks = grouped(daily(service, 'MSFT'), bar => bar.time - (new Date(bar.time * 1000).getUTCDay() + 6) % 7 * 86400);
  assert.equal(day(chart.times[0]), '2016-01-04');
  assert.deepEqual(chart.times, weeks.map(bar => bar.time));
  const asked = older(service).length;
  for (let i = 0; i < 4; i++) await drag(chart, 800, { steps: 8 });
  await settle(service);
  assert.equal(older(service).length, asked);
  service.close();
});

describe('chart service cleanup', () => {
  it('removes its own temporary directory, also when closing fails or is repeated', () => {
    const service = chartService();
    assert.ok(existsSync(service.file));
    service.close();
    service.close();
    assert.equal(existsSync(dirname(service.file)), false);

    const failing = chartService();
    failing.pilot.close = () => { throw new Error('pilot close failed'); };
    assert.throws(() => failing.close(), /pilot close failed/);
    failing.close();
    assert.equal(existsSync(dirname(failing.file)), false);
    assert.throws(() => failing.store.head('AAPL', 1), 'the store is closed too');
  });

  it('leaves a path given by the caller in place', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eagle-borrowed-'));
    try {
      const service = chartService({ path: join(dir, 'history.sqlite') });
      service.close();
      service.close();
      assert.ok(existsSync(service.file));
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});

describe('intraday charts', () => {
  for (const [symbol, timeframe, size, session] of [['AAPL', '1m', 1, 'Regular'], ['AAPL', '1m', 1, 'Extended'], ['NVDA', '5m', 5, 'Regular'], ['BTCUSD', '1h', 60, 'Regular'], ['ETHUSD', '30m', 30, 'Regular']] as const) {
    it(`${symbol} ${timeframe} ${session}: across sessions and weekends, turning back and forth`, async () => {
      const service = chartService();
      const { control } = await open(service, symbol, timeframe, { session });
      const { chart } = control;
      await zoom(chart, 100, 14);
      const start = chart.timeScale.count;
      for (const px of [800, 850, 800, -500, 800, -300, 850, 850]) await drag(chart, px, { steps: 7 });
      await settle(service);
      assert.ok(chart.timeScale.count > start * 1.5, 'the history grew');
      const base = symbol.endsWith('USD') ? symbol.slice(0, 3) + '/USD' : symbol;
      assertBars(chart, intraday(service, base, size, session === 'Extended'), `${symbol} ${timeframe}`);
      if (symbol === 'BTCUSD') assert.ok(chart.times.some(time => new Date(time * 1000).getUTCDay() === 6), 'weekends included');
      service.close();
    });
  }
});

describe('studies', () => {
  const kinds: IndicatorKind[] = ['volume', 'rsline', 'bb', 'rsi', 'atr', 'kma', 'macd', 'adr', 'visibleProfile', 'supertrend', 'keltner', 'donchian', 'hma', 'stochastic', 'obv', 'cci', 'dema'];
  const all = [...([['sma', 200], ['ema', 21], ['ema', 65]] as const).map(([kind, period]) => ({ ...newIndicator(kind, kind + period), period })), ...kinds.map(kind => newIndicator(kind, kind))];
  const values = (chart: Chart) => chart.panes.map(pane => pane.series.map(series => series.data.map(item => 'value' in item ? item.value : item.close)));
  for (const count of [5, 10, 20]) it(`${count} studies after a trip hold the values of a full computation over the same bars`, async () => {
    const service = chartService();
    const indicators = all.slice(0, count);
    const trip = await open(service, 'AAPL', '1D', { indicators });
    const { chart } = trip.control;
    await zoom(chart, 100, 8);
    await travelTo(service, chart, '2021-06-01');
    const [times, travelled] = [chart.times.slice(), values(chart)];
    assert.ok(times.length > 1200);
    await trip.view.unmount();
    // Mounted again, the panel gets all those bars at once from the cache.
    const whole = await open(service, 'AAPL', '1D', { indicators });
    assert.deepEqual(whole.control.chart.times, times);
    assert.deepEqual(values(whole.control.chart), travelled);
    service.close();
  });
});

describe('histories with an end, gaps and failures', () => {
  it('a recent listing shows its bars and asks for nothing before them', async () => {
    const service = chartService({ market: { listed: { ZYME: '2026-06-01' } } });
    const { control } = await open(service, 'ZYME', '1D');
    const asked = older(service).length;
    for (let i = 0; i < 4; i++) await drag(control.chart, 800, { steps: 8 });
    await settle(service);
    assert.equal(older(service).length, asked);
    assert.equal(day(control.chart.times[0]), '2026-06-01');
    service.close();
  });

  it('minutes without trades stay empty', async () => {
    const service = chartService({ market: { thin: ['SAFT'] } });
    const { control } = await open(service, 'SAFT', '5m');
    for (let i = 0; i < 6; i++) await drag(control.chart, 850, { steps: 8 });
    await settle(service);
    assertBars(control.chart, intraday(service, 'SAFT', 5), 'SAFT');
    service.close();
  });

  it('while the service fails the bars stay and it is not asked over and over; Retry goes on from there', async () => {
    const service = chartService();
    const { control } = await open(service, 'ZTS', '1D');
    const { chart } = control;
    const count = chart.timeScale.count, asked = older(service).length;
    service.state.fail = true;
    for (let i = 0; i < 14; i++) await drag(chart, 850, { steps: 8 });
    await wait(300);
    assert.equal(chart.timeScale.count, count);
    const failed = older(service).length - asked;
    assert.ok(failed >= 1 && failed <= 5, `${failed} requests to a service that fails`);
    service.state.fail = false;
    await act(async () => (document.querySelector('.chart-history-note button') as HTMLButtonElement).click());
    await settle(service);
    assert.ok(chart.timeScale.count > count);
    assert.deepEqual(closed(chart).map(bar => bar.time), daily(service, 'ZTS').slice(-closed(chart).length).map(bar => bar.time));
    service.close();
  });
});

describe('changes in the middle of a load', () => {
  for (const change of ['ticker', 'timeframe'] as const) it(`another ${change} while older bars are on their way shows only its own`, async () => {
    const service = chartService();
    const { control } = await open(service, 'AAPL', '1D');
    await zoom(control.chart, 100, 14);
    let release = () => {};
    service.state.hold = new Promise<void>(resolve => { release = resolve; });
    for (let i = 0; i < 6; i++) await drag(control.chart, 850, { steps: 8 });
    assert.ok(service.state.pending > 0, 'a request is out');
    await act(async () => { if (change === 'ticker') control.setSymbol('NVDA'); else control.setTimeframe('1W'); });
    release();
    await settle(service);
    const { chart } = control;
    if (change === 'ticker') assertBarsClosed(service, chart, 'NVDA');
    else assert.ok(chart.times.every(time => new Date(time * 1000).getUTCDay() === 1), 'weeks only');
    service.close();
  });
  const assertBarsClosed = (service: Service, chart: Chart, symbol: string) => {
    const official = new Map(daily(service, symbol).map(bar => [bar.time, bar.close]));
    for (const bar of closed(chart)) assert.ok(Math.abs(bar.close! - official.get(bar.time)!) < 1e-6, `${symbol} ${day(bar.time)}`);
  };

  it('zooming in and out while they arrive keeps the zoom and the newest bar in place', async () => {
    const service = chartService();
    const { control } = await open(service, 'AAPL', '1D');
    const { chart } = control;
    service.state.delayMs = 120;
    for (const [delta, times] of [[100, 12], [-100, 4], [100, 10], [-100, 6]] as const) {
      await zoom(chart, delta, times);
      const view = [chart.timeScale.spacing, chart.timeScale.rightOffset];
      await wait(60);
      assert.deepEqual([chart.timeScale.spacing, chart.timeScale.rightOffset], view);
    }
    await settle(service);
    assertBarsClosed(service, chart, 'AAPL');
    service.close();
  });
});

it('a chart moved by the one it is synchronized with loads its own history and stays where it was put', async () => {
  const service = chartService();
  const { all } = await open(service, 'AAPL', '1D', { charts: 2 });
  const [lead, follower] = all();
  const count = follower.timeScale.count;
  lead.el.dispatchEvent(new MouseEvent('pointerenter'));
  await zoom(lead, 100, 10);
  for (let i = 0; i < 3; i++) await drag(lead, 850, { steps: 8 });
  await settle(service);
  assert.ok(follower.timeScale.count > count);
  assert.deepEqual([follower.timeScale.spacing, follower.timeScale.rightOffset], [lead.timeScale.spacing, lead.timeScale.rightOffset]);
  service.close();
});

it('a long trip makes room by dropping series no chart shows, the oldest used first, and never the bars on screen', async () => {
  const service = chartService();
  const other = await open(service, 'MSFT', '1D');
  await other.view.unmount();
  const recent = await open(service, 'NVDA', '1D');
  await recent.view.unmount();
  configureHistoryCache({ maxBars: 2600 });
  const { control } = await open(service, 'AAPL', '1D');
  await zoom(control.chart, 100, 10);
  await travelTo(service, control.chart, '2021-06-01');
  const stats = historyCacheStats();
  assert.ok(stats.bars <= 2600);
  assert.ok(!stats.keys.includes('MSFT|1D'));
  assertBars(control.chart, [...daily(service, 'AAPL'), ...shownBars(control.chart).filter(bar => day(bar.time) === '2026-12-08') as Bar[]], 'AAPL');
  service.close();
});

it('a trip longer than the whole cache goes on, within its limit, and coming back is right too', async () => {
  const service = chartService();
  configureHistoryCache({ maxBars: 1300 });
  const { control } = await open(service, 'AAPL', '1D');
  const { chart } = control;
  await zoom(chart, 100, 4);
  const official = daily(service, 'AAPL');
  const check = (label: string) => {
    assert.ok(historyCacheStats().bars <= 1300, `${label}: ${historyCacheStats().bars} bars held`);
    const shown = closed(chart).map(bar => bar.time);
    assert.deepEqual(shown, official.map(bar => bar.time).filter(time => time >= shown[0] && time <= shown.at(-1)!), label + ': none missing or repeated');
  };
  await travelTo(service, chart, '2018-01-10');
  check('there');
  await travelTo(service, chart, '2024-01-10', -800);
  check('back');
  service.close();
});
