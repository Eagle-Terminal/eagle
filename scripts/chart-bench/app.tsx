// The real Eagle terminal over synthetic data, with probes around it. Built apart from the product: it never enters
// `npm run build`. The scenario comes from the URL: ?charts=1&indicators=5&symbols=100&drawings=0&countdown=0&timeframe=1D
import { LAST_SESSION, history, lastClose, useReal } from './market.mjs';

const startedAt = performance.now();
const query = new URLSearchParams(location.search);
const number = (key: string, initial: number) => Number(query.get(key) ?? initial);
// With real bars (run.mjs --data) the page only needs the closes, to check that each chart shows its own symbol.
if (query.has('closes')) {
  const closes = JSON.parse(query.get('closes')!) as Record<string, number>;
  useReal((symbol: string) => [{ close: closes[symbol] }], number('session', 0));
}

// Wednesday 2 December 2026, 10:00 in New York when the page opens: a session in progress, whatever the real date.
// Only Date.now: a replaced constructor would charge its own cost to every date the chart reads.
const realNow = Date.now.bind(Date);
// With clock=close, 15:55:30 of the last session: inside its last 5m bar, for the countdown.
const shift = (LAST_SESSION + (query.get('clock') === 'close' ? 20 * 3600 + 55 * 60 + 30 : 86400 + 15 * 3600)) * 1000 - realNow();
Date.now = () => realNow() + shift;

type Probe = { frames: { at: number; ms: number }[]; tasks: number[]; commits: number; clears: Record<string, number>; reset(): void };
const probe: Probe = { frames: [], tasks: [], commits: 0, clears: {},
  reset() { this.frames = []; this.tasks = []; this.commits = 0; this.clears = {}; } };
const nativeFrame = window.requestAnimationFrame.bind(window);
let afterFrame: (() => void) | undefined;
window.requestAnimationFrame = callback => nativeFrame(time => {
  const start = performance.now();
  callback(time);
  probe.frames.push({ at: start, ms: performance.now() - start });
  afterFrame?.();
});
new PerformanceObserver(list => { for (const entry of list.getEntries()) probe.tasks.push(entry.duration); }).observe({ type: 'longtask' });
(window as unknown as Record<string, unknown>).__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), inject: () => 1,
  onCommitFiberRoot: () => { probe.commits++; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {} };
if (query.has('count')) {
  const { clearRect, fillRect } = CanvasRenderingContext2D.prototype;
  const add = (name: string) => { probe.clears[name] = (probe.clears[name] ?? 0) + 1; };
  CanvasRenderingContext2D.prototype.clearRect = function (x, y, w, h) {
    const layer = this.canvas.dataset?.layer;
    if (layer) add(`${layer}:${w >= this.canvas.width ? 'full' : 'part'}`);
    clearRect.call(this, x, y, w, h);
  };
  CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
    if (this.canvas.dataset?.layer === 'background' && x <= 0 && y === 0 && h * devicePixelRatio >= this.canvas.height - 2 && w > 50) add('background:full');
    fillRect.call(this, x, y, w, h);
  };
}

