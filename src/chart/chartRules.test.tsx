// The chart rules of docs/requirements.md ("Gráfico — regras comuns aos 20 timeframes") through the real flow:
// ChartPanel in pilot mode, the browser cache, the route, the pilot and SQLite, over an Alpaca stand-in.
import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import ChartPanel from './ChartPanel.tsx';
import { Chart } from './engine/chart.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, TIMEFRAMES } from './chartSettings.ts';
import type { ChartSettings, Timeframe } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import type { ChartViews, SavedChartView } from './chartView.ts';
import { timeframeStart } from './demoBars.ts';
import type { Bar } from './demoBars.ts';
import { configureHistoryCache, historyPilot, historyTimeframesFor } from './historyPilot.ts';
import { configureLiveSessions } from './liveSession.ts';
import { isIntraday, timeframeCount } from './timeframes.ts';
import { chartService, et, settle, shownBars } from '../../test/chartFlow.mjs';
import { SESSIONS } from '../../test/alpacaMarket.mjs';
import { noticeResponse } from '../../server/historyRoute.mjs';
import { chartNoticeStats, type ChartNotice } from './historyNotices.ts';

type Service = ReturnType<typeof chartService>;
type Shown = ReturnType<typeof shownBars>[number];
const SIP_DELAY = 16 * 60_000;
const closeOf = new Map(SESSIONS.map(session => [session.day, session.close]));
const dayOf = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

/** A chart panel as the dashboard holds it: its symbol, settings and saved views by interval. */
type Control = {
  chart?: Chart;
  views: ChartViews;
  setSymbol: (symbol: string) => void;
  setTimeframe: (timeframe: Timeframe) => void;
  setSession: (session: 'Regular' | 'Extended') => void;
};
function panel(symbol: string, timeframe: Timeframe, { views = {}, session = 'Regular', indicators = DEFAULT_CHART.indicators }:
  { views?: ChartViews; session?: 'Regular' | 'Extended'; indicators?: ChartSettings['indicators'] } = {}) {
  const control = { views } as Control;
  function Panel() {
    const [current, setSymbol] = useState(symbol);
    const [settings, setSettings] = useState<ChartSettings>({ ...DEFAULT_CHART, timeframe, indicators,
      appearance: { ...DEFAULT_CHART.appearance, advanced: { ...DEFAULT_CHART.appearance.advanced, session } } });
    const [views, setViews] = useState<ChartViews>(control.views);
    control.views = views;
    control.setSymbol = setSymbol;
    control.setTimeframe = value => setSettings(item => ({ ...item, timeframe: value }));
    control.setSession = value => setSettings(item => ({ ...item, appearance: { ...item.appearance,
      advanced: { ...item.appearance.advanced, session: value } } }));
    return <ChartPanel symbol={current} header={() => null} settings={settings} library={DEFAULT_CHART_LIBRARY}
      update={async patch => { setSettings(patch); return true; }} updateLibrary={() => {}} panelId="rules" syncGroup={new ChartSyncGroup()}
      views={views} saveView={(view: SavedChartView) => setViews(item => ({ ...item, [view.interval]: view }))} />;
  }
  return { control, element: <Panel /> };
}

/** Opens a panel on the service; `control.chart` is the panel's chart once it has bars. */
async function open(service: Service, symbol: string, timeframe: Timeframe, options?: Parameters<typeof panel>[2]) {
  mock.method(globalThis, 'fetch', service.fetch);
  const setTimes = mock.method(Chart.prototype, 'setTimes');
  const { control, element } = panel(symbol, timeframe, options);
  const view = await render(element);
  await settle(service);
  Object.defineProperty(control, 'chart', { get: () => setTimes.mock.calls.at(-1)?.this as Chart | undefined });
  return { control, view };
}

const notice = () => [...document.querySelectorAll('.chart-history-status [role=status], .chart-history-note [role=status]')]
  .map(item => item.textContent).join(' | ');

// --- The reference: the stand-in's minutes and days, grouped here by the rules, apart from the app's code. ---

/** Minute bars of a symbol up to the service clock (less the SIP delay), sessions `fromDay` to `toDay`. */
const minutes = (service: Service, symbol: string, fromDay: string, toDay: string) =>
  service.alpaca.chartBars(symbol, '1Min', fromDay, toDay, service.clock.t - SIP_DELAY) as Bar[];

