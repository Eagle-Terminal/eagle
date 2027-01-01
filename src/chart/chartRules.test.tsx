// The chart rules of docs/requirements.md ("Gráfico — regras comuns aos 20 timeframes") through the real flow:
// ChartPanel, the browser cache, the route, the pilot and SQLite, over an Alpaca stand-in.
import { byLabel, cleanup, click, dispatch, key, render, setBox } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import ChartPanel from './ChartPanel.tsx';
import { Chart } from './engine/chart.ts';
import { newScript, projectKey } from '../builder/scripts.ts';
import { builderPineSession, type BuilderPineRequest } from './builderPineRuntime.ts';
import { visibleBuilderResults } from './builderPine.ts';
import { PineDraw } from '../builder/pineDraw.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, TIMEFRAMES, availableIndicator, indicatorLabel, indicatorVisible, newBuilderIndicator, newIndicator } from './chartSettings.ts';
import type { ChartSettings, Timeframe } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import { Series } from './engine/model.ts';
import { drawHistogramBases, drawSeries } from './engine/render/seriesRender.ts';
import { indicatorWarmup } from './chartView.ts';
import type { ChartViews, SavedChartView } from './chartView.ts';
import { timeframeStart } from './barAggregation.ts';
import type { Bar } from './barAggregation.ts';
import { configureHistoryCache, historySymbolFor, historyTimeframesFor } from './historyPilot.ts';
import { configureLiveSessions, refreshLiveSessions } from './liveSession.ts';
import { isIntraday, timeframeCount } from './timeframes.ts';
import { chartService, et, settle, shownBars } from '../../test/chartFlow.mjs';
import { CRYPTO_START, SESSIONS } from '../../test/alpacaMarket.mjs';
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
  setType: (type: ChartSettings['type']) => void;
  setTimeframe: (timeframe: Timeframe) => void;
  setSession: (session: 'Regular' | 'Extended') => void;
  setAdvanced: (patch: Record<string, number | string | boolean>) => void;
};
function panel(symbol: string, timeframe: Timeframe, { views = {}, session = 'Regular', indicators = DEFAULT_CHART.indicators, advanced = {}, scale = 'linear', dataBar }:
  { views?: ChartViews; session?: 'Regular' | 'Extended'; indicators?: ChartSettings['indicators'];
    advanced?: Record<string, number | string | boolean>; scale?: ChartSettings['appearance']['scale']; dataBar?: ChartSettings['appearance']['dataBar'] } = {}) {
  const control = { views } as Control;
  function Panel() {
    const [current, setSymbol] = useState(symbol);
    const [settings, setSettings] = useState<ChartSettings>({ ...DEFAULT_CHART, timeframe, indicators,
      appearance: { ...DEFAULT_CHART.appearance, scale, dataBar, advanced: { ...DEFAULT_CHART.appearance.advanced, session, ...advanced } } });
    const [views, setViews] = useState<ChartViews>(control.views);
    control.views = views;
    control.setSymbol = setSymbol;
    control.setType = type => setSettings(item => ({ ...item, type }));
    control.setTimeframe = value => setSettings(item => ({ ...item, timeframe: value }));
    control.setSession = value => setSettings(item => ({ ...item, appearance: { ...item.appearance,
      advanced: { ...item.appearance.advanced, session: value } } }));
    control.setAdvanced = patch => setSettings(item => ({ ...item, appearance: { ...item.appearance,
      advanced: { ...item.appearance.advanced, ...patch } } }));
    return <ChartPanel symbol={current} header={({ open }) => <button type="button" aria-label="Open chart settings"
      onClick={event => open('settings', event.currentTarget)} />} settings={settings} library={DEFAULT_CHART_LIBRARY}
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

/** The stand-in's symbol of a ticker (BTCUSD → BTC/USD). A crypto pair follows the UTC day, with no SIP delay. */
const symbolOf = (ticker: string) => historySymbolFor(ticker) ?? ticker;
const isCrypto = (ticker: string) => symbolOf(ticker).includes('/');
const utcToday = (service: Service) => new Date(service.clock.t).toISOString().slice(0, 10);
/** Minute bars of a symbol up to the service clock (less the SIP delay), sessions `fromDay` to `toDay`. */
const minutes = (service: Service, symbol: string, fromDay: string, toDay: string) =>
  service.alpaca.chartBars(symbolOf(symbol), '1Min', fromDay, toDay, service.clock.t - (isCrypto(symbol) ? 0 : SIP_DELAY)) as Bar[];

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
  // A crypto pair: buckets of the UTC clock from midnight, every day.
  if (isCrypto(symbol)) return groupBy(minutes(service, symbol, fromDay, utcToday(service)), bar => Math.floor(bar.time / (size * 60)) * size * 60);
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
  if (isCrypto(symbol)) {
    // The days over by now, and today so far from its minutes: prices and volume of every minute of the UTC day.
    const today = utcToday(service);
    const days = service.alpaca.chartBars(symbolOf(symbol), '1Day', CRYPTO_START, today, service.clock.t) as Bar[];
    const session = minutes(service, symbol, today, today);
    return session.length ? [...days, { ...combine(session), time: Date.parse(today + 'T00:00:00Z') / 1000 }] : days;
  }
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
  return timeframe === '1D' ? new Map(days.map(bar => [bar.time, bar])) : groupBy(days, bar => timeframeStart(bar.time, timeframe as never, isCrypto(symbol)));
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

// ChartPanel debounces for 120 ms and may defer the write to an idle
// callback. Observe the committed revision after React has flushed it.
async function waitForSavedView(control: Control, timeframe: Timeframe, previous?: SavedChartView) {
  const deadline = performance.now() + 1500;
  do {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    const saved = control.views[timeframe];
    if (saved && saved !== previous) return saved;
  } while (performance.now() < deadline);
  assert.fail(timeframe + ': no new saved chart view after the gesture');
}
const viewOf = (chart: Chart) => ({ spacing: chart.timeScale.spacing, rightOffset: chart.timeScale.rightOffset });
const timeAtX = (chart: Chart, x: number) => chart.timeAt(Math.round(chart.timeScale.xToIndex(x)));
const priceRange = (chart: Chart) => [chart.panes[0].scale.yToPrice(0), chart.panes[0].scale.yToPrice(300)];

it('shows and saves a separate right margin only in Static mode', async () => {
  let saved = DEFAULT_CHART;
  function Panel() {
    const [settings, update] = useState(DEFAULT_CHART);
    return <ChartPanel symbol={null} header={({ open, timeControls }) => <>{timeControls}<button type="button"
      aria-label="Open chart settings" onClick={event => open('settings', event.currentTarget)} /></>}
      settings={settings} library={DEFAULT_CHART_LIBRARY} update={async patch => {
        saved = patch(settings);
        update(saved);
        return true;
      }} updateLibrary={() => {}} panelId="static" syncGroup={new ChartSyncGroup()} />;
  }
  await render(<Panel/>);
  await click(byLabel('Open chart settings'));
  const mode = document.querySelector<HTMLSelectElement>('[aria-label="Chart settings"] select')!;
  const margin = () => document.querySelector<HTMLInputElement>('[data-setting-key="staticRightMargin"] input');
  assert.equal(margin(), null);
  async function setMode(value: string) {
    mode.value = value;
    await dispatch(mode, new window.Event('change', { bubbles: true }));
  }
  await setMode('static');
  assert.equal(margin()?.closest('label')?.previousElementSibling, mode.closest('label'));
  margin()!.value = '12';
  await dispatch(margin()!, new window.FocusEvent('focusout', { bubbles: true }));
  assert.equal(saved.staticRightMargin, 12);
  assert.equal(saved.appearance.advanced?.rightMargin, DEFAULT_CHART.appearance.advanced?.rightMargin);
  await setMode('interactive');
  assert.equal(margin(), null);
  await setMode('static');
  assert.equal(margin()?.value, '12');
});

it('isolates an indicator settings failure and retries without replacing the chart', async t => {
  const service = chartService();
  t.after(() => service.close());
  const indicator = newIndicator('ema', 'ema');
  const { control } = await open(service, 'AAPL', '1D', { indicators: [indicator] });
  const chart = control.chart!;
  const label = indicatorLabel(indicator);
  const anchor = byLabel(label, chart.el);
  const menu = () => byLabel(label + ' settings');
  const openMenu = () => dispatch(anchor, new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await openMenu();
  await key(menu(), 'Escape');

  const position = mock.method(anchor, 'getBoundingClientRect', () => { throw new Error('Settings positioning failed'); });
  await openMenu();
  const fallback = document.querySelector<HTMLElement>('[role="alert"]')!;
  assert.match(fallback.textContent!, /Could not open indicator settings/);
  assert.ok(chart.el.isConnected);
  assert.equal(control.chart, chart);
  position.mock.restore();
  await click(fallback.querySelector('button')!);
  assert.ok(menu().querySelector('input'));
  await key(menu(), 'Escape');
  assert.equal(control.chart, chart);
});

it('restores the interactive margin on screen when leaving Static at the latest bar', async () => {
  const service = chartService();
  try {
    const { control } = await open(service, 'AAPL', '1D', { advanced: { rightMargin: 10 } });
    const scale = control.chart!.timeScale;
    await click(byLabel('Open chart settings'));
    const mode = document.querySelector<HTMLSelectElement>('[aria-label="Chart settings"] select')!;
    mode.value = 'static';
    await dispatch(mode, new window.Event('change', { bubbles: true }));
    const input = document.querySelector<HTMLInputElement>('[data-setting-key="staticRightMargin"] input')!;
    input.value = '0';
    await dispatch(input, new window.FocusEvent('focusout', { bubbles: true }));
    assert.equal(scale.rightOffset, 0);
    for (const timeframe of ['1W', '1D'] as const) {
      await act(async () => control.setTimeframe(timeframe));
      await settle(service);
      assert.equal(scale.rightOffset, 0, timeframe);
    }
    mode.value = 'interactive';
    await dispatch(mode, new window.Event('change', { bubbles: true }));
    await settle(service);
    assert.equal(scale.rightOffset, 10);
  } finally { service.close(); }
});

it('keeps Builder colors through chart type changes and waits for the first paint of a new timeframe', async t => {
  const service = chartService();
  const script = newScript('Indicator', [], 'indicator("Color", overlay=true)\nbarcolor(close > open ? #00FF00 : #FF6347)');
  const worker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const saved = localStorage.getItem(projectKey);
  t.after(() => {
    if (worker) Object.defineProperty(globalThis, 'Worker', worker);
    else Reflect.deleteProperty(globalThis, 'Worker');
    if (saved === null) localStorage.removeItem(projectKey);
    else localStorage.setItem(projectKey, saved);
    service.close();
  });
  localStorage.setItem(projectKey, JSON.stringify([script]));
  let release: (() => void) | undefined;
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: class {
    run = builderPineSession();
    onmessage?: (event: { data: ReturnType<typeof this.run> }) => void;
    postMessage(request: BuilderPineRequest) {
      const finish = () => this.onmessage?.({ data: this.run(request) });
      if (request.timeframe === '1W') release = finish;
      else queueMicrotask(finish);
    }
    terminate() {}
  } });
  const indicator = newBuilderIndicator(script);
  const { control } = await open(service, 'AAPL', '1D', { indicators: [indicator] });
  const label = indicatorLabel(indicator);
  await dispatch(byLabel(label, control.chart!.el), new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await act(async () => { await import('./BuilderInputs.tsx'); });
  const settings = byLabel(label + ' settings');
  assert.match(settings.textContent!, /This indicator uses the current chart interval/);
  await key(settings, 'Escape');
  const price = () => control.chart!.panes[0].series.find(series => series.isOhlc)!;
  const colors = price().data.map(bar => bar.color);
  assert.ok(colors.length > 0 && colors.every(Boolean));
  for (const type of ['candlestick', 'classicHlc', 'ohlc', 'candlestick'] as const) {
    await act(async () => control.setType(type));
    assert.equal(price().type, type);
    assert.deepEqual(price().data.map(bar => bar.color), colors);
  }
  await act(async () => control.setTimeframe('1W'));
  await settle(service);
  assert.ok(release, 'the weekly bars reached the indicator worker');
  assert.equal(price().data.length, 0, 'unpainted weekly bars must not appear while the worker is pending');
  await act(async () => release!());
  assert.ok(price().data.length > 0 && price().data.every(bar => bar.color));
  await act(async () => control.setTimeframe('1D'));
  await settle(service);
  assert.ok(price().data.length > 0 && price().data.every(bar => bar.color));
});

it('opens each Add section and the full settings dialog from a viewport-sized chart', async t => {
  const service = chartService();
  t.after(() => service.close());
  const { control } = await open(service, 'AAPL', '1D', { indicators: [] });
  const chart = control.chart!;
  setBox(chart.el, window.innerWidth, window.innerHeight);
  const sections = ['Indicators', 'Templates', 'Drawings', 'Chart Types', 'Timeframes', 'Drawings tree'];
  const rightClick = async (x: number, y: number) => dispatch(chart.el, new window.MouseEvent('contextmenu', {
    button: 2, bubbles: true, cancelable: true, clientX: x, clientY: y,
  }));
  async function choose(label: string) {
    await rightClick(window.innerWidth / 2, window.innerHeight / 2);
    const menu = byLabel('Chart actions');
    const buttons = [...menu.querySelectorAll('button')];
    assert.deepEqual(buttons.map(button => button.textContent?.trim().slice(1)), [...sections, 'Settings']);
    assert.ok(buttons.at(-1)?.previousElementSibling?.matches('hr'));
    await click(buttons.find(button => button.textContent?.endsWith(label))!);
  }
  for (const section of sections) {
    await choose(section);
    const tools = byLabel('Chart tools');
    assert.equal(byLabel('Chart tool categories', tools).querySelector('button[aria-pressed="true"]')?.textContent, section);
    assert.ok(parseFloat(tools.style.maxHeight) > 200);
    await key(tools, 'Escape');
  }
  await choose('Settings');
  const settings = byLabel('Chart settings');
  assert.equal(settings.style.maxHeight, '460px');
  assert.ok(settings.querySelector('.action-menu-scroll select'));
  assert.match(settings.textContent!, /Chart mode/);
  assert.match(settings.textContent!, /Reset Chart to Defaults/);
  await key(settings, 'Escape');
  await rightClick(window.innerWidth - 1, window.innerHeight / 2);
  assert.ok(byLabel('Price scale menu'));
  await key(byLabel('Price scale menu'), 'Escape');
  await rightClick(window.innerWidth / 2, window.innerHeight - 1);
  assert.ok(byLabel('Time scale menu'));
});

it('keeps the chart menu and the focus until a choice is saved', async () => {
  let answer = async () => false;
  await render(<ChartPanel symbol={null} header={({ open }) => <button type="button" aria-label="Open chart tools"
    onClick={event => open('picker', event.currentTarget)} />} settings={DEFAULT_CHART} library={DEFAULT_CHART_LIBRARY}
    update={() => answer()} updateLibrary={() => {}} panelId="choices" syncGroup={new ChartSyncGroup()} />);
  const menu = () => document.querySelector('[aria-label="Chart tools"]');
  const button = (text: string) => [...menu()!.querySelectorAll('button')].find(item => item.textContent === text)!;
  const anchor = byLabel('Open chart tools') as HTMLButtonElement;
  await click(anchor);
  await click(button('Chart Types'));
  await click(button('Candles'));
  assert.ok(menu());
  assert.notEqual(document.activeElement, anchor);
  answer = async () => true;
  await click(button('Candles'));
  assert.equal(menu(), null);
  assert.equal(document.activeElement, anchor);
});

it('uses minute history for opening ranges on coarser intraday charts', async () => {
  const service = chartService();
  try {
    const indicator = { ...newIndicator('openingRange', 'open-range'), study: { duration: 15, history: 1 } };
    const { control } = await open(service, 'AAPL', '30m', { indicators: [indicator] });
    assert.ok(service.requests.some(params => params.get('interval') === '1m'));
    const opening = minutes(service, 'AAPL', '2026-12-08', '2026-12-08').filter(bar => {
      const minute = (bar.time % 86400) / 60;
      return minute >= 570 && minute < 585;
    });
    assert.equal(opening.length, 15);
    assert.deepEqual(control.chart!.panes[0].segments.map(line => line.price), [
      Math.max(...opening.map(bar => bar.high)), Math.min(...opening.map(bar => bar.low)),
    ]);
  } finally { service.close(); }
});

it('renders data bar rules and legend values from loaded chart history', async () => {
  const service = chartService();
  try {
    const { control } = await open(service, 'AAPL', '1D', {
      indicators: [{ ...newIndicator('sma', 'data-sma'), period: 32, outputs: { legendValues: true } }],
      dataBar: { show: true, selected: ['dollarVolume', 'volume'], styles: {
        dollarVolume: { label: 'Turnover', rules: [{ operator: '>', value: '1K', text: '#ff0000' }] },
      } },
    });
    const chart = byLabel('Interactive chart');
    assert.doesNotMatch(chart.querySelector('.chart-data-line')!.textContent!, /Alpaca/i);
    const bar = byLabel('Chart data bar', chart);
    assert.match(bar.textContent!, /^Turnover.*Volume/);
    assert.equal(bar.querySelector('span')?.style.color, 'rgb(255, 0, 0)');
    assert.ok(control.chart!.times.length >= 32);
    assert.match(byLabel('SMA 32', chart).textContent!, /SMA 32 [0-9]/);
  } finally { service.close(); }
});

it('reorders indicator panes across price and starts a ruler with a double click', async () => {
  const service = chartService();
  try {
    const indicator = newIndicator('rsi', 'rsi');
    const { control } = await open(service, 'AAPL', '1D', {
      indicators: [newIndicator('volume', 'volume'), indicator],
    });
    const chart = control.chart!;
    const price = chart.drawings.pane!;
    const volume = chart.panes.find(pane => pane.series.some(series => series.type === 'columns'))!;
    const rsi = chart.panes.find(pane => pane !== price && pane !== volume)!;
    assert.ok(rsi);
    assert.equal((volume.series[0].data.at(-1) as { color: string }).color, '#858585');
    const controls = byLabel(`${indicatorLabel(indicator)} position`, chart.el) as HTMLElement;
    const moveUp = byLabel(`Move ${indicatorLabel(indicator)} up`, controls) as HTMLButtonElement;
    const moveDown = byLabel(`Move ${indicatorLabel(indicator)} down`, controls) as HTMLButtonElement;
    assert.equal(controls.style.top, `${100 * rsi.top / chart.height}%`);
    assert.equal(byLabel('Indicators').contains(controls), false);
    assert.equal(moveDown.disabled, true);
    assert.equal(controls.hasAttribute('data-hovered'), false);
    await dispatch(chart.el, new MouseEvent('pointermove', { bubbles: true,
      clientX: chart.plotLeft + 100, clientY: rsi.top + rsi.height / 2 }));
    assert.equal(controls.hasAttribute('data-hovered'), false);
    assert.ok(moveUp.querySelector('svg.market-watch-arrow'));
    assert.ok(moveDown.querySelector('svg.market-watch-arrow'));
    await click(moveUp);
    assert.deepEqual(chart.panes, [price, rsi, volume]);
    await click(moveUp);
    assert.deepEqual(chart.panes, [rsi, price, volume]);
    assert.equal(chart.drawings.pane, price);
    await settle(service);
    assert.equal(controls.style.top, '0%');
    assert.equal(moveUp.disabled, true);
    assert.equal(moveDown.disabled, false);
    const priceOverlay = document.querySelector<HTMLElement>('.chart-price-overlay')!;
    const navigation = byLabel('Chart navigation', chart.el) as HTMLElement;
    assert.equal(priceOverlay.style.top, `${100 * price.top / chart.height}%`);
    assert.equal(navigation.style.top, `${100 * (price.top + price.height) / chart.height}%`);
    const event = mock.fn();
    const off = chart.drawings.on(event);
    await dispatch(chart.el, new MouseEvent('dblclick', { bubbles: true, button: 0,
      clientX: chart.plotLeft + 100, clientY: price.top + price.height / 2 }));
    assert.ok(event.mock.calls.some(call => call.arguments[0]?.type === 'ruler' && call.arguments[0]?.active === true));
    off();
    await click(moveDown);
    assert.deepEqual(chart.panes, [price, rsi, volume]);
  } finally { service.close(); }
});

it('draws different OHLC stroke widths for the three thickness settings', async () => {
  const service = chartService();
  try {
    const { control } = await open(service, 'AAPL', '1D', { indicators: [] });
    const pane = control.chart!.drawings.pane!;
    const series = pane.addSeries('ohlc');
    series.setData([{ open: 10, high: 12, low: 8, close: 11 }]);
    const rect = mock.fn();
    const ctx = { fillRect: rect } as unknown as CanvasRenderingContext2D;
    const frame = { ctx, dpr: 1, from: 0, to: 0, spacing: 16, x: () => 20, y: (value: number) => 20 - value, time: { width: 28, right: 0, last: 0, spacing: 16 }, price: null, top: 0, bottom: 30 };
    const widths = (['regular', 'thin', 'ultraThin'] as const).map(barThickness => {
      rect.mock.resetCalls();
      series.applyOptions({ barThickness });
      drawSeries(frame, series);
      return rect.mock.calls[0]?.arguments[2];
    });
    assert.deepEqual(widths, [6, 3, 2]);
    pane.removeSeries(series);
  } finally { service.close(); }
});

it('keeps candle colors during wheel zoom and previews the original color again on pointer movement', async t => {
  const service = chartService();
  t.after(() => service.close());
  const { control } = await open(service, 'AAPL', '1D', { indicators: [] });
  const chart = control.chart!;
  const pane = chart.drawings.pane!;
  const price = pane.series[0];
  price.setData(price.data.map(bar => ({ ...bar, color: '#ffb000', hoverColor: null })));
  const engine = chart as unknown as { hoveredPriceBar(): number | undefined };
  const last = chart.times.length - 1;
  const point = () => ({
    clientX: chart.plotLeft + chart.timeScale.indexToX(last),
    clientY: pane.priceToY((price.data[last] as { close: number }).close),
  });
  const move = () => dispatch(chart.el, new MouseEvent('pointermove', { bubbles: true, ...point() }));
  await move();
  assert.equal(engine.hoveredPriceBar(), last);
  await wheel(chart, { deltaY: 100, ctrlKey: true, ...point() });
  assert.equal(engine.hoveredPriceBar(), undefined);
  await move();
  assert.equal(engine.hoveredPriceBar(), last);
});

it('keeps thin histogram tips on the line and small values visible at zero across zoom levels', () => {
  const values = [0.2, -0.2, 0, NaN, 30, -30];
  const series = new Series({ invalidate() {}, invalidateFrom() {} }, 'columns', { maxColumnWidth: 1 });
  series.setData(values.map(value => ({ value, color: value > 0 ? '#43a047' : '#c62828' })));
  for (const spacing of [1.3, 5, 23]) {
    const rects: Array<[number, number, number, number, string]> = [];
    const ctx = {
      save() {}, restore() {}, fillStyle: '',
      fillRect(x: number, y: number, width: number, height: number) {
        rects.push([x, y, width, height, this.fillStyle]);
      },
    } as unknown as CanvasRenderingContext2D;
    const time = { width: 240, right: 3, last: 5, spacing };
    const x = (i: number) => time.width - (time.right + time.last - i + 0.5) * spacing;
    const y = (value: number) => 50 - value;
    const frame = { ctx, dpr: 1, from: 0, to: 5, spacing, x, y, time, price: null, top: 0, bottom: 100 };
    drawSeries(frame, series);
    const stems = rects.splice(0).sort((a, b) => a[0] - b[0]);
    assert.deepEqual(stems.map(([left, base, width, height]) => [left + width / 2, base, base + height]),
      [0, 1, 4, 5].map(i => [x(i), y(0), y(values[i])]));
    drawHistogramBases(frame, series);
    assert.deepEqual(rects, [
      [Math.floor(x(0)), 49, 1, 1, '#43a047'],
      [Math.floor(x(1)), 50, 1, 1, '#c62828'],
    ]);
  }
});

it('keeps the histogram and its line together while drawings are rebuilt for older bars', () => {
  const study = { id: 'oscillator', source: 'oscillator' };
  const bars = [1, 2, 3].map(time => ({ time, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  const batch = { symbol: 'AAPL', timeframe: '1D' as const, bars, daily: bars, utc: false, extended: false, studies: [study] };
  const values = [1, -2, 3];
  const lines = (['columns', 'line'] as const).map(type => ({
    type, key: type, data: values.map(value => ({ value })), options: { color: '#ffb000', maxColumnWidth: 1 },
  }));
  const output = { lines, references: [], fills: [], tables: [], markers: [], texts: [], segments: [], boxes: [], bands: [] };
  const graphics = { draw: new PineDraw(), series: [], colors: [], plotColors: [], fills: [] };
  graphics.draw.lines.set(1, {});
  const results = new Map([[study.id, { output, graphics }]]);
  const next = { ...batch, bars: [{ ...bars[0], time: 0 }, ...bars] };
  const visible = visibleBuilderResults({ batch, results }, next).get(study.id)!;
  assert.equal(visible.graphics, undefined);
  for (const line of visible.output!.lines) assert.deepEqual(line.data.map(point => point.value), [NaN, ...values]);
  assert.equal(visibleBuilderResults({ batch, results }, { ...next, symbol: 'MSFT' }).size, 0);
});

it('keeps loaded studies while zooming and flushes the latest view before leaving', async () => {
  const service = chartService();
  const original = Object.getOwnPropertyDescriptor(window, 'requestIdleCallback');
  const callbacks: IdleRequestCallback[] = [];
  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: (callback: IdleRequestCallback) => callbacks.push(callback) });
  try {
    const saved: SavedChartView = { symbol: 'AAPL', interval: '1D', follow: true, bars: 40, offset: 10, from: 0, to: 0 };
    const { control } = await open(service, 'AAPL', '1D', { views: { '1D': saved } });
    const chart = control.chart!;
    const studies = [...chart.panes[0].series.slice(1), ...chart.panes[1].series].map(series => mock.method(series, 'setData'));
    assert.ok(studies.length >= 3);
    const spacing = chart.timeScale.spacing;
    await wheel(chart, { deltaY: 100 });
    await gestureSaved();
    assert.ok(chart.timeScale.spacing < spacing);
    assert.equal(callbacks.length, 1);
    assert.equal(control.views['1D'], saved);
    assert.ok(studies.every(study => study.mock.callCount() === 0));

    await wheel(chart, { deltaY: 100 });
    await gestureSaved();
    assert.equal(callbacks.length, 2);
    await act(async () => callbacks[0]({ didTimeout: false, timeRemaining: () => 10 }));
    assert.equal(control.views['1D'], saved);
    await dispatch(window, new window.Event('pagehide'));
    assert.ok(control.views['1D']!.bars > saved.bars);
    assert.ok(studies.every(study => study.mock.callCount() === 0));
  } finally {
    if (original) Object.defineProperty(window, 'requestIdleCallback', original);
    else Reflect.deleteProperty(window, 'requestIdleCallback');
    service.close();
  }
});

it('keeps the chart and its studies intact when the new ticker repeats the live bars after a zoom', async () => {
  const service = chartService();
  try {
    const saved: SavedChartView = { symbol: 'AAPL', interval: '1D', follow: true, bars: 40, offset: 10, from: 0, to: 0 };
    const { control } = await open(service, 'AAPL', '1D', { views: { '1D': saved } });
    await act(async () => control.setSymbol('AVGO'));
    await settle(service);
    const chart = control.chart!;
    await wheel(chart, { deltaY: 100 });
    await gestureSaved();
    const zoom = viewOf(chart);
    const timeline = chart.times;
    const series = chart.panes.flatMap(pane => pane.series);
    assert.ok(timeline.length > 40 && series.length >= 4);
    const data = series.map(line => line.data);

    await act(async () => { await refreshLiveSessions(); });
    await settle(service);
    assert.equal(chart.times, timeline, 'the same bars do not replace the timeline');
    assert.deepEqual(viewOf(chart), zoom);
    series.forEach((line, index) => assert.equal(line.data, data[index], 'the same bars do not replace indicator or candle data'));
  } finally { service.close(); }
});

it('preserves and saves a zoom made before the new ticker finishes loading', async () => {
  const service = chartService();
  const head = Promise.withResolvers<void>();
  const fetch = service.fetch;
  service.fetch = async (url, init) => {
    const request = new URL(url, 'http://localhost');
    if (request.pathname === '/api/chart-history' && request.searchParams.get('symbol') === 'AVGO') await head.promise;
    return fetch(url, init);
  };
  try {
    const saved: SavedChartView = { symbol: 'AAPL', interval: '1D', follow: true, bars: 40, offset: 10, from: 0, to: 0 };
    const { control } = await open(service, 'AAPL', '1D', { views: { '1D': saved } });
    await act(async () => control.setSymbol('AVGO'));
    const chart = control.chart!;
    assert.equal(chart.times.length, 0);
    const slots = () => chart.timeScale.width / chart.timeScale.spacing;
    assert.ok(Math.abs(slots() - 50) < 0.1, 'keeps the carried zoom while waiting');
    await wheel(chart, { deltaY: 100 });
    const requested = slots();
    assert.ok(requested > 50);

    head.resolve();
    await settle(service);
    await gestureSaved();
    assert.ok(chart.times.length > 40);
    assert.ok(Math.abs(slots() - requested) < 0.1, 'applies the zoom to the loaded ticker');
    const view = control.views['1D']!;
    assert.equal(view.symbol, 'AVGO');
    assert.ok(Math.abs(view.bars + view.offset - requested) < 0.1, 'persists the zoom requested during loading');
  } finally { head.resolve(); service.close(); }
});

describe('the 20 timeframes of the Eagle', () => {
  it('are open to every symbol of the catalog, through the chart search and the history route', () => {
    for (const [ticker, expected] of [['ZTS', 'ZTS'], ['BTCUSD', 'BTC/USD']]) {
      assert.equal(historySymbolFor(ticker), expected);
      assert.deepEqual([...historyTimeframesFor(expected)].sort(), TIMEFRAMES.map(item => item.id).sort());
    }
    assert.equal(TIMEFRAMES.length, 20);
  });

  // A stock on a Tuesday session, and a crypto pair on a Sunday: its UTC days, weekends included.
  for (const ticker of ['ZTS', 'BTCUSD']) for (const { id: timeframe } of TIMEFRAMES) {
    it(`${ticker === 'ZTS' ? '' : ticker + ' '}${timeframe}: loads, groups and draws the bars, keeps the view as older bars arrive and restores it`, async () => {
      const service = chartService(ticker === 'ZTS' ? {} : { at: Date.parse('2026-12-13T15:00:00Z') });
      const { control, view } = await open(service, ticker, timeframe);
      const chart = control.chart!;
      const expected = reference(service, ticker, timeframe);
      const first = shownBars(chart);
      assertShowsReference(first, expected, `${timeframe} open`);
      // The newest bar is the session in progress: the forming bar or the provisional daily bar inside its period.
      assert.equal(first.at(-1)!.time, [...expected.keys()].at(-1), `${timeframe}: the newest bar is the current one`);
      const limited = /History starts/.test(notice());
      if (!isIntraday(timeframe)) assert.ok(first.length >= 300 || limited, `${timeframe}: 300 bars, or the start of the history`);
      // A new panel follows the newest bar with the Eagle's default space after it: 10 bars.
      assert.equal(chart.timeScale.options.rightOffset, 10);
      assert.equal(chart.timeScale.rightOffset, 10, `${timeframe}: the default space on the right`);

      // Zoom and space on the right, saved and restored by a new panel.
      await wheel(chart, { deltaY: -240 });
      const followed = await waitForSavedView(control, timeframe);
      assert.ok(followed, `${timeframe}: the view is saved`);
      await view.unmount();
      configureHistoryCache({ reset: true });
      const again = await open(service, ticker, timeframe, { views: control.views });
      const restored = again.control.chart!;
      assert.equal(followed.follow, true, `${timeframe}: a zoom at the newest bar follows it`);
      {
        const width = restored.timeScale.width / restored.timeScale.spacing - restored.timeScale.rightOffset;
        assert.ok(Math.abs(width - followed.bars) < 0.05 && Math.abs(restored.timeScale.rightOffset - followed.offset) < 0.05,
          `${timeframe}: the same extent and space on the right at the newest bar (${width} ${restored.timeScale.rightOffset} vs ${followed.bars} ${followed.offset})`);
      }

      // A manual price scale, then a scroll towards older bars until the chart asks for them. The older bars are held
      // until the test has looked at the chart: a timer alone let them in during a slow step of the scroll.
      await axisDrag(restored, 60);
      assert.equal(restored.panes[0].scale.autoScale, false);
      let release = () => {};
      service.state.hold = new Promise<void>(resolve => { release = resolve; });
      const asked = service.requests.length;
      // A crypto pair shows every bar of its first block (no session to leave out): more steps reach its end.
      for (let step = 0; step < 80 && (step < 2 || service.requests.length === asked && !/History starts/.test(notice())); step++) {
        await wheel(restored, { deltaY: -restored.timeScale.width * 0.3, shiftKey: true });
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
      }
      if (service.requests.length > asked) {
        const before = { view: viewOf(restored), x: [100, 500, 900].map(x => timeAtX(restored, x)), prices: priceRange(restored),
          bars: new Map(shownBars(restored).map(bar => [bar.time, bar])) };
        release();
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
        release();
        assert.match(notice(), /History starts/, `${timeframe}: no older bar to ask for`);
      }
      const detached = await waitForSavedView(again.control, timeframe, followed);
      assert.equal(detached.follow, false, `${timeframe}: a view of older bars is saved by its dates`);
      assert.equal(detached.scale, 'manual', `${timeframe}: with the manual price scale`);
      await again.view.unmount();
      // A new page (F5): the present, with the configured space and the saved zoom, and the manual scale back.
      configureHistoryCache({ reset: true });
      const third = await open(service, ticker, timeframe, { views: again.control.views });
      const placed = third.control.chart!;
      const ts = placed.timeScale;
      assert.equal(shownBars(placed).at(-1)!.time, [...expected.keys()].at(-1), `${timeframe}: F5 goes to the newest bar`);
      assert.ok(Math.abs(ts.rightOffset - ts.options.rightOffset) < 1e-9, `${timeframe}: with the configured space`);
      assert.ok(Math.abs(ts.width / ts.spacing - detached.bars) < 0.05, `${timeframe}: and the saved zoom`);
      assert.equal(placed.panes[0].scale.autoScale, false, `${timeframe}: the price scale stays manual`);
      const [low, high] = axis(placed);
      const newest = shownBars(placed).at(-1)!;
      assert.ok(newest.low! >= low - 1e-9 && newest.high! <= high + 1e-9, `${timeframe}: the newest bar fits`);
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
/** Bar slots across the plot (the zoom) and a view placed as a gesture would leave it. */
const slotsOf = (chart: Chart) => chart.timeScale.width / chart.timeScale.spacing;
const placeAt = (chart: Chart, space: number, slots: number) => act(async () => {
  chart.setViewport({ spacing: chart.timeScale.width / slots, rightOffset: space });
  chart.emitView();
});

describe('switching the ticker and the timeframe', () => {
  it('shows only the bars of the ticker on screen, keeps the manual scale manual and frames it on the new prices', async () => {
    const service = chartService();
    let symbol = 'ZTS';
    const sets = recordShown(() => symbol);
    const { control } = await open(service, 'ZTS', '1W');
    const chart = control.chart!;
    await axisDrag(chart, 80);
    assert.equal(chart.panes[0].scale.autoScale, false);
    // A zoom of 150 bar slots and a space of 20 bars chosen by hand: both stay on every switch in the tab.
    await placeAt(chart, 20, 150);
    await gestureSaved();
    // Tickers with other price levels, movement and volume; BF-B is read under its Alpaca symbol BF.B.
    for (const [ticker, history] of [['AAPL', 'AAPL'], ['BF-B', 'BF.B'], ['CMCSA', 'CMCSA'], ['ZTS', 'ZTS']]) {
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
      assert.ok(Math.abs(slotsOf(chart) - 150) < 0.02 && Math.abs(chart.timeScale.rightOffset - 20) < 0.01,
        `${ticker}: the same zoom and space (${slotsOf(chart)} slots, ${chart.timeScale.rightOffset} after the newest bar)`);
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
      const history = set.symbol === 'BF-B' ? 'BF.B' : set.symbol;
      assert.ok(matches(set.bars, reference(service, history, '1W')), `bars given to the chart under ${set.symbol} are ${set.symbol}'s`);
    }
    assert.ok(service.requests.some(params => params.get('symbol') === 'BF.B') && !service.requests.some(params => params.get('symbol') === 'BF-B'));
    service.close();
  });

  it('carries the visible bars and the space on the right to another timeframe, also to one with a saved view', async () => {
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
    assert.notDeepEqual(twoDays, [daily.bars, daily.offset]);
    await act(async () => control.setTimeframe('1D'));
    await settle(service);
    assert.deepEqual(extent(chart), twoDays, '1D: the view on screen, not its saved one');
    service.close();
  });

  it('another timeframe of the same ticker keeps the exact manual range, moved with its amplitude when no bar is in it; another ticker frames it', async () => {
    const service = chartService();
    const { control } = await open(service, 'AAPL', '1D');
    const chart = control.chart!;
    const scale = chart.panes[0].scale;
    // A manual range left as a drag of the axis would leave it.
    const setRange = (low: number, high: number) => act(async () => { scale.restorePriceRange(low, high); chart.emitScale(); });
    const switchTo = async (timeframe: Timeframe) => { await act(async () => control.setTimeframe(timeframe)); await settle(service); };
    const exact = (label: string, low: number, high: number) => {
      const [bottom, top] = axis(chart);
      assert.equal(scale.autoScale, false, `${label}: manual`);
      assert.ok(near(bottom, low) && near(top, high), `${label}: ${bottom}–${top}, expected ${low}–${high}`);
    };
    // A range around the last close, cutting the bars on screen: exactly the same on 4h, whose bars on screen have other
    // prices (a range relative to them would move), and back on 1D.
    await placeAt(chart, 10, 300);
    await gestureSaved();
    await settle(service);
    const daily = visibleLowHigh(chart);
    const price = shownBars(chart).at(-1)!.close!;
    await setRange(price * 0.98, price * 1.01);
    await gestureSaved();
    await switchTo('4h');
    assert.notDeepEqual(visibleLowHigh(chart), daily, 'other prices on screen');
    exact('4h', price * 0.98, price * 1.01);
    await switchTo('1D');
    exact('1D', price * 0.98, price * 1.01);
    // A range above every bar of 1D: on 4h no bar is in it, so it moves down with the same amplitude, as little as
    // needed for the bar at the right to fit.
    const top = Math.max(...shownBars(chart).map(bar => bar.high!));
    await setRange(top * 1.5, top * 1.6);
    await gestureSaved();
    await switchTo('4h');
    const newest = shownBars(chart).at(-1)!;
    assert.equal(chart.timeScale.visibleDataRange().to, chart.times.length - 1, 'the newest bar is the one at the right');
    exact('4h, no bar in the range', newest.low!, newest.low! + top * 0.1);
    // Another ticker, with other prices: still manual, framed on its prices.
    const before = axis(chart);
    await act(async () => control.setSymbol('BRK.A'));
    await settle(service);
    const [low, high] = visibleLowHigh(chart);
    const [bottom, upper] = axis(chart);
    assert.equal(scale.autoScale, false, 'BRK.A: manual');
    assert.ok(bottom < high && upper > low && !near(bottom, before[0]), `BRK.A: framed on its prices (${bottom}–${upper} for ${low}–${high})`);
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
    assert.equal(document.querySelector('[aria-label="Intraday session"]'), null);
    await click(byLabel('Open chart settings'));
    const settings = byLabel('Chart settings');
    const session = byLabel('Session', byLabel('Extended hours', settings)) as HTMLSelectElement;
    assert.equal(session.value, 'Regular');
    assert.equal(settings.querySelector('[data-setting-key="extendedLabels"]'), null);
    session.value = 'Extended';
    await dispatch(session, new window.Event('change', { bubbles: true }));
    await settle(service);
    assert.doesNotMatch(document.querySelector('.chart-data-line')!.textContent!, /Alpaca/i);
    assert.equal(service.requests.length, asked, 'Extended needs fewer 30m bars per candle: nothing new');
    assert.equal(service.alpaca.calls.length, alpaca);
    await act(async () => control.setSession('Regular'));
    await settle(service);
    assert.deepEqual(new Set(service.requests.map(params => params.get('interval'))), intervals, 'the same series, no other base');
    assert.equal(service.alpaca.calls.length, alpaca, 'Alpaca is not called again');
    service.close();
  });
});

// --- Switching out of an older stretch: the 300-bar rule (decision of 10/12/2026). ---

/** 299th, 300th, 301st. */
const ordinal = (n: number) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : 'th');
/** Bars the panel loads before the first visible one for the default indicators, as ChartPanel counts them. */
const warmupOf = (timeframe: Timeframe) => indicatorWarmup(DEFAULT_CHART.indicators.filter(item =>
  availableIndicator(item.kind) && indicatorVisible(item, timeframe)), timeframe);
/** The rightmost bar whose centre is on the plot, and whether its right edge touches the price axis. */
const rightIndex = (chart: Chart) => Math.min(chart.times.length - 1, Math.floor(chart.timeScale.xToIndex(chart.timeScale.width) + 1e-9));
const againstAxis = (chart: Chart, index: number) =>
  near(chart.timeScale.indexToX(index) + chart.timeScale.spacing / 2, chart.timeScale.width, 1e-9);
/** A view of `slots` bars with the bar at `time` against the price axis, left as a gesture would leave it. */
const placeRight = async (chart: Chart, time: number, slots: number) => {
  await act(async () => {
    const index = chart.indexAtTime(time);
    assert.equal(chart.times[index], time, 'the bar to place is loaded');
    chart.setViewport({ spacing: chart.timeScale.width / slots, rightOffset: index - (chart.times.length - 1) });
    chart.emitView();
  });
  await gestureSaved();
};
/** Scrolls to the oldest bars loaded, as the user would, until the chart holds `time`. */
async function scrollBack(chart: Chart, service: Service, time: number) {
  for (let step = 0; step < 20 && chart.times[0] > time; step++) {
    await act(async () => {
      // 400 bars across the plot, the oldest one held at the left edge.
      chart.setViewport({ spacing: chart.timeScale.width / 400, rightOffset: 400 - (chart.times.length - 1) - 0.5 });
      chart.emitView();
    });
    await gestureSaved();
    await settle(service);
  }
  assert.ok(chart.times[0] <= time, 'the older bars are loaded');
}

describe('switching out of an older stretch: the 300-bar rule', () => {
  // Also between two crypto pairs, whose days include the weekends.
  for (const [source, destination, nth] of [['ZTS', 'AAPL', 299], ['ZTS', 'AAPL', 300], ['ZTS', 'AAPL', 301], ['ETHUSD', 'BTCUSD', 301]] as const) {
    it(`${source === 'ZTS' ? '' : `${source} to ${destination}: `}another ticker on 1D, the date on the ${ordinal(nth)} bar of the destination: ${nth > 300 ? 'the 300th' : 'the same date'} against the axis`, async () => {
      const service = chartService();
      const { control } = await open(service, source, '1D');
      const chart = control.chart!;
      const days = [...reference(service, destination, '1D').keys()];
      const date = days[days.length - nth];
      await scrollBack(chart, service, date);
      await placeRight(chart, date, 120);
      if (nth === 299) await axisDrag(chart, 60);
      await act(async () => control.setSymbol(destination));
      await settle(service);
      const right = rightIndex(chart);
      assert.equal(chart.times[right], days[days.length - Math.min(nth, 300)], 'the bar against the axis');
      if (nth === 299) {
        // A manual scale stays manual, framed on the prices of the destination on screen once its bars are in.
        assert.equal(chart.panes[0].scale.autoScale, false);
        const [low, high] = axis(chart);
        const [visibleLow, visibleHigh] = visibleLowHigh(chart);
        assert.ok(low < visibleHigh && visibleLow < high, `framed on the new prices: ${low}–${high} over ${visibleLow}–${visibleHigh}`);
      }
      assert.ok(againstAxis(chart, right), 'its right edge on the price axis');
      assert.ok(near(slotsOf(chart), 120, 1e-6), 'the zoom on screen');
      const left = Math.floor(chart.timeScale.xToIndex(0));
      assert.ok(left >= warmupOf('1D'), `the visible bars and the warm-up of the indicators are loaded (${left} before the plot)`);
      assertShowsReference(shownBars(chart), reference(service, destination, '1D'), `${destination} ${nth}`);
      if (nth === 301) {
        // Back to the present from the 300th: the bars up to the newest one are already held, nothing is asked again.
        const first = chart.times[0];
        const asked = service.requests.length;
        for (let step = 0; step < 80 && !chart.timeScale.lastCenterVisible(); step++) {
          await wheel(chart, { deltaY: chart.timeScale.width * 0.3, shiftKey: true });
          await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
        }
        await gestureSaved();
        await settle(service);
        assert.ok(chart.timeScale.lastCenterVisible(), 'the newest bar reached');
        assert.equal(newestTime(chart), days.at(-1));
        const later = service.requests.slice(asked);
        assert.ok(later.every(params => params.has('before') && Number(params.get('before')) <= first),
          `only bars older than the ones held: ${later.map(params => params.toString()).join(' | ')}`);
      }
      service.close();
    });
  }

  for (const [ticker, nth] of [['ZTS', 299], ['ZTS', 300], ['ZTS', 301], ['BTCUSD', 301]] as const) {
    it(`${ticker === 'ZTS' ? '' : ticker + ' '}1D to 1W, the date in the ${ordinal(nth)} week: the limit counts the weekly bars shown, not the daily bars behind them`, async () => {
      const service = chartService();
      const { control } = await open(service, ticker, '1D');
      const chart = control.chart!;
      const weeks = [...reference(service, ticker, '1W').keys()];
      const week = weeks[weeks.length - nth];
      // The last session of that week on 1D.
      const date = [...reference(service, ticker, '1D').keys()].filter(time => timeframeStart(time, '1W' as never, isCrypto(ticker)) === week).at(-1)!;
      await scrollBack(chart, service, date);
      await placeRight(chart, date, 120);
      await act(async () => control.setTimeframe('1W'));
      await settle(service);
      const right = rightIndex(chart);
      assert.equal(chart.times[right], weeks[weeks.length - Math.min(nth, 300)], 'the week against the axis');
      assert.ok(againstAxis(chart, right));
      assert.ok(near(slotsOf(chart), 120, 1e-6));
      assert.ok(Math.floor(chart.timeScale.xToIndex(0)) >= warmupOf('1W'), 'the visible weeks and the warm-up are loaded');
      assertShowsReference(shownBars(chart), reference(service, ticker, '1W'), `1W ${nth}`);
      service.close();
    });
  }

  // A crypto pair counts calendar days on the UTC clock: the end of the bar against the axis comes from that calendar,
  // then lands on the destination's bar that holds it, under the same limit of the 300th newest bar.
  const utcDay = (time: number) => new Date(time * 1000).getUTCDay();
  const utcIso = (time: number) => new Date(time * 1000).toISOString().slice(0, 16);
  for (const [from, nth, weekday, to, expected, label] of [
    ['2D', 2, 5, '4h', 86_400 + 20 * 3600, 'a Friday and Saturday bar lands on the 4h bar of Saturday 20:00 UTC, which ends at midnight on Sunday'],
    ['3D', 2, 6, '1D', 2 * 86_400, 'a Saturday to Monday bar, across the weekend, lands on Monday'],
    ['3D', 2, 6, '4h', 2 * 86_400 + 20 * 3600, 'a Saturday to Monday bar lands on the 4h bar of Monday 20:00 UTC'],
  ] as const) {
    it(`BTCUSD ${from} to ${to}: ${label}`, async () => {
      const service = chartService();
      const { control } = await open(service, 'BTCUSD', from);
      const chart = control.chart!;
      const start = [...reference(service, 'BTCUSD', from).keys()].filter(time => utcDay(time) === weekday).at(-nth)!;
      await placeRight(chart, start, 60);
      assert.ok(!chart.timeScale.lastCenterVisible(), 'an older stretch');
      await act(async () => control.setTimeframe(to));
      await settle(service);
      const right = rightIndex(chart);
      assert.equal(utcIso(chart.times[right]), utcIso(start + expected), 'the bar against the axis');
      assert.ok(againstAxis(chart, right), 'its right edge on the price axis');
      assert.ok(near(slotsOf(chart), 60, 1e-6), 'the zoom on screen');
      assertShowsReference(shownBars(chart), reference(service, 'BTCUSD', to), `${to} after ${from}`);
      service.close();
    });
  }

  it('ZTS to BTCUSD on 4h: the end of the ZTS bar, on the New York clock, lands on the BTCUSD bar that holds the same instant in UTC', async () => {
    const service = chartService();
    const { control } = await open(service, 'ZTS', '4h');
    const chart = control.chart!;
    // The bar of 9:30 to 13:30 ET a week back, in December (UTC−5): it ends at 18:30 UTC, inside the 16:00 UTC bar.
    const bar = [...reference(service, 'ZTS', '4h').keys()].filter(time => new Date(time * 1000).getUTCHours() === 9).at(-6)!;
    const date = new Date(bar * 1000).toISOString().slice(0, 10);
    assert.equal(date.slice(5, 7), '12');
    await placeRight(chart, bar, 60);
    await act(async () => control.setSymbol('BTCUSD'));
    await settle(service);
    const right = rightIndex(chart);
    assert.equal(utcIso(chart.times[right]), `${date}T16:00`, 'the 16:00 UTC bar against the axis');
    assert.ok(againstAxis(chart, right));
    assertShowsReference(shownBars(chart), reference(service, 'BTCUSD', '4h'), 'BTCUSD 4h');
    service.close();
  });

  it('short history out of an older stretch: 26 weekly bars that fit the zoom show whole, ending at the configured margin', async () => {
    const service = chartService({ market: { listed: { ZYME: '2026-06-15' } } });
    const { control } = await open(service, 'ZTS', '1W');
    const chart = control.chart!;
    const before = [...reference(service, 'ZTS', '1W').keys()].filter(time => time < Date.parse('2026-05-01T00:00:00Z') / 1000).at(-1)!;
    await placeRight(chart, before, 60);
    await act(async () => control.setSymbol('ZYME'));
    await settle(service);
    const weeks = [...reference(service, 'ZYME', '1W').keys()];
    assert.equal(weeks.length, 26);
    assert.deepEqual(chart.times, weeks, 'every week of ZYME');
    assert.ok(near(chart.timeScale.spacing, chart.timeScale.width / 60, 1e-9), 'the zoom of 60 bars');
    assert.ok(near(chart.timeScale.rightOffset, 10), `the configured margin (${chart.timeScale.rightOffset})`);
    assert.ok(chart.timeScale.indexToX(0) > chart.timeScale.spacing, 'the first week on screen, with room to its left');
    service.close();
  });

  it('short history out of an older stretch: 126 daily bars in a window of 80 start at the left edge, the rest to the right', async () => {
    const service0 = chartService();
    const days = [...reference(service0, 'ZTS', '1D').keys()];
    service0.close();
    const listed = new Date(days[days.length - 126] * 1000).toISOString().slice(0, 10);
    const service = chartService({ market: { listed: { ZYME: listed } } });
    const { control } = await open(service, 'ZTS', '1D');
    const chart = control.chart!;
    await placeRight(chart, days[days.length - 200], 80);
    await act(async () => control.setSymbol('ZYME'));
    await settle(service);
    const own = [...reference(service, 'ZYME', '1D').keys()];
    assert.equal(own.length, 126);
    assert.deepEqual(chart.times, own, 'the whole history of ZYME is held');
    assert.ok(near(chart.timeScale.spacing, chart.timeScale.width / 80, 1e-9), 'the zoom of 80 bars');
    assert.ok(near(chart.timeScale.indexToX(0) - chart.timeScale.spacing / 2, 0, 1e-9), 'the first bar at the left edge');
    assert.equal(rightIndex(chart), 79, 'the first 80 bars on screen');
    // Forward to the newest bar over what is held: nothing is asked again.
    const asked = service.requests.length;
    for (let step = 0; step < 40 && !chart.timeScale.lastCenterVisible(); step++) {
      await wheel(chart, { deltaY: chart.timeScale.width * 0.3, shiftKey: true });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    }
    await gestureSaved();
    await settle(service);
    assert.ok(chart.timeScale.lastCenterVisible());
    assert.deepEqual(service.requests.slice(asked).map(params => params.toString()), [], 'no request');
    service.close();
  });

  it('with the newest bar on screen, a timeframe with few bars keeps the spacing and the space, the rest of the plot empty on the left', async () => {
    const service = chartService({ market: { listed: { ZYME: '2026-11-20' } } });
    const { control } = await open(service, 'ZYME', '1D');
    const chart = control.chart!;
    await placeAt(chart, 20, 120);
    await gestureSaved();
    await act(async () => control.setTimeframe('1W'));
    await settle(service);
    const weeks = [...reference(service, 'ZYME', '1W').keys()];
    assert.equal(weeks.length, 4, 'listed on Friday 20 November: four weeks');
    assert.deepEqual(chart.times, weeks);
    assert.ok(near(chart.timeScale.spacing, chart.timeScale.width / 120, 1e-9), `the same spacing (${slotsOf(chart)} bars across)`);
    assert.ok(near(chart.timeScale.rightOffset, 20), `the space of 20 bars (${chart.timeScale.rightOffset})`);
    assert.ok(chart.timeScale.indexToX(0) > chart.timeScale.width * 0.7, 'the four weeks at the right, the plot empty to their left');
    service.close();
  });

  it('1D → 4h → 1D: the zoom and the space on screen prevail over the views saved for the destination, also before F5', async () => {
    const service = chartService();
    // Saved on an earlier page: 1D with a zoom of 90 bars, 4h and 1W with 60 and a space of 5.
    const saved = (interval: Timeframe, bars: number, offset: number): SavedChartView =>
      ({ symbol: 'ZTS', interval, follow: true, bars, offset, from: 0, to: 0 });
    const { control } = await open(service, 'ZTS', '1D', { views: { '1D': saved('1D', 80, 10), '4h': saved('4h', 55, 5), '1W': saved('1W', 55, 5) } });
    const chart = control.chart!;
    assert.ok(near(slotsOf(chart), 90), `opened with the zoom saved for 1D (${slotsOf(chart)})`);
    const newestX = () => chart.timeScale.indexToX(chart.times.length - 1);
    // A zoom of 120 bars and a space of 20 chosen by hand on 1D, then a zoom of 150 with the same space on 4h.
    await placeAt(chart, 20, 120);
    await gestureSaved();
    for (const [timeframe, slots, next] of [['4h', 120, 150], ['1D', 150, 0]] as const) {
      const x = newestX();
      await act(async () => control.setTimeframe(timeframe));
      await settle(service);
      assert.ok(near(slotsOf(chart), slots) && near(chart.timeScale.rightOffset, 20),
        `${timeframe}: the zoom of ${slots} and the space of 20 on screen (${slotsOf(chart)}, ${chart.timeScale.rightOffset})`);
      assert.ok(near(newestX(), x), `${timeframe}: the newest bar at the same place (${newestX()}, ${x})`);
      if (next) {
        await placeAt(chart, 20, next);
        await gestureSaved();
      }
    }
    // Out of an older stretch of 1D: the zoom on screen, not the one saved for 1W, its week holding the date against the axis.
    const days = [...reference(service, 'ZTS', '1D').keys()];
    const date = days[days.length - 40];
    await placeRight(chart, date, 100);
    await act(async () => control.setTimeframe('1W'));
    await settle(service);
    const right = rightIndex(chart);
    assert.equal(chart.times[right], timeframeStart(date, '1W' as never));
    assert.ok(againstAxis(chart, right));
    assert.ok(near(slotsOf(chart), 100, 1e-6), `the zoom on screen (${slotsOf(chart)})`);
    service.close();
  });
});

// --- The space after the newest bar, the opening and the session in progress (decision of 10/12/2026). ---

/** New minutes on the provider, the service's minute routine and the page's minute refresh that bring them to the chart. */
const advance = async (service: Service, minutes: number) => {
  service.clock.t += minutes * 60_000;
  await service.pilot.refreshLive();
  await act(async () => { await refreshLiveSessions(); });
  await settle(service);
};
const xOf = (chart: Chart, time: number) => chart.timeScale.indexToX(chart.indexAtTime(time));
const newestTime = (chart: Chart) => chart.times.at(-1)!;
const near = (a: number, b: number, tolerance = 1e-6) => Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b));

describe('new bars of the session in progress', () => {
  it('a space of 20 is taken up by the new bars down to the margin of 10, then the chart moves', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await placeAt(chart, 20, 120);
    await gestureSaved();
    const first = newestTime(chart);
    const x = xOf(chart, first);
    const spacing = chart.timeScale.spacing;
    for (let added = 1; added <= 13; added++) {
      const count = chart.times.length;
      await advance(service, 5);
      assert.equal(chart.times.length, count + 1, `bar ${added} arrived`);
      assert.ok(near(chart.timeScale.rightOffset, Math.max(10, 20 - added)), `after ${added}: a space of ${chart.timeScale.rightOffset}`);
      assert.equal(chart.timeScale.spacing, spacing, 'the zoom stays');
      assert.ok(near(xOf(chart, first), x - Math.max(0, added - 10) * spacing), `after ${added}: the bars ${added <= 10 ? 'stay' : 'move'}`);
    }
    assertShowsReference(shownBars(chart), reference(service, 'ZTS', '5m'), '5m with the new bars');
    service.close();
  });

  it('a space of 12 with three new bars at once ends at 10, the third one moving the chart', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await placeAt(chart, 12, 120);
    await gestureSaved();
    const first = newestTime(chart);
    const [x, count, spacing] = [xOf(chart, first), chart.times.length, chart.timeScale.spacing];
    await advance(service, 15);
    assert.equal(chart.times.length, count + 3);
    assert.ok(near(chart.timeScale.rightOffset, 10));
    assert.ok(near(xOf(chart, first), x - spacing), 'one bar of movement');
    service.close();
  });

  for (const space of [10, 7, 1]) {
    it(`a space of ${space}, not above the margin, stays as new bars arrive and the chart moves${space === 10 ? ' (a view not touched since it opened)' : ''}`, async () => {
      const service = chartService({ at: et('2026-12-08', '12:02') });
      const { control } = await open(service, 'ZTS', '5m');
      const chart = control.chart!;
      if (space !== 10) {
        await placeAt(chart, space, 120);
        await gestureSaved();
      }
      const first = newestTime(chart);
      const [x, spacing] = [xOf(chart, first), chart.timeScale.spacing];
      await advance(service, 5);
      assert.ok(near(chart.timeScale.rightOffset, space));
      assert.ok(near(xOf(chart, first), x - spacing));
      await advance(service, 10);
      assert.ok(near(chart.timeScale.rightOffset, space));
      assert.ok(near(xOf(chart, first), x - 3 * spacing));
      service.close();
    });
  }

  it('with the newest bar off screen, new bars move nothing', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await placeAt(chart, -60, 120);
    await gestureSaved();
    assert.equal(chart.timeScale.lastCenterVisible(), false);
    const before = { view: viewOf(chart), x: [100, 500, 900].map(x => timeAtX(chart, x)), count: chart.times.length };
    await advance(service, 15);
    assert.equal(chart.times.length, before.count + 3);
    assert.deepEqual([100, 500, 900].map(x => timeAtX(chart, x)), before.x, 'the same bars under the same pixels');
    assert.equal(chart.timeScale.spacing, before.view.spacing);
    service.close();
  });

  it('an update of the bar in progress moves nothing', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await placeAt(chart, 20, 120);
    await gestureSaved();
    const before = { view: viewOf(chart), last: shownBars(chart).at(-1)!, count: chart.times.length };
    await advance(service, 2); // 11:47 and 11:48 join the bar of 11:45
    const last = shownBars(chart).at(-1)!;
    assert.equal(chart.times.length, before.count);
    assert.equal(last.time, before.last.time);
    assert.ok(last.volume! > before.last.volume!, 'the bar in progress grew');
    assert.deepEqual(viewOf(chart), before.view);
    service.close();
  });

  it('a view still being placed after a ticker switch follows the same rule', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await placeAt(chart, 20, 120);
    await gestureSaved();
    await act(async () => control.setSymbol('AAPL'));
    await settle(service);
    assert.ok(near(chart.timeScale.rightOffset, 20) && near(slotsOf(chart), 120, 1e-4),
      `the zoom and the space carried over (${slotsOf(chart)} slots, ${chart.timeScale.rightOffset} after the newest bar)`);
    const first = newestTime(chart);
    const x = xOf(chart, first);
    await advance(service, 5);
    assert.ok(near(chart.timeScale.rightOffset, 19));
    assert.ok(near(xOf(chart, first), x));
    service.close();
  });
});