const { StrictMode, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('../../src/styles.css');
const { HISTORY_CATALOG } = await import('../../src/chart/historyCatalog.ts');
const { initialWorkspace, parseWorkspace } = await import('../../src/workspace.ts');
const { DEFAULT_MARKET } = await import('../../src/dashboard/marketData.ts');
const { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, newIndicator } = await import('../../src/chart/chartSettings.ts');
const { refreshLiveSessions } = await import('../../src/chart/liveSession.ts');
const { historyCacheStats, timeframeBars } = await import('../../src/chart/historyPilot.ts');
const { toolDefaults } = await import('../../src/chart/engine/index.ts');
const { indicatorWarmup } = await import('../../src/chart/chartView.ts');
const { TimeScale } = await import('../../src/chart/engine/core/timeScale.ts');
// Absent from the versions before it.
const prefetch = Object.values(import.meta.glob('../../src/chart/symbolPrefetch.ts'))[0];
if (query.has('ahead')) (await prefetch?.() as { configurePrefetch?: (depth: number) => void })?.configurePrefetch?.(number('ahead', 0));

const travel = Object.values(import.meta.glob('../../src/chart/historyTravel.ts'))[0];
if (query.has('travel')) (await travel?.() as { configureTravel(policy: object): void })?.configureTravel(JSON.parse(query.get('travel')!));

const symbols: string[] = query.has('closes') ? Object.keys(JSON.parse(query.get('closes')!)) : ['AAPL', 'NVDA', 'MSFT', 'TSLA', 'META', 'AMZN',
  ...HISTORY_CATALOG.filter((s: string) => /^[A-Z]{2,4}$/.test(s) && !['AAPL', 'NVDA', 'MSFT', 'TSLA', 'META', 'AMZN', 'SPY', 'QQQ'].includes(s))]
  .slice(0, number('symbols', 100));

// 5, 10 or 20 studies of the kinds a trader stacks: averages on the price first, then the ones with a pane.
const sets = ['sma:50', 'ema:21', 'volume', 'sma:200', 'bb', 'rsline', 'rsi', 'atr', 'kma', 'macd',
  'ema:9', 'ema:65', 'supertrend', 'keltner', 'donchian', 'yearhl', 'hma', 'adr', 'stochastic', 'obv'] as const;
const indicators = sets.slice(0, number('indicators', 5)).map(entry => {
  const [kind, period] = entry.split(':');
  return { ...newIndicator(kind as Parameters<typeof newIndicator>[0], entry), ...(period ? { period: Number(period) } : {}) };
});
const charts = number('charts', 1);
// With `mix`, the kinds a trader draws, spread over two years: most of them are off the screen, as in a chart kept for long.
const mix = ['trendline', 'horizontalLine', 'rectangle', 'text', 'fibRetracement', 'ray', 'verticalLine', 'arrow'] as const;
const drawings = Array.from({ length: number('drawings', 0) }, (_, i) => {
  if (query.has('mix')) {
    const type = mix[i % mix.length], { style, options } = toolDefaults(type), price = lastClose(symbols[0]), back = 3 + (i * 37) % 700;
    const points = [{ time: LAST_SESSION - (back + 30) * 86400, price: price * (0.85 + (i * 7 % 30) / 100) }, { time: LAST_SESSION - back * 86400, price: price * (0.9 + (i * 11 % 30) / 100) }];
    return { id: 'mix-' + i, type, points: ['horizontalLine', 'verticalLine', 'text'].includes(type) ? points.slice(0, 1) : points, style, options, text: type === 'text' ? 'Note ' + i : '', locked: false, hidden: false };
  }
  const { style, options } = toolDefaults('trendline');
  const price = lastClose(symbols[0]);
  // In the order the chart writes them: b7c3bd4 reloads drawings saved in any other order without end.
  return { id: 'line-' + i, type: 'trendline' as const,
    points: [{ time: LAST_SESSION - (120 + i) * 86400, price: price * (0.8 + i / 100) }, { time: LAST_SESSION - i * 86400, price: price * (0.9 + i / 100) }],
    style, options, text: '', locked: false, hidden: false };
});
const settings = { ...DEFAULT_CHART, timeframe: (query.get('timeframe') ?? '1D') as '1D', indicators,
  appearance: { ...DEFAULT_CHART.appearance, advanced: { ...(query.get('countdown') === '1' ? { countdown: true, symbolValue: true } : {}) } },
  ...(drawings.length ? { drawingBook: { ['symbol:' + symbols[0]]: drawings } } : {}) };
const columns = charts > 4 ? 4 : charts > 1 ? 2 : 1, rows = Math.ceil(charts / columns);

const workspace = initialWorkspace();
const id = workspace.activeDashboardId;
for (const folder of workspace.folders) for (const dashboard of folder.dashboards) if (dashboard.id === id) {
  dashboard.panels = [
    { id: 'watch', kind: 'watchlist', x: 0, y: 0, w: 8, h: 36 },
    ...Array.from({ length: charts }, (_, i) => ({ id: 'chart-' + i, kind: 'chart', chartSettings: settings,
      x: 8 + (i % columns) * (28 / columns), y: Math.floor(i / columns) * (36 / rows),
      w: 28 / columns, h: 36 / rows })),
  ];
  dashboard.marketData = { ...DEFAULT_MARKET, symbol: symbols[0], listId: 'bench', treeCollapsed: true,
    lists: [...DEFAULT_MARKET.lists, { id: 'bench', name: 'Benchmark', folderId: DEFAULT_MARKET.lists[0].folderId, symbols }] } as typeof dashboard.marketData;
  if (charts > 1) dashboard.chartSync = { crosshair: true, ...(query.has('sync') && { panZoom: true }) };
}
const pins = ['1D', '1W', '1M', '1h', '5m'];
workspace.chartLibrary = { ...DEFAULT_CHART_LIBRARY, favorites: pins.map(pin => 'timeframe:' + pin),
  favoriteSlots: Object.fromEntries(pins.map((pin, i) => ['timeframe:' + pin, i])) };
const saved = JSON.stringify(workspace);
if (!parseWorkspace(saved)) throw new Error('Invalid benchmark workspace');
localStorage.setItem('eagle.workspace.v1', saved);

/** What every chart says it shows: ticker and close, both read from the screen. */
const shown = () => [...document.querySelectorAll('.chart-data-line')].map(line => {
  const text = [...line.querySelectorAll('span')].map(span => span.textContent ?? '');
  return { symbol: text[0], timeframe: text[1], close: text.find(item => item.startsWith('C '))?.slice(2) };
});
const mismatches: string[] = [];
/** Resolves at the end of the frame in which every chart draws the bars of `symbol`. */
function drawn(symbol: string, timeframe?: string, timeout = 15_000) {
  const close = lastClose(symbol).toFixed(2);
  const checks = () => {
    const lines = shown();
    for (const line of lines) if (line.symbol === symbol && line.close && !timeframe && line.timeframe === '1D' && !query.has('live') && line.close !== close) mismatches.push(symbol + ' ' + line.close);
    return lines.length === charts && lines.every(line => line.symbol === symbol && line.close && (timeframe ? line.timeframe === timeframe : line.close === close || query.has('live')));
  };
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => { afterFrame = undefined; reject(new Error('Not drawn: ' + symbol + ' ' + JSON.stringify(shown()))); }, timeout);
    afterFrame = () => { if (checks()) { afterFrame = undefined; clearTimeout(timer); resolve(performance.now()); } };
  });
}
/** The same, also when they already do. */
const settled = (symbol: string) => shown().every(line => line.symbol === symbol && line.close === lastClose(symbol).toFixed(2)) ? Promise.resolve() : drawn(symbol).then(() => {});
const row = (symbol: string) => [...document.querySelectorAll<HTMLButtonElement>('.market-stock-row th button')].find(button => button.textContent === symbol)!;
/** The row of a ticker, scrolled into view first and before any timing: a long list mounts only the rows near the visible part. */
async function reveal(symbol: string) {
  const list = document.querySelector<HTMLElement>('.market-watch-table')!, inside = () => {
    const found = row(symbol)?.getBoundingClientRect(), box = list.getBoundingClientRect();
    return found && found.top >= box.top + 30 && found.bottom <= box.bottom;
  };
  if (!inside()) {
    list.scrollTop = symbols.indexOf(symbol) * document.querySelector<HTMLElement>('.market-stock-row')!.offsetHeight - list.clientHeight / 2;
    for (let i = 0; i < 2 || (!row(symbol) && i < 60); i++) await new Promise(resolve => nativeFrame(resolve));
  }
  const button = row(symbol);
  if (!button) throw new Error('No row for ' + symbol);
  return button;
}
async function select(symbol: string) {
  const button = await reveal(symbol);
  const start = performance.now();
  const done = drawn(symbol);
  button.click();
  return await done - start;
}
/** A ticker every `every` ms, ready or not: ms to its candles, or null when the next one came first. */
async function walk(list: string[], every: number) {
  const base = { '1h': '30m', '5m': '5m' }[query.get('timeframe') ?? ''];
  const closes = new Map(list.map(symbol => [symbol, (base ? timeframeBars(history(symbol, base, {}).bars, query.get('timeframe') as '1h', 'regular', -Infinity, Infinity).bars.at(-1)!.close : lastClose(symbol)).toFixed(2)]));
  const times: (number | null)[] = [];
  for (const symbol of list) {
    const button = await reveal(symbol), start = performance.now();
    let at: number | null = null;
    afterFrame = () => { if (at === null && shown().every(line => line.symbol === symbol && line.close === closes.get(symbol))) at = performance.now() - start; };
    button.click();
    await new Promise(resolve => setTimeout(resolve, every));
    times.push(at);
  }
  afterFrame = undefined;
  return times;
}
/** `rest`: ms the pointer stays on the button before the click. */
async function timeframe(id: string, symbol: string, rest = 0) {
  const button = document.querySelector<HTMLButtonElement>(`.chart-shortcuts [data-key="timeframe:${id}"], [data-key="timeframe:${id}"]`)!;
  if (rest) {
    button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, rest));
  }
  const start = performance.now();
  const done = drawn(symbol, id);
  (button.matches('button') ? button : button.querySelector('button')!).click();
  return await done - start;
}
/**
 * `work`: the handlers of the input events plus the frame that shows them, without the wait for the display.
 * `response`: from the first handler of an input event to the end of the frame that shows it (the chart draws one frame per batch
 * of events), and the time between displayed frames. The events are real ones, sent by run.mjs through the browser.
 */