function combine(bars: Bar[]): Bar {
  return { time: bars[0].time, open: bars[0].open, close: bars.at(-1)!.close, high: Math.max(...bars.map(bar => bar.high)),
    low: Math.min(...bars.map(bar => bar.low)), volume: bars.reduce((sum, bar) => sum + bar.volume, 0) };
}
function groupBy(bars: Bar[], start: (bar: Bar) => number | undefined) {
  const groups = new Map<number, Bar[]>();
  for (const bar of bars) {
    const time = start(bar);
    if (time !== undefined) groups.set(time, [...groups.get(time) ?? [], bar]);
  }
  return new Map([...groups].map(([time, members]) => [time, { ...combine(members), time }]));
}
/**
 * Intraday bars: regular bars anchored at 9:30 and cut at the close, extended ones from 4:00 to the end of the
 * post-market; 8h and 12h make one regular bar per session.
 */
function intradayReference(service: Service, symbol: string, timeframe: Timeframe, extended: boolean, fromDay: string) {
  const size = timeframeCount(timeframe) * (timeframe.endsWith('h') ? 60 : 1);
  const today = dayOf(Date.parse(new Date(service.clock.t).toLocaleString('sv-SE', { timeZone: 'America/New_York' }).slice(0, 10) + 'T00:00:00Z') / 1000);
  return groupBy(minutes(service, symbol, fromDay, today), bar => {
    const day = Math.floor(bar.time / 86400) * 86400;
    const minute = (bar.time - day) / 60;
    const close = closeOf.get(dayOf(bar.time))!;
    const [open, end] = extended ? [240, close + 240] : [570, close];
    if (minute < open || minute >= end) return undefined;
    return day + (open + Math.floor((minute - open) / size) * size) * 60;
  });
}
/** Daily bars: the official ones of the closed sessions and the provisional one of the session in progress. */
function dailyReference(service: Service, symbol: string) {
  const today = new Date(service.clock.t - 5 * 3600_000).toISOString().slice(0, 10);
  const official = service.alpaca.chartBars(symbol, '1Day', '2016-01-01', today, service.clock.t) as Bar[];
  const session = minutes(service, symbol, today, today);
  const regular = session.filter(bar => (bar.time % 86400) / 60 >= 570);
  const days = [...official];
  if (closeOf.has(today) && regular.length && official.at(-1)!.time < Date.parse(today + 'T00:00:00Z') / 1000) {
    days.push({ ...combine(regular), time: Date.parse(today + 'T00:00:00Z') / 1000, volume: session.reduce((sum, bar) => sum + bar.volume, 0) });
  }
  return days;
}
function reference(service: Service, symbol: string, timeframe: Timeframe, extended = false, fromDay = '2026-09-01') {
  if (isIntraday(timeframe)) return intradayReference(service, symbol, timeframe, extended, fromDay);
  const days = dailyReference(service, symbol);
  return timeframe === '1D' ? new Map(days.map(bar => [bar.time, bar])) : groupBy(days, bar => timeframeStart(bar.time, timeframe as never));
}

const close = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
/**
 * Every bar on the chart is the reference bar of the same time, drawn with the same prices, in order and with no
 * reference bar missing between the first and the last one.
 */
function assertShowsReference(shown: Shown[], expected: Map<number, Bar>, label: string) {
  assert.ok(shown.length, `${label}: bars on the chart`);
  for (const bar of shown) {
    const want = expected.get(bar.time);
    assert.ok(want, `${label}: ${new Date(bar.time * 1000).toISOString()} is a bar of the reference`);
    for (const field of ['open', 'high', 'low', 'close', 'volume'] as const) {
      assert.ok(close(bar[field], want[field]), `${label}: ${field} of ${new Date(bar.time * 1000).toISOString()} ${bar[field]} ≠ ${want[field]}`);
    }
    assert.deepEqual(bar.drawn, [bar.open, bar.high, bar.low, bar.close], `${label}: the drawn candle is the bar`);
  }
  const times = [...expected.keys()].filter(time => time >= shown[0].time && time <= shown.at(-1)!.time);
  assert.deepEqual(shown.map(bar => bar.time), times, `${label}: no bar missing or repeated`);
}

// --- Gestures, as the engine receives them. ---
const wheel = (chart: Chart, init: WheelEventInit) => act(async () => {
  chart.el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 300, clientY: 200, ...init }));
});
const axisDrag = async (chart: Chart, dy: number) => {
  const x = chart.plotLeft + chart.plotWidth + 10;
  const send = (type: string, y: number) => chart.el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }), { pointerId: 1 }));
  await act(async () => { send('pointerdown', 150); send('pointermove', 150 + dy); send('pointerup', 150 + dy); });
};
const gestureSaved = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 160)); });
const viewOf = (chart: Chart) => ({ spacing: chart.timeScale.spacing, rightOffset: chart.timeScale.rightOffset });
const timeAtX = (chart: Chart, x: number) => chart.timeAt(Math.round(chart.timeScale.xToIndex(x)));
const priceRange = (chart: Chart) => [chart.panes[0].scale.yToPrice(0), chart.panes[0].scale.yToPrice(300)];

