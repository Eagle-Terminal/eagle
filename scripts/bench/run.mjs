// node --import ./test/register-tsx.mjs scripts/bench/run.mjs [--dist artifacts/bench] [--groups load,grid] [--cpu 1,4] [--runs 5] [--out file.json]
import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';
import { parseArgs } from 'node:util';
import { launch } from './chrome.mjs';
import { startServer } from './server.mjs';

const { values: options } = parseArgs({ options: {
  dist: { type: 'string', default: 'artifacts/bench' }, groups: { type: 'string', default: 'load,switch,grid,watch,renders,idle' },
  cpu: { type: 'string', default: '1' }, runs: { type: 'string', default: '5' }, out: { type: 'string' },
  sizes: { type: 'string', default: '100,2000' }, layouts: { type: 'string', default: 'p8,p25' }, network: { type: 'string' }, delay: { type: 'string', default: '20' }, viewport: { type: 'string' }, dpr: { type: 'string', default: '1' }, requests: { type: 'boolean' }, check: { type: 'boolean' }, limit: { type: 'string', default: '600' }, warm: { type: 'boolean' }, visible: { type: 'boolean' },
} });

const sleep = ms => new Promise(done => setTimeout(done, ms));
const round = value => Math.round(value * 10) / 10;
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
/** p95 needs 20 samples and p99 needs 100; below that only the maximum is honest. */
export function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { median: round(at(sorted, 0.5)), p75: round(at(sorted, 0.75)), ...(sorted.length >= 20 ? { p95: round(at(sorted, 0.95)) } : {}),
    ...(sorted.length >= 100 ? { p99: round(at(sorted, 0.99)) } : {}), max: round(sorted.at(-1)), n: sorted.length };
}
const busy = async () => { const read = () => cpus().reduce(([idle, all], { times }) => [idle + times.idle, all + Object.values(times).reduce((a, b) => a + b)], [0, 0]);
  const a = read(); await sleep(500); const b = read(); return Math.round(100 * (1 - (b[0] - a[0]) / (b[1] - a[1]))); };

const script = await readFile(new URL('./page.js', import.meta.url), 'utf8');
const server = await startServer(options.dist);
const [viewWidth, viewHeight] = (options.viewport ?? '1440x900').split('x').map(Number);
const chrome = await launch({ width: viewWidth, height: viewHeight, visible: options.visible });
server.state.delayMs = options.delay === 'varies' ? n => [40, 300, 90, 900, 60, 500, 120][n % 7] : Number(options.delay);
if (options.requests) options.groups = 'requests';
if (options.check) Object.assign(options, { groups: 'renders,watch,requests', sizes: '5000', layouts: 'p25', runs: '1' });
const runs = Number(options.runs);
const results = { environment: { cpu: cpus()[0].model, threads: cpus().length, ramGB: round(totalmem() / 2 ** 30), freeGB: round(freemem() / 2 ** 30),
  busyBefore: await busy(), chrome: options.visible ? 'visible' : 'headless', dist: options.dist, date: new Date().toISOString() }, results: {} };
const put = (name, value) => { results.results[name] = value; save(); console.log(name.padEnd(38), JSON.stringify(value)); };