const input = { response: [] as number[], work: [] as number[], gaps: [] as number[], stop: () => {} };
function watchInput() {
  let first: number | undefined, last: number | undefined, begin = 0, handled = 0, on = true;
  input.response = []; input.work = []; input.gaps = [];
  const start = () => { begin = performance.now(); first ??= begin; };
  const end = () => { handled += performance.now() - begin; };
  const types = ['pointermove', 'wheel'] as const;
  for (const type of types) { window.addEventListener(type, start, { capture: true, passive: true }); window.addEventListener(type, end, { passive: true }); }
  afterFrame = () => { if (first !== undefined) { input.response.push(performance.now() - first); input.work.push(handled + probe.frames.at(-1)!.ms); first = undefined; handled = 0; } };
  const frame = (time: number) => { if (last !== undefined) input.gaps.push(time - last); last = time; if (on) nativeFrame(frame); };
  nativeFrame(frame);
  input.stop = () => { on = false; afterFrame = undefined; for (const type of types) { window.removeEventListener(type, start, { capture: true }); window.removeEventListener(type, end); } };
}
const plot = () => { const { left, top, width, height } = document.querySelector('.chart-panel-canvas')!.getBoundingClientRect(); return { left, top, width, height }; };

/**
 * A trip through the history, sampled on every displayed frame of the last chart mounted. `blank`: the left of the plot
 * is empty although older bars exist. `cold`: older bars are there, but not the warm-up of the studies at the left edge.
 * `jumps`: frames where the chart stood somewhere other than where the user's last gesture left it.
 */