describe('the 20 timeframes of the Eagle', () => {
  it('are open to every symbol of the catalog, through the chart search and the history route', () => {
    assert.equal(historyPilot, true);
    assert.deepEqual([...historyTimeframesFor('ZTS')].sort(), TIMEFRAMES.map(item => item.id).sort());
    assert.equal(TIMEFRAMES.length, 20);
  });

  for (const { id: timeframe } of TIMEFRAMES) {
    it(`${timeframe}: loads, groups and draws the bars, keeps the view as older bars arrive and restores it`, async () => {
      const service = chartService();
      const { control, view } = await open(service, 'ZTS', timeframe);
      const chart = control.chart!;
      const expected = reference(service, 'ZTS', timeframe);
      const first = shownBars(chart);
      assertShowsReference(first, expected, `${timeframe} open`);
      // The newest bar is the session in progress: the forming bar or the provisional daily bar inside its period.
      assert.equal(first.at(-1)!.time, [...expected.keys()].at(-1), `${timeframe}: the newest bar is the current one`);
      const limited = /History starts/.test(notice());
      if (!isIntraday(timeframe)) assert.ok(first.length >= 300 || limited, `${timeframe}: 300 bars, or the start of the history`);
      // A new panel follows the newest bar with the Eagle's default space after it.
      assert.equal(chart.timeScale.rightOffset, chart.timeScale.options.rightOffset, `${timeframe}: the default space on the right`);

      // Zoom and space on the right, saved and restored by a new panel.
      await wheel(chart, { deltaY: -240 });
      await gestureSaved();
      const followed = control.views[timeframe]!;
      assert.ok(followed, `${timeframe}: the view is saved`);
      await view.unmount();
      configureHistoryCache({ reset: true });
      const again = await open(service, 'ZTS', timeframe, { views: control.views });
      const restored = again.control.chart!;
      assert.equal(followed.follow, true, `${timeframe}: a zoom at the newest bar follows it`);
      {
        const width = restored.timeScale.width / restored.timeScale.spacing - restored.timeScale.rightOffset;
        assert.ok(Math.abs(width - followed.bars) < 0.05 && Math.abs(restored.timeScale.rightOffset - followed.offset) < 0.05,
          `${timeframe}: the same extent and space on the right at the newest bar (${width} ${restored.timeScale.rightOffset} vs ${followed.bars} ${followed.offset})`);
      }

      // A manual price scale, then a scroll towards older bars until the chart asks for them.
      await axisDrag(restored, 60);
      assert.equal(restored.panes[0].scale.autoScale, false);
      service.state.delayMs = 120;
      const asked = service.requests.length;
      for (let step = 0; step < 40 && (step < 2 || service.requests.length === asked && !/History starts/.test(notice())); step++) {
        await wheel(restored, { deltaY: -restored.timeScale.width * 0.3, shiftKey: true });
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
      }
      if (service.requests.length > asked) {
        const before = { view: viewOf(restored), x: [100, 500, 900].map(x => timeAtX(restored, x)), prices: priceRange(restored),
          bars: new Map(shownBars(restored).map(bar => [bar.time, bar])) };
        await settle(service);
        const after = shownBars(restored);
        assert.ok(after.length > before.bars.size, `${timeframe}: older bars arrived`);
        // The bars on screen stay under the same pixels; a pixel left of the loaded bars gets the older bar that arrives.
        const kept = [100, 500, 900].filter((_, i) => before.x[i] !== undefined);
        assert.ok(kept.length, `${timeframe}: bars on screen before the older ones arrive`);
        assert.deepEqual(kept.map(x => timeAtX(restored, x)), before.x.filter(time => time !== undefined), `${timeframe}: the same bars under the same pixels`);
        assert.equal(restored.timeScale.spacing, before.view.spacing, `${timeframe}: the same zoom`);
        assert.equal(restored.panes[0].scale.autoScale, false, `${timeframe}: the price scale stays manual`);
        assert.deepEqual(priceRange(restored).map(value => +value.toFixed(6)), before.prices.map(value => +value.toFixed(6)), `${timeframe}: with the same prices`);
        // Formed bars never change when older history arrives (2D, 3D, 2W and the months included).
        for (const bar of after) {
          const old = before.bars.get(bar.time);
          if (old && bar.time !== after.at(-1)!.time) assert.deepEqual(bar, old, `${timeframe}: ${new Date(bar.time * 1000).toISOString()} unchanged`);
        }
        assertShowsReference(after, expected, `${timeframe} after the older bars`);
      } else {
        assert.match(notice(), /History starts/, `${timeframe}: no older bar to ask for`);
      }
      await gestureSaved();
      const detached = again.control.views[timeframe]!;
      assert.equal(detached.follow, false, `${timeframe}: a view of older bars is saved by its dates`);
      await again.view.unmount();
      const third = await open(service, 'ZTS', timeframe, { views: again.control.views });
      const placed = third.control.chart!;
      const anchor = placed.indexAtTime(detached.anchorTime!);
      assert.ok(Math.abs(placed.timeScale.indexToX(anchor) / placed.timeScale.width - detached.anchorPosition!) < 0.01,
        `${timeframe}: the saved date at the same position`);
      service.close();
    });
  }
});