describe('opening the chart again (F5)', () => {
  /** The same panel on a new page: empty browser caches, the saved views from the workspace. */
  async function reload(service: Service, current: { view: { unmount: () => Promise<void> } }, views: ChartViews, options?: Parameters<typeof panel>[2]) {
    await current.view.unmount();
    configureHistoryCache({ reset: true });
    configureLiveSessions({ reset: true });
    return open(service, 'ZTS', '1D', { ...options, views });
  }

  it('from an older stretch: the present, with the configured margin and the saved zoom', async () => {
    const service = chartService();
    const first = await open(service, 'ZTS', '1D');
    const chart = first.control.chart!;
    await placeAt(chart, -150, 200);
    await settle(service);
    await gestureSaved();
    assert.equal(first.control.views['1D']!.follow, false, 'saved as an older stretch');
    const again = await reload(service, first, first.control.views);
    const placed = again.control.chart!;
    assert.equal(newestTime(placed), [...reference(service, 'ZTS', '1D').keys()].at(-1), 'the newest bar, today\'s provisional one');
    assert.ok(near(placed.timeScale.rightOffset, 10), 'the configured margin');
    assert.ok(near(slotsOf(placed), 200, 1e-3), 'the saved zoom');
    assertShowsReference(shownBars(placed), reference(service, 'ZTS', '1D'), 'F5');
    service.close();
  });

  it('keeps the zoom and sets the configured margin over a space chosen by hand', async () => {
    const service = chartService();
    const first = await open(service, 'ZTS', '1D');
    await placeAt(first.control.chart!, 25, 80);
    await gestureSaved();
    const saved = first.control.views['1D']!;
    assert.deepEqual([saved.follow, saved.bars, saved.offset], [true, 55, 25]);
    const placed = (await reload(service, first, first.control.views)).control.chart!;
    assert.ok(near(placed.timeScale.rightOffset, 10));
    assert.ok(near(slotsOf(placed), 80, 1e-3));
    service.close();
  });

  it('keeps the saved extent while the panel is resized, in the very drawing of each new width', async () => {
    const service = chartService();
    const first = await open(service, 'ZTS', '1D');
    await placeAt(first.control.chart!, 10, 80);
    await gestureSaved();
    const placed = (await reload(service, first, first.control.views)).control.chart!;
    const slots = slotsOf(placed), drawn: number[] = [];
    const engine = placed as unknown as { drawMain(strip: number | null): void; render(): void }, native = engine.drawMain;
    engine.drawMain = function (strip) { drawn.push(slotsOf(placed)); native.call(this, strip); };
    for (const width of [947, 894, 1000]) await act(async () => { placed.setSize(width, 500); engine.render(); });
    assert.equal(drawn.length, 3);
    for (const seen of drawn) assert.ok(near(seen, slots, 1e-3), `${seen} of ${slots} bars`);
    service.close();
  });

  it('an automatic price scale comes back automatic', async () => {
    const service = chartService();
    const first = await open(service, 'ZTS', '1D');
    const chart = first.control.chart!;
    await axisDrag(chart, 60);
    await gestureSaved();
    assert.equal(first.control.views['1D']!.scale, 'manual', 'a drag of the axis is saved');
    // A double click on the axis: automatic again, and saved so.
    await act(async () => { chart.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: chart.plotLeft + chart.plotWidth + 10, clientY: 150 })); });
    await gestureSaved();
    assert.equal(first.control.views['1D']!.scale, 'auto');
    const placed = (await reload(service, first, first.control.views)).control.chart!;
    assert.equal(placed.panes[0].scale.autoScale, true);
    service.close();
  });

  it('a manual price scale comes back with its range, moved or widened as little as needed for the newest bar to fit', async () => {
    const service = chartService();
    let current = await open(service, 'ZTS', '1D');
    await wheel(current.control.chart!, { deltaY: -240 });
    await gestureSaved();
    const view = current.control.views['1D']!;
    const bar = shownBars(current.control.chart!).at(-1)!;
    const [low, high] = [bar.low!, bar.high!];
    const size = high - low;
    const cases: [string, ChartSettings['appearance']['scale'], number, number, number, number][] = [
      ['the newest bar fits: the saved range', 'linear', low - 5, high + 5, low - 5, high + 5],
      ['the range above the bar: moved down with the same amplitude', 'linear', high + 10, high + 10 + 3 * size, low, low + 3 * size],
      ['the range below the bar: moved up', 'linear', low - 20 - 3 * size, low - 20, high - 3 * size, high],
      ['the bar larger than the amplitude: widened to the bar', 'linear', low + size / 4, low + size / 2, low, high],
      ['log: moved with the same ratio between top and bottom', 'log', high * 1.1, high * 1.1 * 1.5, low, low * 1.5],
    ];
    for (const [label, scale, priceLow, priceHigh, bottom, top] of cases) {
      current = await reload(service, current, { '1D': { ...view, scale: 'manual', priceLow, priceHigh } }, { scale });
      const chart = current.control.chart!;
      assert.equal(chart.panes[0].scale.autoScale, false, `${label}: manual`);
      const [shownLow, shownHigh] = axis(chart);
      assert.ok(near(shownLow, bottom) && near(shownHigh, top), `${label}: ${shownLow}–${shownHigh}, expected ${bottom}–${top}`);
      const newest = shownBars(chart).at(-1)!;
      assert.ok(near(newest.low!, low) && near(newest.high!, high), `${label}: the same newest bar`);
    }
    service.close();
  });
});