async function open(names, { cpu = 1, active, cold = false } = {}) {
  const page = await chrome.page();
  if (options.viewport || options.dpr !== '1') await page.call('Emulation.setDeviceMetricsOverride', { width: viewWidth, height: viewHeight, deviceScaleFactor: Number(options.dpr), mobile: false });
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: script });
  await page.call('Page.navigate', { url: server.origin + '/blank' });
  await sleep(150);
  await page.eval(`fetch('/fixture?names=${names}${active ? '&active=' + active : ''}').then(r => r.text()).then(text => { localStorage.clear(); localStorage.setItem('eagle.workspace.v1', text); })`);
  if (cold) await page.call('Network.clearBrowserCache');
  if (options.network) { const [latency, mbps] = options.network.split(',').map(Number);
    await page.call('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: mbps * 125_000, uploadThroughput: mbps * 60_000 }); }
  if (cpu > 1) await page.call('Emulation.setCPUThrottlingRate', { rate: cpu });
  page.resetTraffic();
  await page.call('Page.navigate', { url: server.origin + '/' });
  return page;
}
const ready = (page, panels) => page.eval(`__bench.until(() => document.querySelector('.dashboard-grid') && __bench.panels() >= ${panels})`);
/** Loading has ended: no answer on its way, no new request and a page that answers, for a while. A slower page needs a longer while to ask for more. */
const calm = 4 * Math.max(...options.cpu.split(',').map(Number));
const settle = async page => { let last = -1; for (let quiet = 0; quiet < calm;) { await sleep(120); await page.eval('0'); quiet = !server.state.pending && server.log.length === last ? quiet + 1 : 0; last = server.log.length; } await page.eval('__bench.until(() => true)'); };
const panelsOf = { p0: 0, p1: 1, p4: 4, p8: 8, p16: 16, p25: 25, p50: 50, charts: 4, mix25: 25, mix50: 50, link4: 5 };
const count = name => panelsOf[name] ?? 3;

async function gesture(page, selector, dx, dy, ms = 2000, touch = false) {
  const { x, y } = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = e.getBoundingClientRect();
    for (let x = r.left + 2; x < r.right; x += 3) { const hit = document.elementFromPoint(x, r.top + r.height / 2);
      if (hit && e.contains(hit) && (e.matches('button') || !hit.closest('h2, button, .panel-header-actions'))) return { x, y: r.top + r.height / 2 }; } throw Error('No grip'); })()`);
  const move = (type, px, py) => touch
    ? page.call('Input.dispatchTouchEvent', { type: { mousePressed: 'touchStart', mouseMoved: 'touchMove', mouseReleased: 'touchEnd' }[type], touchPoints: type === 'mouseReleased' ? [] : [{ x: px, y: py }] })
    : page.call('Input.dispatchMouseEvent', { type, x: px, y: py, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  const before = await page.metrics();
  await page.eval('__bench.long.length = 0; void (__bench.stop = __bench.frames())');
  await move('mousePressed', x, y);
  const steps = Math.round(ms / 16), pending = [], started = Date.now();
  for (let i = 1; i <= steps; i++) {
    const turn = Math.sin(i / steps * Math.PI);
    pending.push(move('mouseMoved', x + dx * turn, y + dy * turn));
    const wait = started + i * 16 - Date.now();
    if (wait > 0) await sleep(wait);
  }
  await Promise.all(pending);
  const active = await page.eval(`document.querySelector('.dashboard-grid').dataset.gesture ?? 'none'`);
  const wall = Date.now() - started;
  const after = await page.metrics();
  const frames = await page.eval('__bench.stop()');
  const long = await page.eval('__bench.long.map(item => item[1])');
  await move('mouseReleased', x, y);
  await sleep(200);
  return { frames, long, wall, active, cpu: (after.TaskDuration - before.TaskDuration) * 1000 / wall * 100,
    script: (after.ScriptDuration - before.ScriptDuration) * 1000, layout: (after.LayoutDuration + after.RecalcStyleDuration - before.LayoutDuration - before.RecalcStyleDuration) * 1000 };
}
const resized = '.grid-panel:nth-of-type(1)';
/** Runs `run` and counts the distinct widths a ResizeObserver saw on the resized panel, the starting one included. */
async function widthsDuring(page, run) {
  await page.eval(`(() => { const seen = new Set(), observer = new ResizeObserver(entries => { for (const entry of entries) seen.add(Math.round(entry.borderBoxSize[0].inlineSize * 10) / 10); });
    observer.observe(document.querySelector('${resized}')); __bench.widths = () => { observer.disconnect(); return seen.size; }; })()`);
  const value = await run();
  return { ...value, widths: await page.eval('__bench.widths()') };
}
/** Slower paced control: 30 pointer moves over 2 s, each answered before the next, along the 90 px sine path out and back. */
async function fixedResize(page, moves = 30, ms = 2000) {
  const width = () => page.eval(`new Promise(done => requestAnimationFrame(() => setTimeout(() => done(document.querySelector('${resized}').getBoundingClientRect().width))))`);
  const { x, y } = await page.eval(`(() => { const r = document.querySelector('${resized} > .grid-panel-resize-e').getBoundingClientRect(); return { x: r.left + 2, y: r.top + r.height / 2 }; })()`);
  const mouse = (type, px) => page.call('Input.dispatchMouseEvent', { type, x: px, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  const initial = await width();
  await mouse('mousePressed', x);
  const started = Date.now();
  // One move at a time, each paced against the start; answers the width seen at the midpoint.
  const step = async (i, middle) => {
    if (i > moves) return middle;
    await mouse('mouseMoved', x + 90 * Math.sin(i / moves * Math.PI));
    const seen = i === moves / 2 ? await width() : middle;
    await sleep(Math.max(0, started + i * ms / moves - Date.now()));
    return step(i + 1, seen);
  };
  const middle = await step(1);
  await mouse('mouseReleased', x);
  await sleep(200);
  const final = await width();
  if (Math.abs(middle - initial) <= 1) throw new Error(`Fixed resize did not change the panel width: ${initial} px, ${middle} px mid-gesture`);
  if (Math.abs(final - initial) > 1) throw new Error(`Fixed resize did not return to the initial width: ${initial} px, ${final} px at the end`);
}
const resizeLimit = 500;
const frameReport = list => { const frames = list.flatMap(item => item.frames), wall = list.reduce((sum, item) => sum + item.wall, 0);
  const slowest = frames.toSorted((a, b) => b - a).slice(0, Math.ceil(frames.length / 100));
  return { frame: summary(frames), fps: round(frames.length * 1000 / frames.reduce((a, b) => a + b, 0)),
    low1: frames.length >= 100 ? round(slowest.length * 1000 / slowest.reduce((a, b) => a + b, 0)) : undefined,
    droppedPct: round(100 * frames.filter(ms => ms > 25).length / frames.length),
    longTasks: list.flatMap(item => item.long).length, longMs: Math.round(list.flatMap(item => item.long).reduce((a, b) => a + b, 0)),
    mainThreadPct: round(list.reduce((sum, item) => sum + item.cpu * item.wall, 0) / wall), scriptMs: Math.round(list.reduce((s, i) => s + i.script, 0) / list.length),
    layoutMs: Math.round(list.reduce((s, i) => s + i.layout, 0) / list.length), gesture: list[0].active }; };

const chartsOf = { p1: 0, p4: 1, p8: 1, p16: 1, p25: 1, p50: 1, charts: 4, mix25: 4, mix50: 8, link4: 4 };
const heapOf = async page => { for (let i = 0; i < 3; i++) await page.call('HeapProfiler.collectGarbage'); const m = await page.metrics();
  return { heapMB: round(m.JSHeapUsedSize / 2 ** 20), nodes: m.Nodes, listeners: m.JSEventListeners }; };
/** Opens a dashboard already visited or not and waits for its frame, then for the candles of every chart in it. */
const go = (page, name) => page.eval(`(async () => { const start = performance.now(), done = {};
  __bench.button('${name}', document.querySelector('.topnav')).click();
  await __bench.until(() => __bench.panels() === ${count(name)}); done.panels = performance.now() - start;
  await __bench.until(() => __bench.candles() >= ${chartsOf[name] ?? 0}); done.candles = performance.now() - start; return done; })()`);
const key = (page, type, name, code, extra = {}) => page.call('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code, ...extra });

const groups = {
  /** One opening step by step, from the navigation: first paint, panels on screen, quotes, candles, last answer. */
  async opening(cpu, tag) {
    for (const cold of options.warm ? [false] : [true, false]) for (const name of options.layouts.split(',')) {
      const steps = { firstPaint: [], panels: [], quotes: [], candles: [], allData: [] }, scripts = [], tasks = []; let last;
      for (let i = 0; i < runs; i++) {
        const page = await open(name, { cpu, cold }), from = server.log.length, bytes = server.state.apiBytes;
        await page.eval(`__bench.watch({ panels: () => document.querySelector('.dashboard-grid') && __bench.panels() >= ${count(name)}, quotes: __bench.quoted, candles: () => __bench.candles() >= ${chartsOf[name] ?? 0} })`);
        await ready(page, count(name)); await settle(page); await sleep(300);
        const seen = await page.eval(`({ ...__bench.marks, firstPaint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, allData: Math.max(...performance.getEntriesByType('resource').filter(e => e.name.includes('/api/')).map(e => e.responseEnd)) })`);
        for (const step of Object.keys(steps)) if (seen[step] !== undefined) steps[step].push(seen[step]);
        const metrics = await page.metrics();
        scripts.push(metrics.ScriptDuration * 1000); tasks.push(metrics.TaskDuration * 1000);
        last = { ...page.traffic(), api: server.log.length - from, apiKB: Math.round((server.state.apiBytes - bytes) / 1024), errors: page.errors.length };
        if (page.errors.length) console.error(page.errors.slice(0, 3));
        await page.close();
      }
      put(`opening ${cold ? 'cold' : 'warm'} ${name}${tag}`, { ...Object.fromEntries(Object.entries(steps).filter(([, list]) => list.length).map(([step, list]) => [step, summary(list)])),
        scriptMs: summary(scripts), cpuMs: summary(tasks), requests: last.requests, api: last.api, apiKB: last.apiKB, kB: Math.round(last.bytes / 1024), errors: last.errors });
    }
  },
  /** From a small dashboard to each layout and back: the frame, the candles, and the main thread until it rests. */
  async revisit(cpu, tag) {
    const names = options.layouts.split(','), page = await open(['p4', ...names.filter(name => name !== 'p4')].join(','), { cpu });
    await ready(page, 4); await settle(page);
    for (const name of names) {
      const first = await go(page, name); await settle(page); await go(page, 'p4'); await settle(page);
      const panels = [], candles = [], cpuMs = [], tasks = [], calls = server.log.length;
      for (let i = 0; i < Math.max(3, runs); i++) {
        await page.eval('__bench.long.length = 0'); const a = await page.metrics();
        const done = await go(page, name); await sleep(cpu > 1 ? 900 : 450); const b = await page.metrics();
        panels.push(done.panels); candles.push(done.candles); cpuMs.push((b.TaskDuration - a.TaskDuration) * 1000);
        tasks.push(await page.eval('Math.max(0, ...__bench.long.map(item => item[1]))'));
        await go(page, 'p4'); await sleep(300);
      }
      put(`revisit ${name}${tag}`, { ms: summary(panels), candles: summary(candles), cpuMs: summary(cpuMs), longest: summary(tasks), firstVisit: round(first.panels), firstCandles: round(first.candles), apiPerRound: round((server.log.length - calls) / panels.length) });
    }
    if (page.errors.length) console.error(page.errors.slice(0, 3));
    await page.close();
  },
  /** The watchlist choosing the ticker of several charts, by click and with the arrow held. */
  async linked(cpu, tag) {
    for (const name of options.layouts.split(',')) {
      const page = await open(name, { cpu }), charts = chartsOf[name];
      await ready(page, count(name)); await page.eval(`__bench.until(() => __bench.candles() >= ${charts})`); await settle(page);
      const timed = (row, rest) => page.eval(`(async () => { const rows = document.querySelectorAll(".market-stock-row"), button = rows[${row} % rows.length].querySelector('th button'), symbol = button.textContent;
        const ms = await __bench.timed(() => button.click(), () => __bench.candles(symbol) >= ${charts}); await new Promise(done => setTimeout(done, ${rest})); return ms; })()`);
      const next = [], jump = [], a = await page.metrics();
      for (let i = 1; i <= 12; i++) next.push(await timed(i, 250));
      const cpuMs = ((await page.metrics()).TaskDuration - a.TaskDuration) * 1000 / 12;
      for (const row of [20, 3, 17, 26, 14, 22]) jump.push(await timed(row, 250));
      await page.eval(`document.querySelectorAll('.market-stock-row')[1].querySelector('th button').focus()`); await timed(1, 300);
      const before = await page.eval(`document.activeElement.closest('.market-stock-row')?.dataset.symbol ?? null`);
      await page.eval('void (__bench.stop = __bench.frames())');
      const started = Date.now(), b = await page.metrics();
      for (let i = 0; i < 60; i++) { await key(page, 'rawKeyDown', 'ArrowDown', 40, { autoRepeat: i > 0 }); await sleep(Math.max(0, started + (i + 1) * 33 - Date.now())); }
      await key(page, 'keyUp', 'ArrowDown', 40);
      const heldCpu = ((await page.metrics()).TaskDuration - b.TaskDuration) * 1000, frames = await page.eval('__bench.stop()');
      const held = await page.eval(`(async () => { const start = performance.now(); await __bench.until(() => { const row = document.querySelector('.market-stock-row[data-selected]'); return row && __bench.candles(row.querySelector('th button').textContent) >= ${charts}; });
        const row = document.querySelector('.market-stock-row[data-selected]'), r = row.getBoundingClientRect(), v = document.querySelector('.market-watch-table').getBoundingClientRect();
          const head = document.querySelector('.market-watch-table thead').getBoundingClientRect();
          return { ms: performance.now() - start, visible: r.top >= v.top && r.bottom <= v.bottom, symbol: row.querySelector('th button').textContent,
            bounds: { row: r.height, viewport: v.height, above: head.bottom - r.top, below: r.bottom - v.bottom } }; })()`);
      put(`linked ${name}${tag}`, { next: summary(next), jump: summary(jump), cpuPerChoice: round(cpuMs), heldLast: round(held.ms), heldVisible: held.visible, bounds: held.bounds, heldFrame: summary(frames), heldCpuPerKey: round(heldCpu / 60), from: before, to: held.symbol, errors: page.errors.length });
      if (page.errors.length) console.error(page.errors.slice(0, 3));
      await page.close();
    }
  },
  /** Dragging a chart back through its history while the rest of the page is still receiving data. */
  async busyPan(cpu, tag) {
    for (const name of options.layouts.split(',')) {
      const page = await open(name, { cpu });
      await ready(page, count(name)); await page.eval(`__bench.until(() => __bench.candles() >= 1)`);
      const { x, y, w } = await page.eval(`(() => { const r = document.querySelector('.chart-panel-canvas').getBoundingClientRect(); return { x: r.left, y: r.top + r.height * 0.4, w: r.width }; })()`);
      const mouse = (type, px, extra) => page.call('Input.dispatchMouseEvent', { type, x: px, y, button: 'left', buttons: 1, clickCount: 1, ...extra });
      await page.eval('__bench.long.length = 0; void (__bench.stop = __bench.frames())');
      const calls = server.log.length, a = await page.metrics(), started = Date.now(), pending = [];
      await mouse('mousePressed', x + 20);
      for (let i = 1; i <= 150; i++) { pending.push(mouse('mouseMoved', x + 20 + (w - 90) * (0.5 - Math.cos(i / 12) / 2))); await sleep(Math.max(0, started + i * 16 - Date.now())); }
      await Promise.all(pending); await mouse('mouseReleased', x + 20, { buttons: 0 });
      const wall = Date.now() - started, b = await page.metrics(), frames = await page.eval('__bench.stop()');
      put(`pan while loading ${name}${tag}`, { frame: summary(frames), fps: round(frames.length * 1000 / frames.reduce((s, v) => s + v, 0)), droppedPct: round(100 * frames.filter(ms => ms > 25).length / frames.length),
        mainThreadPct: round((b.TaskDuration - a.TaskDuration) * 1e5 / wall), longTasks: await page.eval('__bench.long.length'), longMs: round(await page.eval('__bench.long.reduce((s, item) => s + item[1], 0)')), apiMeanwhile: server.log.length - calls });
      await page.close();
    }
  },
  /** Answers that hold for a few seconds: what each renewal of the prices costs. */
  async quotes(cpu, tag) {
    for (const name of options.layouts.split(',')) {
      server.state.ttlMs = 4000;
      try {
        const page = await open(name, { cpu });
        await ready(page, count(name)); await sleep(3000);
        await page.eval('__bench.long.length = 0; __bench.commits = __bench.renders = 0; __bench.count = true');
        const calls = server.log.length, a = await page.metrics(); await sleep(12_000); const b = await page.metrics();
        put(`renewed prices ${name}${tag}`, { mainThreadPct: round((b.TaskDuration - a.TaskDuration) / 12 * 100), longTasks: await page.eval('__bench.long.length'), longest: round(await page.eval('Math.max(0, ...__bench.long.map(item => item[1]))')),
          commits: await page.eval('__bench.commits'), renders: await page.eval('__bench.renders'), api: server.log.length - calls });
        await page.close();
      } finally { server.state.ttlMs = 3_600_000; }
    }
  },
  /** Three windows of the same workspace: what one costs while another is used, and that the edits meet. */
  async tabs(cpu, tag) {
    const page = await open('p8', { cpu }); await ready(page, 8); await settle(page);
    const others = [];
    for (let i = 0; i < 2; i++) { const other = await chrome.page(); await other.call('Page.addScriptToEvaluateOnNewDocument', { source: script }); await other.call('Page.navigate', { url: server.origin + '/' }); await ready(other, 8); others.push(other); }
    // The window opened last is the one in front, and only that one gets frames. The first is the one in use here.
    await page.call('Page.bringToFront');
    await settle(page);
    const idle = async () => { const a = await others[0].metrics(); await sleep(4000); return round(((await others[0].metrics()).TaskDuration - a.TaskDuration) / 4 * 100); };
    const resting = await idle(), a = await others[0].metrics(), names = [];
    for (let i = 1; i <= 10; i++) names.push(await page.eval(`(async () => { const b = document.querySelectorAll('.market-stock-row')[${i}].querySelector('th button'); b.click(); await new Promise(done => setTimeout(done, 200)); return b.textContent; })()`));
    await sleep(500);
    put('three windows' + tag, { idlePct: resting, cpuPerChoiceElsewhere: round(((await others[0].metrics()).TaskDuration - a.TaskDuration) * 100),
      synced: await others[0].eval(`document.querySelector('.market-stock-row[data-selected] th button')?.textContent === ${JSON.stringify(names.at(-1))}`), errors: [page, ...others].reduce((sum, item) => sum + item.errors.length, 0) });
    for (const item of [page, ...others]) await item.close();
  },
  /** A long stay: dashboards, tickers and timeframes over and over, with rests and a failing service in between. */
  async soak(cpu, tag) {
    const page = await open('p4,p8,p25,mix25', { cpu });
    await ready(page, 4); await settle(page);
    const samples = [{ step: 'start', ...await heapOf(page) }], order = ['p8', 'p25', 'mix25', 'p4'];
    const idlePct = async () => { const a = await page.metrics(); await sleep(3000); return round(((await page.metrics()).TaskDuration - a.TaskDuration) / 3 * 100); };
    samples[0].idlePct = await idlePct();
    for (let part = 1; part <= 5; part++) {
      const switches = [], choices = [];
      for (let i = 0; i < 20; i++) { switches.push((await go(page, order[i % 4])).panels); await sleep(60); }
      for (let i = 0; i < 100; i++) choices.push(await page.eval(`(async () => { const rows = document.querySelectorAll('.market-stock-row'), b = rows[${i} % rows.length].querySelector('th button'), symbol = b.textContent;
        return __bench.timed(() => b.click(), () => document.querySelector('.market-stock-row[data-selected] th button')?.textContent === symbol && __bench.candles(symbol) >= 1); })()`));
      if (part === 3) { server.state.fail = true; for (const name of ['p8', 'p4']) { await go(page, name); await sleep(300); } server.state.fail = false; }
      await page.call('Emulation.setFocusEmulationEnabled', { enabled: part % 2 === 0 });
      await settle(page);
      samples.push({ step: `${part * 20} dashboards, ${part * 100} tickers`, ...await heapOf(page), switchMs: summary(switches).median, choiceMs: summary(choices).median, idlePct: await idlePct() });
      console.log(samples.at(-1).step);
      results.results['soak' + tag] = samples;
      save();
    }
    put('soak' + tag, samples); if (page.errors.length) console.error(new Set(page.errors)); await page.close();
  },
  async load(cpu, tag) {
    for (const cold of options.warm ? [false] : [true, false]) for (const name of options.layouts.split(',')) {
      const times = [], long = [], scripts = []; let last;
      for (let i = 0; i < runs; i++) {
        const page = await open(name, { cpu, cold });
        times.push(await ready(page, count(name)));
        const metrics = await page.metrics();
        scripts.push(metrics.ScriptDuration * 1000);
        await settle(page);
        long.push(await page.eval('__bench.long.reduce((sum, item) => sum + item[1], 0)'));
        last = { ...page.traffic(), errors: page.errors.length, nodes: await page.eval('document.querySelectorAll("*").length') };
        if (page.errors.length) console.error(page.errors.slice(0, 3));
        await page.close();
      }
      put(`load ${cold ? 'cold' : 'warm'} ${name}${tag}`, { ms: summary(times), scriptMs: summary(scripts), longMs: summary(long), kB: Math.round(last.bytes / 1024), requests: last.requests, nodes: last.nodes, errors: last.errors });
    }
  },
  async switch(cpu, tag) {
    const page = await open('p4,p8,p16,p25', { cpu });
    await ready(page, 4); await settle(page);
    for (const name of ['p8', 'p16', 'p25']) { await page.eval(`__bench.timed(() => __bench.button('${name}', document.querySelector('.topnav')).click(), () => __bench.panels() === ${count(name)})`); await settle(page); }
    for (const name of ['p8', 'p16', 'p25']) {
      const times = []; const calls = server.log.length;
      for (let i = 0; i < runs; i++) {
        await page.eval(`__bench.timed(() => __bench.button('p4', document.querySelector('.topnav')).click(), () => __bench.panels() === 4)`); await sleep(250);
        times.push(await page.eval(`__bench.timed(() => __bench.button('${name}', document.querySelector('.topnav')).click(), () => __bench.panels() === ${count(name)})`)); await sleep(250);
      }
      put(`switch to ${name}${tag}`, { ms: summary(times), apiPerRound: round((server.log.length - calls) / runs) });
    }
    if (page.errors.length) console.error(page.errors.slice(0, 3));
    await page.close();
  },
  async grid(cpu, tag) {
    for (const name of options.layouts.split(',')) {
      const page = await open(name, { cpu });
      await ready(page, count(name)); await settle(page);
      const moves = [], resizes = [];
      for (let i = 0; i < Math.min(3, runs); i++) {
        moves.push(await gesture(page, '.grid-panel:nth-of-type(2) .grid-panel-header', 420, 260));
        resizes.push(await gesture(page, '.grid-panel:nth-of-type(1) > .grid-panel-resize-e', 90, 0));
      }
      put(`drag ${name}${tag}`, frameReport(moves));
      put(`resize ${name}${tag}`, frameReport(resizes));
      if (page.errors.length) console.error(page.errors.slice(0, 3));
      await page.close();
    }
  },
  /** Where the main thread goes during a drag. */
  async trace(cpu, tag) {
    for (const name of options.layouts.split(',')) {
      const page = await open(name, { cpu });
      await ready(page, count(name)); await settle(page);
      put(`trace drag ${name}${tag}`, await page.trace(() => gesture(page, '.grid-panel:nth-of-type(2) .grid-panel-header', 420, 260)));
      await page.close();
    }
  },
  async watch(cpu, tag) {
    for (const size of options.sizes.split(',')) {
      const page = await open(/^\d/.test(size) ? 'wl' + size : size, { cpu });
      await ready(page, 3); await settle(page);
      const nodes = await page.eval('document.querySelectorAll("*").length'), heap = (await page.metrics()).JSHeapUsedSize;
      const select = await page.eval(`(async () => { const out = []; for (let i = 0; i < ${runs * 4}; i++) { const row = document.querySelectorAll('.market-stock-row')[2 + i % 7], name = row.querySelector('th button').textContent;
        out.push(await __bench.timed(() => row.querySelector('th button').click(), () => document.querySelector('.market-stock-row[data-selected] th button')?.textContent === name)); } return out; })()`);
      // The wide fixtures label the same five formulas C0, C4, C7, C8 and C3.
      // Reusing one fallback head toggles descending on the second click.
      const sort = await page.eval(`(async () => { const out = []; for (const title of ${JSON.stringify(size.startsWith('col') ? ['C0', 'C4', 'C7', 'C8', 'C3'] : ['PRICE', 'ATR', 'SMA50', 'PRICE / SMA50', 'ADR'])}.slice(0, ${runs})) {
        const head = [...document.querySelectorAll('.market-column-label')].find(b => b.title === title);
        if (!head) throw Error('Missing sort column: ' + title);
        out.push(await __bench.timed(() => head.click(), () => head.closest('th').getAttribute('aria-sort') === 'ascending')); } return out; })()`);
      const search = await page.eval(`(async () => { const input = document.querySelector('input[aria-label="Search assets"]'), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set, out = [];
        input.focus(); for (const text of ['A', 'AA', 'A', '', 'M', '']) out.push(await __bench.timed(() => { set.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); }, () => input.value === text)); input.blur(); return out; })()`);
      await page.eval('__bench.long.length = 0');
      const scroll = await page.eval(`(async () => { const view = document.querySelector('.market-watch-table'), stop = __bench.frames(); for (let i = 0; i < 60; i++) { view.scrollTop += 120; await new Promise(requestAnimationFrame); } return stop(); })()`);
        const horizontal = await page.eval(`(async () => { const view = document.querySelector('.market-watch-table'), stop = __bench.frames();
          for (let i = 0; i < 40; i++) { view.scrollLeft += i < 20 ? 80 : -80; await new Promise(requestAnimationFrame); } return stop(); })()`);
        put(`watchlist ${size}${tag}`, { select: summary(select), sort: summary(sort), search: summary(search), scrollFrame: summary(scroll), horizontal: summary(horizontal), rows: await page.eval(`document.querySelectorAll('.market-stock-row').length`), nodes, heapMB: round(heap / 2 ** 20) });
      if (page.errors.length) console.error(page.errors.slice(0, 3));
      await page.close();
    }
  },
  async renders(_, tag) {
    const page = await open('p25,wl2000');
    await ready(page, 25); await settle(page);
    const counted = async (run, rest = 300) => { await page.eval('__bench.commits = __bench.renders = __bench.writes.length = __bench.serialize.length = 0; __bench.count = true'); await run(); await sleep(rest);
      return page.eval('(__bench.count = false, { commits: __bench.commits, renders: __bench.renders, writes: __bench.writes.length, writtenKB: Math.round(__bench.writes.reduce((s, w) => s + w.size, 0) / 1024), persistMs: Math.round(10 * (__bench.writes.reduce((s, w) => s + w.ms, 0) + __bench.serialize.reduce((s, w) => s + w.ms, 0))) / 10 })'); };
    put('renders drag p25' + tag, await counted(() => gesture(page, '.grid-panel:nth-of-type(2) .grid-panel-header', 420, 260)));
    const raw = await widthsDuring(page, () => counted(() => gesture(page, `${resized} > .grid-panel-resize-e`, 90, 0)));
    put('renders resize p25' + tag, { method: 'continuous 125 moves (budget)', ...raw });
    const { commits: idleCommits, renders: idleRenders } = await counted(() => sleep(2500), 0);
    const fixed = await widthsDuring(page, () => counted(() => fixedResize(page)));
    put('renders resize fixed30 p25' + tag, { method: 'fixed 30 moves (slower paced control)', moves: 30, widths: fixed.widths, commits: fixed.commits, renders: fixed.renders, idle2500ms: { commits: idleCommits, renders: idleRenders } });
    // Selection is async: settle while still counting, so its work does not spill into the menu sample.
    put('renders select asset p25' + tag, await counted(async () => { await page.eval(`document.querySelectorAll('.market-stock-row th button')[4].click()`); await settle(page); }));
    put('renders open menu p25' + tag, await counted(() => page.eval(`document.querySelector('.brand').click()`)));
    await page.close();
  },
  async idle(cpu, tag) {
    const page = await open('p25,p4', { cpu });
    await ready(page, 25); await settle(page); await sleep(1500);
    const sample = async label => { const calls = server.log.length, a = await page.metrics(); await sleep(6000); const b = await page.metrics();
      put(`${label}${tag}`, { mainThreadPct: round((b.TaskDuration - a.TaskDuration) / 6 * 100), scriptPct: round((b.ScriptDuration - a.ScriptDuration) / 6 * 100), layouts: b.LayoutCount - a.LayoutCount, styles: b.RecalcStyleCount - a.RecalcStyleCount, api: server.log.length - calls }); };
    await sample('idle p25');
    await page.close();
  },
  /** Which routes each layout asks for, once, with nothing cached. */
  async requests() {
    for (const name of options.layouts.split(',')) {
      const from = server.log.length, page = await open(name, { cold: true });
      await ready(page, count(name)); await settle(page);
      const calls = server.log.slice(from), byRoute = {};
      for (const call of calls) { const key = call.replace(/symbols=[^&]*/, 'symbols=*').replace(/symbol=[^&]*/, 'symbol=*').replace(/before=\d+/, 'before=*'); byRoute[key] = (byRoute[key] ?? 0) + 1; }
      put('requests ' + name, { total: calls.length, repeated: calls.length - new Set(calls).size, byRoute });
      await page.close();
    }
  },
  /** Opens and closes each kind of panel from the catalog; the first time includes fetching its code if it is separate. */
  async panels(cpu, tag) {
    const page = await open('p4', { cpu });
    await ready(page, 4); await settle(page); await sleep(1500);
    const names = ['Heat Map', 'News', 'Trades', 'Whale Buy/Sell Volume', 'Top Movers'], first = [], again = [], menus = [], closes = [];
    const heap = async () => { for (let i = 0; i < 3; i++) await page.call('HeapProfiler.collectGarbage'); const m = await page.metrics(); return { heapMB: round(m.JSHeapUsedSize / 2 ** 20), nodes: m.Nodes, listeners: m.JSEventListeners }; };
      const before = await heap(), cycles = runs * 20, settling = [];
    for (let i = 0; i < cycles; i++) {
      const name = names[i % names.length], q = JSON.stringify(name);
      await page.eval(`(async () => { if (!document.querySelector('#apps-catalog')) await __bench.timed(() => document.querySelector('.topnav-tools .add-apps, .add-apps').click(), () => document.querySelector('#apps-catalog')); })()`);
      (i < names.length ? first : again).push(await page.eval(`__bench.timed(() => [...document.querySelectorAll('#apps-catalog button')].find(b => b.textContent.trim() === ${q}).click(),
        () => { const p = [...document.querySelectorAll('.grid-panel')].find(p => p.getAttribute('aria-label') === ${q}); return p && p.querySelector('.grid-panel-content')?.childElementCount; })`));
      menus.push(await page.eval(`__bench.timed(() => document.querySelector('[aria-label=' + CSS.escape('Options for ' + ${q}) + ']').click(), () => document.querySelector('.action-menu'))`));
      closes.push(await page.eval(`__bench.timed(() => [...document.querySelectorAll('.action-menu [role=menuitem]')].find(b => b.textContent.trim() === 'Delete').click(), () => __bench.panels() === 4)`));
    }
      const after = await heap();
      for (let second = 1; second <= 3; second++) { await sleep(1000); settling.push(await heap()); }
      put('panels open close' + tag, { firstOpen: summary(first), open: summary(again), menu: summary(menus), close: summary(closes), cycles, before, after, settling, errors: page.errors.length });
    if (page.errors.length) console.error(page.errors.slice(0, 3));
    await page.close();
  },
  /** Every feed failing: the page must open, stay usable and not hammer the server. */
  async failures(cpu, tag) {
    server.state.fail = true;
    try {
      const page = await open('p25', { cpu }), from = server.log.length;
      const ms = await ready(page, 25);
      await settle(page);
      const calls = server.log.length - from; await sleep(8000);
      put('all feeds failing p25' + tag, { ms: round(ms), calls, callsNext8s: server.log.length - from - calls, panels: await page.eval('__bench.panels()'),
        select: round(await page.eval(`(async () => { const b = document.querySelectorAll('.market-stock-row th button')[3]; return __bench.timed(() => b.click(), () => b.closest('tr').dataset.selected); })()`)), exceptions: page.errors.length });
      if (page.errors.length) console.error(page.errors.slice(0, 3));
      await page.close();
    } finally { server.state.fail = false; }
  },
  async memory(_, tag) {
    const page = await open('p4,p8,p16,p25');
    await ready(page, 4); await settle(page);
    const heap = async () => { for (let i = 0; i < 3; i++) await page.call('HeapProfiler.collectGarbage'); const m = await page.metrics(); return { heapMB: round(m.JSHeapUsedSize / 2 ** 20), nodes: m.Nodes, listeners: m.JSEventListeners }; };
    const samples = [{ round: 0, ...await heap() }], order = ['p8', 'p16', 'p25', 'p4'];
    for (let i = 1; i <= 52; i++) {
      const name = order[(i - 1) % 4];
      await page.eval(`__bench.timed(() => __bench.button('${name}', document.querySelector('.topnav')).click(), () => __bench.panels() === ${count(name)})`);
      await sleep(120);
      if (i % 12 === 0) samples.push({ round: i, ...await heap() });
    }
    put('memory 52 switches' + tag, samples);
    await page.close();
  },
};

// A measurement that waits for something that never comes ends the run with an error, not never. What was already measured is kept.
let current;
const failed = {};
const save = () => { if (options.out) writeFileSync(options.out, JSON.stringify({ ...results, ...(Object.keys(failed).length ? { failed } : {}) }, null, 2)); };
setTimeout(() => { failed[current] = `No end after ${options.limit} s`; console.error(`Failed ${current}: ${failed[current]}`); save(); chrome.kill(); process.exit(3); }, Number(options.limit) * 1000).unref();
try {
  for (const cpu of options.cpu.split(',').map(Number)) for (const name of options.groups.split(',')) {
    current = name + (cpu > 1 ? ` cpu/${cpu}` : '');
    try { await groups[name](cpu, cpu > 1 ? ` cpu/${cpu}` : ''); }
    catch (error) {
      // One scenario that fails does not take the others with it, and the run still ends as failed.
      failed[current] = error.message; process.exitCode = 1;
      console.error(`Failed ${current}: ${error.message.replace(/\s+/g, ' ')}`);
      Object.assign(server.state, { fail: false, ttlMs: 3_600_000 });
      await chrome.closePages();
    }
  }
  results.environment.busyAfter = await busy();
  if (options.check && !Object.keys(failed).length) {
    // Counts, not times: they do not depend on the machine or on what else it is running.
    const { results: r } = results;
    const limits = [['components rendered by a drag', r['renders drag p25'].renders, 300], ['components rendered by a resize', r['renders resize p25'].renders, resizeLimit],
      ['components rendered by a resize (fixed 30 moves, slower paced control)', r['renders resize fixed30 p25'].renders, resizeLimit],
      ['components rendered by opening a menu', r['renders open menu p25'].renders, 200], ['rows mounted for 5,000 assets', r['watchlist 5000'].rows, 80],
      ['workspace writes to select an asset', r['renders select asset p25'].writes, 1], ['repeated requests on opening', r['requests p25'].repeated, 1]];
    for (const [name, value, limit] of limits) console.log(value > limit ? 'FAIL' : 'ok  ', name, value, 'limit', limit);
    // The starting width counts as one: fewer than two means the continuous gesture resized nothing.
    const { widths } = r['renders resize p25'];
    console.log(widths < 2 ? 'FAIL' : 'ok  ', 'widths seen by the continuous resize', widths, 'minimum', 2);
    console.log('info', 'widths seen by the fixed 30-move resize', r['renders resize fixed30 p25'].widths);
    if (widths < 2 || limits.some(([, value, limit]) => value > limit)) process.exitCode = 1;
  }
  save();
} finally {
  await chrome.close();
  await server.close();
}