/** Every set of bars ChartPanel gives the chart, with the symbol the panel showed at that moment. */
function recordShown(current: () => string) {
  const original = Chart.prototype.setBarSource;
  const sets: { symbol: string; bars: Shown[] }[] = [];
  mock.method(Chart.prototype, 'setBarSource', function (this: Chart, source: Parameters<Chart['setBarSource']>[0]) {
    const bars = this.times.map((time, index) => ({ time, ...(source?.(index) ?? {}) }) as Shown);
    sets.push({ symbol: current(), bars });
    return original.call(this, source);
  });
  return sets;
}
/**
 * True when every bar is the reference bar of the same time (OHLC and volume). The newest one may still lack the
 * session in progress, which arrives on its own request.
 */
const matches = (bars: Shown[], expected: Map<number, Bar>) => bars.every((bar, i) => {
  const want = expected.get(bar.time);
  return !!want && (i === bars.length - 1 || (['open', 'high', 'low', 'close', 'volume'] as const).every(field => close(bar[field], want[field])));
});
const visibleLowHigh = (chart: Chart) => {
  const { from, to } = chart.timeScale.visibleDataRange();
  const bars = shownBars(chart).slice(from, to + 1);
  return [Math.min(...bars.map(bar => bar.low!)), Math.max(...bars.map(bar => bar.high!))];
};
const axis = (chart: Chart) => [chart.panes[0].scale.yToPrice(chart.panes[0].height), chart.panes[0].scale.yToPrice(0)];