describe('a manual price scale during the session', () => {
  it('is fitted to the newest bar while the chart opens, then stays fixed as bars leave it, and a new drag works', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const first = await open(service, 'ZTS', '5m');
    await axisDrag(first.control.chart!, 60);
    await gestureSaved();
    const view = first.control.views['5m']!;
    assert.equal(view.scale, 'manual');
    const stored = shownBars(first.control.chart!).at(-1)!;
    // F5 with a narrow saved range just under the newest bar: the opening moves it up until that bar fits whole.
    await first.view.unmount();
    configureHistoryCache({ reset: true });
    configureLiveSessions({ reset: true });
    const width = stored.high! - stored.low!;
    const saved = { ...view, priceLow: stored.low! - 2 * width, priceHigh: stored.low! - width };
    const { control } = await open(service, 'ZTS', '5m', { views: { '5m': saved } });
    const chart = control.chart!;
    const newest = shownBars(chart).at(-1)!;
    assert.equal(newest.time, stored.time, 'the opening joined the session in progress: the same newest bar');
    let [low, high] = axis(chart);
    assert.equal(chart.panes[0].scale.autoScale, false, 'manual');
    assert.ok(newest.low! >= low - 1e-9 && newest.high! <= high + 1e-9, `the newest bar fits: ${newest.low}–${newest.high} in ${low}–${high}`);
    assert.ok(near(high - low, width), 'with the saved amplitude');
    const range = axis(chart);
    // Once open, the range stays as it is, while the bar in progress grows and while new bars arrive outside it.
    let outside = 0;
    for (let step = 0; step < 24 && outside < 2; step++) {
      await advance(service, step % 2 ? 4 : 1);
      const last = shownBars(chart).at(-1)!;
      if (last.low! < range[0] || last.high! > range[1]) outside++;
      assert.deepEqual(axis(chart), range, `after ${step + 1} steps (${new Date(last.time * 1000).toISOString()}): the range did not move`);
      assert.equal(chart.panes[0].scale.autoScale, false);
    }
    assert.ok(outside >= 2, 'bars arrived outside the range');
    // A drag of the axis still works.
    await axisDrag(chart, 60);
    [low, high] = axis(chart);
    assert.ok(!near(low, range[0]) || !near(high, range[1]), 'the drag changed the range');
    assert.equal(chart.panes[0].scale.autoScale, false);
    await gestureSaved();
    const dragged = axis(chart);
    await advance(service, 5);
    assert.deepEqual(axis(chart), dragged, 'and the new range stays too');
    assert.equal(control.views['5m']!.scale, 'manual');
    assert.ok(near(control.views['5m']!.priceLow!, dragged[0]) && near(control.views['5m']!.priceHigh!, dragged[1]), 'saved');
    service.close();
  });

  it('is saved as manual when bars arrive just before the save, before the next frame', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await axisDrag(chart, 60);
    await gestureSaved();
    const range = axis(chart);
    assert.equal(control.views['5m']!.scale, 'manual');
    // A scroll, a new bar of the session and the save at once (the window loses focus): no frame in between.
    await wheel(chart, { deltaY: -chart.timeScale.width * 0.05, shiftKey: true });
    const count = chart.times.length;
    service.clock.t += 5 * 60_000;
    await service.pilot.refreshLive();
    const page = chart.el.ownerDocument.defaultView!;
    await act(async () => { await refreshLiveSessions(); page.dispatchEvent(new page.Event('blur')); });
    assert.equal(chart.times.length, count + 1, 'a new bar arrived');
    const saved = control.views['5m']!;
    assert.equal(saved.scale, 'manual', 'saved with the manual scale');
    assert.ok(near(saved.priceLow!, range[0]) && near(saved.priceHigh!, range[1]), 'and its range');
    await settle(service);
    assert.deepEqual(axis(chart), range);
    service.close();
  });

  it('carried to another ticker, it is framed on the new prices while they load, then stays fixed too', async () => {
    const service = chartService({ at: et('2026-12-08', '12:02') });
    const { control } = await open(service, 'ZTS', '5m');
    const chart = control.chart!;
    await axisDrag(chart, 60);
    await gestureSaved();
    await act(async () => control.setSymbol('AAPL'));
    await settle(service);
    const range = axis(chart);
    const newest = shownBars(chart).at(-1)!;
    assert.equal(chart.panes[0].scale.autoScale, false, 'still manual');
    assert.ok(range[0] < newest.close! && newest.close! < range[1], `framed on the prices of AAPL: ${range[0]}–${range[1]}`);
    for (let step = 0; step < 6; step++) {
      await advance(service, step % 2 ? 4 : 1);
      assert.deepEqual(axis(chart), range, `after ${step + 1} steps: the range did not move`);
    }
    service.close();
  });
});