const scales: InstanceType<typeof TimeScale>[] = [];
const moved = new WeakMap<object, { offset: number; spacing: number }>();
const { setWidth } = TimeScale.prototype;
TimeScale.prototype.setWidth = function (width) { if (!scales.includes(this)) scales.push(this); setWidth.call(this, width); };
for (const name of ['pan', 'zoom', 'scrollToFirst', 'scrollToRealtime'] as const) {
  const native = TimeScale.prototype[name] as (...args: number[]) => void;
  (TimeScale.prototype as unknown as Record<string, unknown>)[name] = function (this: InstanceType<typeof TimeScale>, ...args: number[]) {
    native.apply(this, args);
    moved.set(this, { offset: this.rightOffset, spacing: this.spacing });
  };
}
type Spell = { count: number; ms: number; longest: number };
type Trip = { gaps: number[]; blank: Spell; cold: Spell; jumps: number; arrivals: number[]; reserve: number[]; from: number; stop(): void };
const chartScale = () => scales.findLast(scale => scale.count > 0 && scale.width > 0)!;
/** Bars loaded, bars before the left edge of the plot, bars on screen, and whether the history starts in them. */
function place() {
  const scale = chartScale();
  const base = { '1W': '1D', '1M': '1D', '1h': '30m', '15m': '5m', '4h': '30m' }[query.get('timeframe') ?? ''] ?? query.get('timeframe') ?? '1D';
  const held = historyCacheStats().segments[`${shown()[0].symbol}|${base}`] ?? [];
  return { count: scale.count, left: scale.xToIndex(0) + 0.5, visible: scale.width / scale.spacing, right: scale.count - 1 + scale.rightOffset,
    start: held.some((segment: { from: number }) => segment.from === -Infinity), held: held.reduce((sum: number, segment: { bars: number }) => sum + segment.bars, 0) };
}
const warmup = indicatorWarmup(indicators, settings.timeframe);
let trip: Trip | undefined;
// Older bars received and not drawn yet: from the answer, before it is parsed, to the end of the frame that shows them.
let received: number | undefined;
const { json } = Response.prototype;
Response.prototype.json = function () { if (this.url.includes(`symbol=${shown()[0].symbol}&`) && this.url.includes('before=')) received ??= performance.now(); return json.call(this); };
function watchTrip() {
  const spell = () => ({ count: 0, ms: 0, longest: 0 });
  const now: Trip = trip = { gaps: [], blank: spell(), cold: spell(), jumps: 0, arrivals: [], reserve: [], from: chartScale().count, stop: () => { on = false; } };
  let on = true, last: number | undefined, count = chartScale().count;
  const open: Record<'blank' | 'cold', number> = { blank: 0, cold: 0 };
  received = undefined;
  const frame = (time: number) => {
    const scale = chartScale(), gap = last === undefined ? 0 : time - last;
    last = time;
    if (gap) now.gaps.push(gap);
    const left = scale.xToIndex(0) + 0.5;
    const short = { blank: left < -0.5, cold: left >= -0.5 && left < warmup };
    const start = (short.blank || short.cold) && place().start;
    for (const kind of ['blank', 'cold'] as const) {
      if (short[kind] && !start) {
        if (!open[kind]) now[kind].count++;
        open[kind] += gap || 16.7;
        now[kind].ms += gap || 16.7;
        now[kind].longest = Math.max(now[kind].longest, open[kind]);
      } else open[kind] = 0;
    }
    now.reserve.push(left);
    const user = moved.get(scale);
    if (user && (Math.abs(user.offset - scale.rightOffset) > 1e-6 || Math.abs(user.spacing - scale.spacing) > 1e-9)) { now.jumps++; moved.set(scale, { offset: scale.rightOffset, spacing: scale.spacing }); }
    if (scale.count > count) { if (received !== undefined) now.arrivals.push(performance.now() - received); received = undefined; }
    count = scale.count;
    if (on) nativeFrame(frame);
  };
  nativeFrame(frame);
}
const dragStarts = () => { trip!.gaps = []; };
const tripResult = () => { trip!.stop(); const { stop: _stop, ...rest } = trip!; return rest; };

Object.assign(window, { bench: { probe, place, watchTrip, dragStarts, tripResult, warmup, symbols, select, walk, timeframe, input, watchInput, plot, drawn, settled, shown, mismatches, tick: refreshLiveSessions, cache: historyCacheStats,
  opened: drawn(symbols[0], query.get('timeframe') ?? undefined, 30_000) } });
const { App } = await import('../../src/App.tsx');
Object.assign((window as unknown as { bench: object }).bench, { startedAt, renderedAt: performance.now() });
createRoot(document.getElementById('root')!).render(createElement(StrictMode, null, createElement(App)));