describe('switching the ticker and the timeframe', () => {
  it('shows only the bars of the ticker on screen, keeps the manual scale manual and frames it on the new prices', async () => {
    const service = chartService();
    let symbol = 'ZTS';
    const sets = recordShown(() => symbol);
    const { control } = await open(service, 'ZTS', '1W');
    const chart = control.chart!;
    await axisDrag(chart, 80);
    assert.equal(chart.panes[0].scale.autoScale, false);
    // Tickers with other price levels, movement and volume; BRK-A is read under its Alpaca symbol BRK.A.
    for (const [ticker, history] of [['AAPL', 'AAPL'], ['BRK-A', 'BRK.A'], ['CMCSA', 'CMCSA'], ['ZTS', 'ZTS']]) {
      service.state.headDelayMs = 80;
      symbol = ticker;
      await act(async () => control.setSymbol(ticker));
      // While a new ticker loads, no bar of the previous one stays, and the axis takes no drag (the fix of 71fd1af).
      // ZTS, back from the browser cache, is drawn at once.
      if (ticker !== 'ZTS') {
        assert.equal(chart.times.length, 0, `${ticker}: nothing on screen while it loads`);
        const during = axis(chart);
        await axisDrag(chart, 40);
        assert.deepEqual(axis(chart), during, `${ticker}: no drag on the empty axis`);
      }
      await settle(service);
      const expected = reference(service, history, '1W');
      const shown = shownBars(chart);
      assertShowsReference(shown, expected, ticker);
      assert.ok(shown.length >= 300 || /History starts/.test(notice()), `${ticker}: 300 weeks or the start of the history`);
      assert.equal(chart.panes[0].scale.autoScale, false, `${ticker}: the scale stays manual`);
      const [low, high] = visibleLowHigh(chart);
      const [bottom, top] = axis(chart);
      assert.ok(bottom < high && top > low, `${ticker}: the manual scale is framed on the new prices (${bottom}–${top} for ${low}–${high})`);
      const framed = axis(chart);
      await axisDrag(chart, 40);
      assert.notDeepEqual(axis(chart), framed, `${ticker}: a drag works once the bars are on screen`);
    }
    for (const set of sets.filter(item => item.bars.length)) {
      const history = set.symbol === 'BRK-A' ? 'BRK.A' : set.symbol;
      assert.ok(matches(set.bars, reference(service, history, '1W')), `bars given to the chart under ${set.symbol} are ${set.symbol}'s`);
    }
    assert.ok(service.requests.some(params => params.get('symbol') === 'BRK.A') && !service.requests.some(params => params.get('symbol') === 'BRK-A'));
    service.close();
  });

  it('carries the visible bars and the space on the right to a timeframe without a saved view, and restores a saved one', async () => {
    const service = chartService();
    const { control } = await open(service, 'ZTS', '1D');
    const chart = control.chart!;
    await wheel(chart, { deltaY: 200 });
    await gestureSaved();
    const daily = control.views['1D']!;
    const extent = (item: Chart) => [+(item.timeScale.width / item.timeScale.spacing - item.timeScale.rightOffset).toFixed(2), +item.timeScale.rightOffset.toFixed(2)];
    const shown = extent(chart);
    for (const timeframe of ['1W', '4h', '2D'] as Timeframe[]) {
      await act(async () => control.setTimeframe(timeframe));
      await settle(service);
      assert.deepEqual(extent(chart), shown, `${timeframe}: the same visible bars and space on the right`);
    }
    await wheel(chart, { deltaY: -300 });
    await gestureSaved();
    const twoDays = extent(chart);
    await act(async () => control.setTimeframe('1D'));
    await settle(service);
    assert.deepEqual(extent(chart), [daily.bars, daily.offset], '1D: its saved view');
    await act(async () => control.setTimeframe('2D'));
    await settle(service);
    assert.deepEqual(extent(chart), twoDays, '2D: its saved view');
    service.close();
  });

  it('reuses the history: the daily timeframes share the daily bars, Regular and Extended share the 30m bars', async () => {
    const service = chartService();
    const { control } = await open(service, 'ZTS', '1M');
    for (const timeframe of ['1W', '2D', '1D', '3D', '2W'] as Timeframe[]) {
      const asked = service.requests.length;
      await act(async () => control.setTimeframe(timeframe));
      await settle(service);
      assert.equal(service.requests.length, asked, `${timeframe}: the daily bars of 1M cover it`);
    }
    await act(async () => control.setTimeframe('4h'));
    await settle(service);
    const intervals = new Set(service.requests.map(params => params.get('interval')));
    const alpaca = service.alpaca.calls.length;
    const asked = service.requests.length;
    await act(async () => control.setSession('Extended'));
    await settle(service);
    assert.equal(service.requests.length, asked, 'Extended needs fewer 30m bars per candle: nothing new');
    assert.equal(service.alpaca.calls.length, alpaca);
    await act(async () => control.setSession('Regular'));
    await settle(service);
    assert.deepEqual(new Set(service.requests.map(params => params.get('interval'))), intervals, 'the same series, no other base');
    assert.equal(service.alpaca.calls.length, alpaca, 'Alpaca is not called again');
    service.close();
  });
});