describe('the right margin setting', () => {
  it('changing it from 3 to 10 sets the space to 10 whatever it was on screen; with the newest bar off screen nothing moves', async () => {
    const service = chartService();
    const { control } = await open(service, 'ZTS', '1D', { advanced: { rightMargin: 3 } });
    const chart = control.chart!;
    assert.equal(chart.timeScale.rightOffset, 3, 'a new chart with a margin of 3');
    for (const space of [3, 20, 7, 0, 1.5]) {
      await act(async () => control.setAdvanced({ rightMargin: 3 }));
      await placeAt(chart, space, 150);
      await gestureSaved();
      await act(async () => control.setAdvanced({ rightMargin: 10 }));
      assert.ok(near(chart.timeScale.rightOffset, 10), `from a space of ${space}: ${chart.timeScale.rightOffset}`);
      assert.ok(near(slotsOf(chart), 150, 1e-4), 'the zoom stays');
    }
    await act(async () => control.setAdvanced({ rightMargin: 3 }));
    await placeAt(chart, -40, 150);
    await gestureSaved();
    const before = [100, 500, 900].map(x => timeAtX(chart, x));
    await act(async () => control.setAdvanced({ rightMargin: 10 }));
    assert.deepEqual([100, 500, 900].map(x => timeAtX(chart, x)), before);
    assert.equal(chart.timeScale.options.rightOffset, 10);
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
      // A saved view of 120 bar slots, opened at the present (F5): the bars it loads reach back past the change of
      // daylight saving time (1 November) and include the early close (27th).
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
  it('keeps RS visible when a wheel zoom needs more history than the cached benchmark covers', async t => {
    const service = chartService();
    t.after(() => service.close());
    const rs = newIndicator('rsline', 'rs');
    const saved: SavedChartView = { symbol: 'AAPL', interval: '1D', follow: true, bars: 460, offset: 3, from: 0, to: 0 };
    const { control } = await open(service, 'AAPL', '1D', { indicators: [rs], views: { '1D': saved } });
    const chart = control.chart!;
    const line = chart.panes.find(pane => pane.series.length === 3)!.series[0];
    const latest = () => (line.data.at(-1) as { value: number }).value;
    const value = latest();
    assert.ok(Number.isFinite(value));
    let release = () => {};
    service.state.hold = new Promise<void>(resolve => { release = resolve; });
    try {
      await wheel(chart, { deltaY: 100 });
      await gestureSaved();
      assert.ok(service.requests.some(params => params.get('symbol') === 'SPY' && params.has('before')));
      assert.equal(latest(), value);
      assert.doesNotMatch(notice(), /RS Line unavailable/);
    } finally {
      release();
      await settle(service);
    }
    assert.equal(latest(), value);
  });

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

  it('RS line of BTCUSD on 1h against SPY: compared by instant with the SPY bar closed by then, paused outside its Regular session and back with the next one', async () => {
    const rs = { ...DEFAULT_CHART.indicators[0], id: 'rs', kind: 'rsline' as const, rs: (await import('./studySettings.ts')).defaultRs() };
    const at = (text: string) => Date.parse(text + 'Z');
    const iso = (time: number) => new Date(time * 1000).toISOString().slice(0, 16);
    const rsValues = (chart: Chart) => chart.panes.find(pane => pane !== chart.panes[0] && pane.series.length === 3)!.series[0].data
      .map(item => (item as { value: number }).value);
    /**
     * SPY's close each 1h bar is compared with, from the stand-in's Regular 30m bars: the newest one that has ended by the
     * end of the bar, in the same session (9:30 to 16:00 ET, or 13:00 on 27 November; UTC−5 from November on). Undefined
     * outside the session: nights, weekends, Thanksgiving (no SPY bars) and after the early close.
     */
    function expected(service: Service, bars: ReturnType<typeof shownBars>) {
      const spy = reference(service, 'SPY', '30m');
      return bars.map(bar => {
        assert.ok(iso(bar.time) >= '2026-11-02', 'on New York winter time');
        const end = bar.time + 3600 - 5 * 3600;
        const day = Math.floor(end / 86_400) * 86_400;
        const closes = iso(day).startsWith('2026-11-27') ? 780 : 960;
        if ([0, 6].includes(new Date(day * 1000).getUTCDay()) || end <= day + 570 * 60 || end > day + closes * 60) return undefined;
        const key = [...spy.keys()].filter(time => time >= day + 570 * 60 && time + 1800 <= end).at(-1);
        return key === undefined ? undefined : spy.get(key)!.close;
      });
    }
    function assertCompared(service: Service, chart: Chart, label: string) {
      const bars = shownBars(chart);
      const values = rsValues(chart);
      assert.equal(values.length, bars.length);
      const spy = expected(service, bars);
      bars.forEach((bar, i) => assert.equal(Number.isFinite(values[i]), spy[i] !== undefined, `${label}: a value at ${iso(bar.time)} only in SPY's session`));
      const valid = values.flatMap((value, i) => Number.isFinite(value) ? [i] : []);
      assert.ok(valid.length >= 6, `${label}: values in the sessions`);
      const ratio = (i: number) => bars[i].close! / spy[i]!;
      for (const i of valid) assert.ok(close(values[i] / values[valid[0]], ratio(i) / ratio(valid[0])), `${label}: RS at ${iso(bars[i].time)}`);
      return { bars, values };
    }

    // Saturday 15:00 UTC: Friday's session took SPY's prices; the weekend has none, and the pair goes on trading.
    const service = chartService({ at: at('2026-12-12T15:00:00') });
    const { control, view } = await open(service, 'BTCUSD', '1h', { indicators: [rs] });
    const saturday = assertCompared(service, control.chart!, 'Saturday');
    const friday = saturday.bars.flatMap((bar, i) => iso(bar.time).startsWith('2026-12-11') ? [[iso(bar.time).slice(11), Number.isFinite(saturday.values[i])] as const] : []);
    assert.deepEqual(friday.filter(([, valid]) => valid).map(([hour]) => hour),
      ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'], 'Friday: the bars ending 10:00 to 16:00 ET');
    assert.ok(saturday.bars.some(bar => iso(bar.time) === '2026-12-12T14:00'), 'Saturday bars on the chart');
    const count = control.chart!.times.length;
    await advance(service, 60);
    assert.equal(control.chart!.times.length, count + 1, 'a new bar of the pair on Saturday');
    assert.ok(!Number.isFinite(rsValues(control.chart!).at(-1)!), 'with no RS value');
    assertCompared(service, control.chart!, 'Saturday, an hour later');
    await view.unmount();

    // Monday 16:30 UTC (11:30 ET): Sunday stays a gap and the line comes back with Monday's session, SPY's bar in progress
    // included (its minutes come 16 minutes late).
    service.clock.t = at('2026-12-14T16:30:00');
    configureHistoryCache({ reset: true });
    configureLiveSessions({ reset: true });
    const monday = await open(service, 'BTCUSD', '1h', { indicators: [rs] });
    const back = assertCompared(service, monday.control.chart!, 'Monday');
    const hours = (date: string) => back.bars.flatMap((bar, i) => iso(bar.time).startsWith(date) && Number.isFinite(back.values[i]) ? [iso(bar.time).slice(11)] : []);
    assert.deepEqual(hours('2026-12-13'), [], 'no value on Sunday');
    assert.deepEqual(hours('2026-12-14'), ['14:00', '15:00', '16:00'], 'Monday from the bar ending 10:00 ET, the current one included');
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
    const { control } = await open(service, 'BF-B', '1h');
    assert.equal(notice(), 'Could not load historical bars');
    assert.deepEqual(posted.map(item => [item.kind, item.ticker, item.symbol, item.timeframe, item.base, item.range, item.reason]),
      [['failure', 'BF-B', 'BF.B', '1h', '30m', 'head', 'alpaca-http-403']]);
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

// --- Crypto pairs (11/12/2026): the UTC day, weekends included, one continuous session. ---
describe('crypto pairs through the flow', () => {
  const weekday = (time: number) => new Date(time * 1000).getUTCDay();
  const at = (text: string) => Date.parse(text + 'Z');
  for (const ticker of ['BTCUSD', 'AAVEUSD']) {
    it(`${ticker} in 1m, 4h, 1D and 1W: Saturday and Sunday bars, 4h from midnight UTC, no Regular or Extended`, async () => {
      // Sunday 00:30 UTC: Saturday is stored history, Sunday the session in progress.
      const service = chartService({ at: at('2026-12-13T00:30:00') });
      for (const timeframe of ['1m', '4h', '1D', '1W'] as Timeframe[]) {
        configureHistoryCache({ reset: true });
        // An Extended session saved in the settings does not apply: the pair has one 24h session.
        const { control, view } = await open(service, ticker, timeframe, { session: 'Extended' });
        const bars = shownBars(control.chart!);
        assertShowsReference(bars, reference(service, ticker, timeframe), `${ticker} ${timeframe}`);
        assert.equal(bars.at(-1)!.time, [...reference(service, ticker, timeframe).keys()].at(-1), `${timeframe}: the newest bar is the current one`);
        if (timeframe === '1W') {
          assert.ok(bars.every(bar => weekday(bar.time) === 1), '1W: weeks start on Monday');
          const days = service.alpaca.chartBars(symbolOf(ticker), '1Day', '2026-12-07', '2026-12-12', service.clock.t) as Bar[];
          assert.equal(days.length, 6, 'Monday to Saturday are over');
          assert.ok(bars.at(-1)!.volume! > days.reduce((sum, day) => sum + day.volume, 0), '1W: the week counts Saturday and Sunday too');
        } else {
          const days = new Set(bars.map(bar => weekday(bar.time)));
          assert.ok(days.has(6) && days.has(0), `${timeframe}: bars on Saturday and Sunday`);
        }
        if (timeframe === '4h') assert.ok(bars.every(bar => bar.time % 14_400 === 0), '4h: buckets of the UTC clock from midnight');
        if (timeframe === '1m') {
          assert.doesNotMatch(document.querySelector('.chart-data-line')!.textContent!, /Alpaca/i);
          assert.ok([...document.querySelectorAll('.chart-overlay span')].some(item => item.textContent === ticker), 'the pair under its ticker, with no slash');
          await click(byLabel('Open chart settings'));
          const settings = byLabel('Chart settings');
          assert.equal([...settings.querySelectorAll('[aria-label="Extended hours"]')].length, 0, 'no Regular or Extended choice');
          assert.doesNotMatch(settings.textContent!, /Pre\/post market/);
        }
        await view.unmount();
      }
      service.close();
    });
  }

  it('BTCUSD: the bars in progress go on over the weekend and across midnight UTC, with no gap and nothing counted twice', async () => {
    // Saturday 23:55 UTC: Friday is stored, Saturday the session in progress.
    const service = chartService({ at: at('2026-12-12T23:55:00') });
    const { control } = await open(service, 'BTCUSD', '1m');
    const chart = control.chart!;
    // Through midnight and past the five minutes Saturday takes to become stored history: a new bar every minute.
    for (let step = 1; step <= 12; step++) {
      const count = chart.times.length;
      await advance(service, 1);
      assert.equal(chart.times.length, count + 1, `${new Date(service.clock.t).toISOString()}: one new minute`);
    }
    assert.equal(newestTime(chart), at('2026-12-13T00:07:00') / 1000);
    assertShowsReference(shownBars(chart), reference(service, 'BTCUSD', '1m', false, '2026-12-01'), '1m across midnight');
    // The same page on 1D: the stored Friday, Saturday as it ended and Sunday so far, each day once.
    await act(async () => control.setTimeframe('1D'));
    await settle(service);
    const days = shownBars(control.chart!);
    assert.deepEqual(days.slice(-3).map(bar => dayOf(bar.time)), ['2026-12-11', '2026-12-12', '2026-12-13']);
    assertShowsReference(days, reference(service, 'BTCUSD', '1D'), '1D across midnight');
    const saturday = days.at(-2)!;
    // A new page: Saturday is now the official bar of the service, with the same prices and volume.
    configureHistoryCache({ reset: true });
    configureLiveSessions({ reset: true });
    const again = await open(service, 'BTCUSD', '1D');
    const official = shownBars(again.control.chart!);
    assert.deepEqual(official.at(-2), saturday, 'the official Saturday is the one the session ended with');
    assertShowsReference(official, reference(service, 'BTCUSD', '1D'), '1D on a new page');
    service.close();
  });
});