describe('periods, sessions and the bar in progress', () => {
  it('replaces the provisional daily bar with the official one once, in W and M, without counting its volume twice', async () => {
    const service = chartService();
    for (const timeframe of ['1W', '1M'] as Timeframe[]) {
      const during = await open(service, 'ZTS', timeframe);
      const forming = shownBars(during.control.chart!).at(-1)!;
      assert.ok(close(forming.volume, reference(service, 'ZTS', timeframe).get(forming.time)!.volume), `${timeframe}: the provisional day counted once`);
      await during.view.unmount();
    }
    // After the post-market and the publication margin the session is stored and the official daily bar replaces it.
    service.clock.t = et('2026-12-08', '21:00');
    for (const timeframe of ['1W', '1M'] as Timeframe[]) {
      configureHistoryCache({ reset: true });
      configureLiveSessions({ reset: true });
      const after = await open(service, 'ZTS', timeframe);
      const bars = shownBars(after.control.chart!);
      const expected = reference(service, 'ZTS', timeframe);
      assertShowsReference(bars, expected, `${timeframe} official`);
      const days = service.alpaca.chartBars('ZTS', '1Day', '2026-11-01', '2026-12-08', service.clock.t) as Bar[];
      const period = days.filter(day => timeframeStart(day.time, timeframe as never) === bars.at(-1)!.time);
      assert.equal(period.at(-1)!.time, Date.parse('2026-12-08T00:00:00Z') / 1000, 'the official bar of the 8th');
      assert.equal(bars.at(-1)!.volume, period.reduce((sum, day) => sum + day.volume, 0), `${timeframe}: the volume of the official days, once`);
      await after.view.unmount();
    }
    service.close();
  });

  for (const timeframe of ['4h', '6h', '8h', '12h'] as Timeframe[]) {
    it(`${timeframe}: cuts Regular and Extended bars at the session limits, across daylight saving time and an early close`, async () => {
      const service = chartService();
      // A view of 26 October to 30 November: the change of daylight saving time (1 November) and the early close (27th).
      const anchorTime = Date.parse('2026-11-13T09:30:00Z') / 1000;
      const view: SavedChartView = { symbol: 'ZTS', interval: timeframe, follow: false, bars: 120, offset: 0,
        from: Date.parse('2026-10-26T04:00:00Z') / 1000, to: Date.parse('2026-11-30T16:00:00Z') / 1000, anchorTime, anchorPosition: 0.5 };
      for (const session of ['Regular', 'Extended'] as const) {
        configureHistoryCache({ reset: true });
        const { view: mounted, control } = await open(service, 'ZTS', timeframe, { views: { [timeframe]: view }, session });
        const extended = session === 'Extended';
        const bars = shownBars(control.chart!);
        assertShowsReference(bars, reference(service, 'ZTS', timeframe, extended), `${timeframe} ${session}`);
        const onDay = (day: string) => bars.filter(bar => dayOf(bar.time) === day).map(bar => bar.time % 86400 / 60);
        for (const day of ['2026-10-30', '2026-11-02', '2026-11-27']) assert.ok(onDay(day).length, `${timeframe} ${session}: bars on ${day}`);
        // The same wall-clock starts before and after the change of daylight saving time.
        assert.deepEqual(onDay('2026-10-30'), onDay('2026-11-02'), `${timeframe} ${session}: the same clock across daylight saving time`);
        const first = extended ? 240 : 570;
        const size = timeframeCount(timeframe) * 60;
        assert.ok(onDay('2026-11-02').every(minute => (minute - first) % size === 0 || !extended && minute === first),
          `${timeframe} ${session}: anchored at ${first / 60}:00`);
        // No bar crosses the session: on the early close the last one starts before 13:00 (17:00 extended).
        assert.ok(Math.max(...onDay('2026-11-27')) < (extended ? 1020 : 780), `${timeframe} ${session}: cut at the early close`);
        if (!extended && timeframeCount(timeframe) >= 8) assert.deepEqual(onDay('2026-11-27'), [570], `${timeframe}: one bar a session`);
        await mounted.unmount();
      }
      service.close();
    });
  }
});

describe('representative histories', () => {
  it('long history: 12M from the first session of 2016', async () => {
    const service = chartService();
    const { control } = await open(service, 'ZTS', '12M');
    const bars = shownBars(control.chart!);
    assertShowsReference(bars, reference(service, 'ZTS', '12M'), '12M');
    assert.deepEqual(bars.map(bar => dayOf(bar.time).slice(0, 4)), Array.from({ length: 11 }, (_, i) => String(2016 + i)));
    assert.match(notice(), /History starts 2016-01-04/);
    service.close();
  });

  it('short history: a symbol listed on 20 November shows what exists and where it starts', async () => {
    const service = chartService({ market: { listed: { ZYME: '2026-11-20' } } });
    for (const timeframe of ['1D', '1W', '4h'] as Timeframe[]) {
      configureHistoryCache({ reset: true });
      const { control, view } = await open(service, 'ZYME', timeframe);
      const bars = shownBars(control.chart!);
      assertShowsReference(bars, reference(service, 'ZYME', timeframe), `ZYME ${timeframe}`);
      assert.match(notice(), /History starts 2026-11-20/, `${timeframe}: the first session, not the period`);
      await view.unmount();
    }
    service.close();
  });

  it('low liquidity: minutes without trades make no bar, in the bases and in the grouped timeframes', async () => {
    for (const [timeframe, session] of [['5m', 'Regular'], ['30m', 'Regular'], ['1h', 'Extended'], ['1D', 'Regular']] as const) {
      const service = chartService({ market: { thin: ['SAFT'] } });
      configureHistoryCache({ reset: true });
      const { control, view } = await open(service, 'SAFT', timeframe, { session });
      assertShowsReference(shownBars(control.chart!), reference(service, 'SAFT', timeframe, session === 'Extended'), `SAFT ${timeframe} ${session}`);
      await view.unmount();
      service.close();
    }
  });

  it('a split adjusts every bar on screen, the grouped ones included', async () => {
    const service = chartService({ market: { state: { split: { symbol: 'ZTS', date: '2026-11-16', factor: 4, on: false } } } });
    const daily = await open(service, 'ZTS', '1D');
    await daily.view.unmount();
    // The split takes effect; the weekly chart needs days older than the stored head, and the range reveals it.
    service.alpaca.state.split.on = true;
    const weekly = await open(service, 'ZTS', '1W');
    assertShowsReference(shownBars(weekly.control.chart!), reference(service, 'ZTS', '1W'), 'adjusted weeks');
    await act(async () => weekly.control.setTimeframe('1D'));
    await settle(service);
    assertShowsReference(shownBars(weekly.control.chart!), reference(service, 'ZTS', '1D'), 'adjusted days');
    service.close();
  });

  it('a provider failure keeps the bars on screen and lets the user try again', async () => {
    const service = chartService();
    service.state.fail = true;
    const { control } = await open(service, 'ZTS', '1D');
    assert.match(notice(), /Could not load historical bars/);
    service.state.fail = false;
    await act(async () => (document.querySelector('.chart-history-status button') as HTMLButtonElement).click());
    await settle(service);
    const chart = control.chart!;
    const loaded = shownBars(chart).length;
    assert.ok(loaded > 0);
    // Older bars fail: the loaded ones stay, with the notice and Retry.
    service.state.fail = true;
    for (let step = 0; step < 60 && !/Could not load older bars/.test(notice()); step++) {
      await wheel(chart, { deltaY: -chart.timeScale.width, shiftKey: true });
      await settle(service, { min: 2 });
    }
    assert.match(notice(), /Could not load older bars/);
    assert.equal(shownBars(chart).length, loaded, 'the loaded bars stay');
    service.state.fail = false;
    await act(async () => (document.querySelector('.chart-history-note button') as HTMLButtonElement).click());
    await settle(service);
    assert.ok(shownBars(chart).length > loaded, 'Retry brings the older bars');
    assertShowsReference(shownBars(chart), reference(service, 'ZTS', '1D'), 'after Retry');
    service.close();
  });

});

describe('relative strength through the flow', () => {
  it('RS line intraday: a thinly traded asset is compared with the benchmark bar of the same time', async () => {
    const service = chartService({ market: { thin: ['SAFT'] } });
    const rs = { ...DEFAULT_CHART.indicators[0], id: 'rs', kind: 'rsline' as const, rs: (await import('./studySettings.ts')).defaultRs() };
    const { control } = await open(service, 'SAFT', '30m', { indicators: [rs] });
    const chart = control.chart!;
    const bars = shownBars(chart);
    assertShowsReference(bars, reference(service, 'SAFT', '30m'), 'SAFT 30m');
    const benchmark = reference(service, 'SPY', '30m');
    const line = chart.panes.find(pane => pane !== chart.panes[0] && pane.series.length === 3)!.series[0];
    const values = line.data.map(item => (item as { value: number }).value);
    assert.equal(values.length, bars.length);
    // The asset trades at a few minutes of some sessions: each RS value uses SPY's bar of the same time.
    const ratio = (i: number) => bars[i].close! / benchmark.get(bars[i].time)!.close;
    const valid = values.map((value, i) => [value, i] as const).filter(([value]) => Number.isFinite(value));
    assert.ok(valid.length > 10);
    const [base, j] = valid[0];
    for (const [value, i] of valid) assert.ok(close(value / base, ratio(i) / ratio(j)), `RS at ${new Date(bars[i].time * 1000).toISOString()}`);
    service.close();
  });
});

// --- Notices: what the panel says, and what it records on the service's SQLite. ---

/** Routes the chart's notices to the service's route over the same SQLite; returns the ones posted. */
function withNotices(service: Service) {
  const posted: ChartNotice[] = [];
  const inner = service.fetch;
  service.fetch = async (url: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(url), 'http://localhost').pathname !== '/api/chart-notice') return inner(url as string, init);
    posted.push(JSON.parse(String(init?.body)));
    const { status, body } = noticeResponse(service.store, String(init?.body));
    return new Response(body, { status });
  };
  return posted;
}
const alpacaCalls = (service: Service) => service.alpaca.calls.length;

describe('history notices through the flow', () => {
  afterEach(() => { chartNoticeStats({ reset: true }); });

  it('tells and records an opening that ended without bars, daily and intraday, apart from a load', async () => {
    const service = chartService({ market: { empty: ['ZWS'] } });
    const posted = withNotices(service);
    const { control } = await open(service, 'ZWS', '1D');
    assert.equal(notice(), 'No 1D bars for ZWS');
    assert.equal(document.querySelector('.chart-history-status button'), null, 'nothing to retry');
    await act(async () => control.setTimeframe('5m'));
    await settle(service);
    assert.equal(notice(), 'No 5m bars for ZWS', 'an intraday opening without bars ends too');
    await act(async () => control.setTimeframe('2W'));
    await settle(service);
    assert.equal(notice(), 'No 2W bars for ZWS');
    const calls = alpacaCalls(service);
    assert.deepEqual(posted.map(item => [item.kind, item.timeframe, item.base, item.range, item.reason]), [
      ['empty', '1D', '1D', 'head', 'no-bars'], ['empty', '5m', '5m', 'head', 'no-bars'], ['empty', '2W', '1D', 'head', 'no-bars']]);
    const rows = service.store.notices({ kind: 'empty' });
    assert.equal(rows.length, 3);
    assert.ok(rows.every(row => row.ticker === 'ZWS' && row.symbol === 'ZWS' && row.count === 1 && row.first === row.last));
    // Back to 1D: the empty head is in the browser cache, nothing is asked, and the same notice is not sent again.
    await act(async () => control.setTimeframe('1D'));
    await settle(service);
    assert.equal(notice(), 'No 1D bars for ZWS');
    assert.equal(posted.length, 3);
    assert.equal(alpacaCalls(service), calls, 'no query to Alpaca for a notice');
    // Another page: the service counts the repeat on the same row.
    chartNoticeStats({ reset: true });
    await cleanup();
    configureHistoryCache({ reset: true });
    await open(service, 'ZWS', '1D');
    const [daily] = service.store.notices({ kind: 'empty', limit: 3 }).filter(row => row.timeframe === '1D');
    assert.equal(daily.count, 2);
    assert.ok(daily.last >= daily.first);
    service.close();
  });

  it('records a failed opening and a failed scroll as failures with their reason, and not a load in progress or the end of history', async () => {
    const service = chartService({ market: { listed: { ZYME: '2026-06-01' } } });
    const posted = withNotices(service);
    service.alpaca.state.failWith = 403;
    const { control } = await open(service, 'BRK-A', '1h');
    assert.equal(notice(), 'Could not load historical bars');
    assert.deepEqual(posted.map(item => [item.kind, item.ticker, item.symbol, item.timeframe, item.base, item.range, item.reason]),
      [['failure', 'BRK-A', 'BRK.A', '1h', '30m', 'head', 'alpaca-http-403']]);
    service.alpaca.state.failWith = undefined;
    service.clock.t += 5 * 60_000;
    await act(async () => (document.querySelector('.chart-history-status button') as HTMLButtonElement).click());
    await settle(service);
    const chart = control.chart!;
    const loaded = shownBars(chart).length;
    assert.ok(loaded > 0, 'Retry loads the bars');
    // A scroll whose older bars fail keeps the bars and records the failure with the date asked.
    service.alpaca.state.failWith = 500;
    for (let step = 0; step < 80 && !/Could not load older bars/.test(notice()); step++) {
      await wheel(chart, { deltaY: -chart.timeScale.width, shiftKey: true });
      await settle(service, { min: 2 });
    }
    assert.match(notice(), /Could not load older bars/);
    assert.ok(shownBars(chart).length >= loaded);
    const scroll = posted.at(-1)!;
    assert.equal(scroll.kind, 'failure');
    assert.match(scroll.range, /^before \d{4}-\d{2}-\d{2}$/);
    assert.equal(scroll.reason, 'alpaca-http-500');
    service.alpaca.state.failWith = undefined;
    await cleanup();
    // A short history scrolled to its start: the normal end, no notice.
    const before = posted.length;
    const opened = await open(service, 'ZYME', '1D');
    const short = opened.control.chart!;
    for (let step = 0; step < 40 && !/History starts/.test(notice()); step++) {
      await wheel(short, { deltaY: -short.timeScale.width, shiftKey: true });
      await settle(service, { min: 2 });
    }
    assert.match(notice(), /History starts 2026-06-01/);
    assert.equal(posted.length, before, 'the end of history is no notice');
    assert.deepEqual(service.store.notices({ kind: 'empty' }), []);
    service.close();
  });

  it('a load cancelled by a ticker switch is not a failure, and the new ticker shows only its own bars', async () => {
    const service = chartService();
    const posted = withNotices(service);
    service.state.headDelayMs = 300;
    const { control } = await open(service, 'ZTS', '1D');
    await act(async () => control.setSymbol('AAPL'));
    await act(async () => control.setSymbol('ZD'));
    await settle(service);
    const shown = shownBars(control.chart!);
    assert.ok(shown.length > 0);
    assert.ok(matches(shown, reference(service, 'ZD', '1D')), 'ZD bars under ZD');
    assert.deepEqual(posted, []);
    service.close();
  });
});
