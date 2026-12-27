// node scripts/chart-bench/run.mjs [--ref=origin/main] [--only=open,switch,...] [--headless] [--latency=120] [--out=file.json] [--no-build] [--profile] [--throttle=4] [--data=bars.sqlite] [--trace]
// `engine`: the engine alone, in scenarios of their own (engine-base, engine-draw500, ...). `--throttle`: a slower processor, by Chrome.
// `--data`: real bars from a private SQLite file, for the engine-real scenarios. `--trace`: garbage collection, paint and raster times.
// Measures the chart in the installed Chrome, over the DevTools protocol, with a production build and synthetic data.
// Times are processing times read inside the page; `cpu` is the main-thread task time Chrome reports for the scenario.
import { writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { buildBench } from './build.mjs';
import { openChrome } from './chrome.mjs';
import { LAST_SESSION, configureMarketSource } from './market.mjs';
import { dailySample, realBars } from './real.mjs';
import { serveBench } from './server.mjs';

// The binding of LAST_SESSION follows the real bars; the synthetic ones come back after them.
const synthetic = LAST_SESSION;
const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, value = true] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const only = typeof args.only === 'string' ? args.only.split(',') : undefined;
const wants = name => !only || only.includes(name);

const round = value => Math.round(value * 100) / 100;
export function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = share => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)];
  return sorted.length ? { n: sorted.length, median: round(at(0.5)), p75: round(at(0.75)), p95: round(at(0.95)), ...(sorted.length >= 100 ? { p99: round(at(0.99)) } : {}), max: round(sorted.at(-1)) } : { n: 0 };
}

const { name, outDir } = args['no-build'] ? { name: String(args.ref ?? 'work'), outDir: join(import.meta.dirname, '../../node_modules/.chart-bench/dist-' + (args.ref ?? 'work')) } : await buildBench(args.ref, { readable: !!args.profile });
const latencyMs = Number(args.latency ?? 120);
const server = await serveBench(outDir, { latencyMs });
const chrome = await openChrome({ headless: !!args.headless });
const dpr = Number(args.dpr ?? 1);
if (dpr !== 1) await chrome.page('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: dpr, mobile: false });
const result = { build: name, date: new Date().toISOString(), browser: chrome.version, headless: !!args.headless, viewport: '1920x1080@1', latencyMs,
  cpu: cpus()[0].model.trim(), memoryGiB: round(totalmem() / 2 ** 30), data: 'synthetic (market.mjs)', scenarios: {} };

async function run(expression) {
  const { result: value, exceptionDetails } = await chrome.page('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return value.value;
}
const metrics = async () => Object.fromEntries((await chrome.page('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]));
async function open(params) {
  server.state.requests.length = 0;
  await chrome.page('Page.navigate', { url: `${server.url}/?${new URLSearchParams(params)}` });
  for (let i = 0; i < 200; i++) {
    if (await run('return !!window.bench').catch(() => false)) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  return await run('if (!window.bench) throw new Error("The benchmark page did not start"); return await bench.opened').catch(error => {
    throw new Error([error.message, ...chrome.errors].join('\n'));
  });
}
const throttle = Number(args.throttle ?? 1);
if (throttle > 1) await chrome.page('Emulation.setCPUThrottlingRate', { rate: throttle });
// The display's own interval, with nothing to draw: the frames lost are counted against it, whatever the screen.
await chrome.page('Page.navigate', { url: server.url + '/missing' });
await new Promise(resolve => setTimeout(resolve, 400));
const refresh = await run('const times = []; await new Promise(done => { const step = time => { times.push(time); times.length < 91 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); }); return times.slice(1).map((time, i) => time - times[i]).sort((a, b) => a - b)[45]');
Object.assign(result, { throttle, refreshMs: round(refresh), viewport: '1920x1080@' + dpr });
if (args.data) result.data = 'Recorded SQLite bars for real-* and resize-*; controlled clock, quotes and network; synthetic bars for other scenarios';
/** Frames as the person sees them. A millisecond of tolerance: the display's clock jitters around its interval. */
const smooth = gaps => { const total = gaps.reduce((sum, gap) => sum + gap, 0), over = ms => gaps.filter(gap => gap > ms + 1).length;
  return { fps: round(1000 * gaps.length / total), droppedPct: round(100 * Math.max(0, 1 - gaps.length / Math.max(1, Math.round(total / refresh)))), over16: over(16.7), over33: over(33.4), over50: over(50) }; };
/** Main thread, garbage collection, paint and raster inside a scenario, from Chrome's own trace. */
async function traced(work) {
  const events = [];
  const listen = ({ method, params }) => { if (method === 'Tracing.dataCollected') events.push(...params.value); };
  chrome.listeners.add(listen);
  await chrome.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.gc', 'v8'] } });
  await work();
  const complete = new Promise(resolve => chrome.listeners.add(function done({ method }) { if (method === 'Tracing.tracingComplete') { chrome.listeners.delete(done); resolve(); } }));
  await chrome.send('Tracing.end');
  await complete;
  chrome.listeners.delete(listen);
  const sum = {};
  for (const { name, ph, dur } of events) if (ph === 'X' && /^(MinorGC|MajorGC|V8\.GC_|Paint$|Layerize|Commit$|RasterTask|GPUTask|UpdateLayoutTree|Layout$|FunctionCall)/.test(name) && !/^V8\.GC_.*_/.test(name)) {
    const entry = sum[name] ??= { n: 0, ms: 0, max: 0 }; entry.n++; entry.ms = round(entry.ms + dur / 1000); entry.max = Math.max(entry.max, round(dur / 1000));
  }
  return sum;
}
async function shot(file) {
  const { data } = await chrome.page('Page.captureScreenshot', { format: 'png' });
  writeFileSync(file, Buffer.from(data, 'base64'));
}
const settle = ms => run(`await new Promise(r => setTimeout(r, ${ms}))`);
/** Runs a page script between two readings of the counters. */
async function measured(expression) {
  await run('bench.probe.reset()');
  if (args.profile) { await chrome.page('Profiler.setSamplingInterval', { interval: 200 }); await chrome.page('Profiler.start'); }
  const before = await metrics(), requests = server.state.requests.length;
  const value = typeof expression === 'function' ? await expression() : await run(expression);
  const after = await metrics();
  if (args.profile) report((await chrome.page('Profiler.stop')).profile);
  const { frames, tasks, commits, clears } = await run('const { frames, tasks, commits, clears } = bench.probe; return { frames: frames.map(f => f.ms), tasks, commits, clears }');
  return { value, frames, tasks, commits, clears, cpuMs: round((after.TaskDuration - before.TaskDuration) * 1000), scriptMs: round((after.ScriptDuration - before.ScriptDuration) * 1000), styleMs: round((after.RecalcStyleDuration + after.LayoutDuration - before.RecalcStyleDuration - before.LayoutDuration) * 1000),
    requests: server.state.requests.length - requests };
}
async function memory() {
  await chrome.page('HeapProfiler.collectGarbage');
  const { JSHeapUsedSize, Nodes, JSEventListeners } = await metrics();
  return { heapMiB: round(JSHeapUsedSize / 2 ** 20), nodes: Nodes, listeners: JSEventListeners };
}
/** Self and total time per function, for `--profile` (built without minification). */
function report({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  for (const node of nodes) for (const child of node.children ?? []) byId.get(child).parent = node;
  const self = new Map(), total = new Map();
  samples.forEach((id, i) => {
    const seen = new Set();
    for (let node = byId.get(id), first = true; node; node = node.parent, first = false) {
      const key = node.callFrame.functionName || '(anonymous ' + node.callFrame.url.split('/').pop().slice(0, 18) + ':' + node.callFrame.lineNumber + ')';
      if (first) self.set(key, (self.get(key) ?? 0) + timeDeltas[i] / 1000);
      if (!seen.has(key)) { seen.add(key); total.set(key, (total.get(key) ?? 0) + timeDeltas[i] / 1000); }
    }
  });
  const top = (map, n) => [...map].filter(([key]) => !/^\((idle|root|program)\)$/.test(key)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, ms]) => key + ' ' + round(ms)).join(' | ');
  console.log('  self ms:', top(self, 24));
  console.log('  total ms:', top(total, 45));
}
/** `count` real mouse events, about one every `every` ms, over the first chart. */
async function gesture(kind, count = 180, every = 8) {
  const { left, top, width, height } = await run('return bench.plot()');
  const x = left + width * 0.45, y = top + height * 0.3;
  const mouse = (type, x, y, extra = {}) => chrome.page('Input.dispatchMouseEvent', { type, x, y, pointerType: 'mouse', ...extra });
  await mouse('mouseMoved', x, y);
  // pan: side to side. flip: fast, turning back every 12 events. free: with a manual price scale, across and up and down.
  // scale and dates: the price and the time axis dragged. pinch: Ctrl+wheel, anchored at the cursor, a notch every event.
  const drags = ['pan', 'flip', 'free', 'scale', 'dates'].includes(kind);
  const from = kind === 'scale' ? [left + width - 20, y] : kind === 'dates' ? [x, top + height - 8] : [x, y];
  const position = i => {
    const wave = Math.sin(i / 20);
    if (kind === 'flip') { const at = i % 24; return [x + (at < 12 ? at : 24 - at) * 45 - 270, y]; }
    if (kind === 'scale') return [from[0], y + wave * height * 0.15];
    if (kind === 'dates') return [x + wave * width * 0.1, from[1]];
    return [x + wave * width * 0.35, y + (kind === 'pan' ? 0 : wave * height * 0.2)];
  };
  await mouse('mouseMoved', ...from);
  if (drags) await mouse('mousePressed', ...from, { button: 'left', buttons: 1, clickCount: 1 });
  await settle(100);
  const m = await measured(async () => {
    await run('bench.watchInput()');
    const sent = [];
    const begin = performance.now();
    for (let i = 0; i < count; i++) {
      sent.push(kind === 'zoom' || kind === 'pinch' ? mouse('mouseWheel', x, y, { deltaX: 0, deltaY: Math.floor(i / 20) % 2 ? 40 : -40, ...(kind === 'pinch' ? { modifiers: 2 } : {}) })
        : mouse('mouseMoved', ...position(i), drags ? { button: 'left', buttons: 1 } : {}));
      const wait = begin + (i + 1) * every - performance.now();
      if (wait > 1) await new Promise(resolve => setTimeout(resolve, wait));
    }
    await Promise.all(sent);
    return await run('await new Promise(r => setTimeout(r, 60)); bench.input.stop(); return { response: bench.input.response, work: bench.input.work, gaps: bench.input.gaps }');
  });
  if (drags) await mouse('mouseReleased', ...position(count - 1), { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', 5, 5);
  // cpu: the whole main thread per frame shown, React, style and layout included.
  return { work: stats(m.value.work), response: stats(m.value.response), frame: stats(m.frames), gap: stats(m.value.gaps), ...smooth(m.value.gaps), lateFrames: m.value.gaps.filter(gap => gap > 25).length,
    cpuPerFrame: round(m.cpuMs / m.value.gaps.length), scriptPerFrame: round(m.scriptMs / m.value.gaps.length), stylePerFrame: round(m.styleMs / m.value.gaps.length), commits: m.commits, longTasks: m.tasks.length, clears: m.clears };
}
/**
 * A border, a corner or a shared divider dragged by the real mouse: slowly, fast, and turning back suddenly. Every
 * displayed frame is compared with itself: does the canvas fill its panel (`apart`, in px and frames), and does the
 * chart move again after the panel has stopped (`again`)? `shake`: how much the newest bar moves on the screen, in
 * px, when its side of the panel stands still. 60 fps says none of it.
 */
async function resize(handle, { x = 0, y = 0 }, shotTo) {
  const mouse = (type, px, py, extra = {}) => chrome.page('Input.dispatchMouseEvent', { type, x: px, y: py, pointerType: 'mouse', ...extra });
  // `axis`: the price scale instead, inside a panel that stands still. The candles may stretch, never go sideways.
  const axis = handle === 'axis';
  const from = await run(axis ? `const b = bench.plot(), g = document.querySelector('.dashboard-grid').getBoundingClientRect(); return { x: b.left + b.width - 20, y: b.top + b.height * 0.3, cell: g.width / 36, row: g.height / 36 }` : `const h = document.querySelector(${JSON.stringify(handle)}); if (!h) throw new Error('No handle: ' + ${JSON.stringify(handle)}); const b = h.getBoundingClientRect(), g = document.querySelector('.dashboard-grid').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height * 0.4, cell: g.width / 36, row: g.height / 36 }`);
  await mouse('mouseMoved', from.x, from.y);
  await mouse('mousePressed', from.x, from.y, { button: 'left', buttons: 1, clickCount: 1 });
  await settle(100);
  // Cells away from the start: out and back in 2.4 s, then in 0.5 s, then jumps of three cells turning back at once.
  const path = ms => ms < 2400 ? (1 - Math.cos(ms / 2400 * 2 * Math.PI)) / 2 : ms < 3900 ? (1 - Math.cos((ms - 2400) / 500 * 2 * Math.PI)) / 2 : Math.floor((ms - 3900) / 130) % 2 ? 0.25 : 0.85;
  const m = await measured(async () => {
    await run('bench.watchResize()');
    const sent = [], begin = performance.now();
    for (let ms = 0; ms < 5200; ms = performance.now() - begin) {
      const share = path(ms);
      sent.push(mouse('mouseMoved', from.x + share * x * from.cell, from.y + share * y * from.row, { button: 'left', buttons: 1 }));
      await new Promise(resolve => setTimeout(resolve, 7));
    }
    await Promise.all(sent);
    return await run('await new Promise(r => setTimeout(r, 200)); return bench.resizeSeen()');
  });
  await mouse('mouseReleased', from.x, from.y, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', 5, 5);
  await settle(400);
  const seen = m.value, gaps = seen.slice(1).map((frame, i) => frame.time - seen[i].time).filter(gap => gap > 0);
  // Only for a drag from the left: the bars keep their distance to the right edge.
  const tails = handle.endsWith('-w') ? seen.map(({ charts: [chart] }) => Math.round(chart.box[0]) + chart.at[0]) : [];
  const out = { steps: 0, ...(tails.length && { shake: round(Math.max(...tails) - Math.min(...tails)) }), apart: { frames: 0, maxPx: 0, longest: 0 }, again: { frames: 0, maxPx: 0 }, renders: 0 };
  for (let c = 0; c < seen[0].charts.length; c++) {
    let run = 0;
    seen.forEach((frame, i) => {
      const now = frame.charts[c], before = seen[i - 1]?.charts[c];
      const gap = Math.max(...now.box.map((edge, side) => Math.abs(edge - now.canvas[side])));
      out.apart.maxPx = Math.max(out.apart.maxPx, round(gap));
      if (gap > 1) { out.apart.frames++; run++; out.apart.longest = Math.max(out.apart.longest, run); } else run = 0;
      if (!before) return;
      out.renders += now.renders - before.renders;
      const size = chart => [chart.box[2] - chart.box[0], chart.box[3] - chart.box[1]];
      if (size(now).some((value, side) => Math.abs(value - size(before)[side]) > 0.01)) out.steps++;
      else if (now.at && before.at) {
        const moved = Math.max(...now.at.slice(0, axis ? 2 : 3).map((value, k) => Math.abs(value - before.at[k])));
        out.again.maxPx = Math.max(out.again.maxPx, round(moved));
        if (moved > 0.5) out.again.frames++;
      }
    });
  }
  if (shotTo) writeFileSync(shotTo, JSON.stringify(seen));
  return { ...out, frames: seen.length, gap: stats(gaps), ...smooth(gaps), cpuPerFrame: round(m.cpuMs / seen.length), scriptPerFrame: round(m.scriptMs / seen.length), stylePerFrame: round(m.styleMs / seen.length), frame: stats(m.frames), commits: m.commits, longTasks: m.tasks.length };
}
/**
 * Real drags back through the history (`forward`: towards the newest bar) at `speed` px/s, over most of the plot, then
 * the pointer goes back and drags again, until `bars` chart bars have passed, or `ms`. `hold`: a single drag.
 */
async function travel({ speed, bars, forward = false, hold = false, ms = 20_000, spacing, rest = 1500, kind = 'mouse' }) {
  const { left, top, width, height } = await run('return bench.plot()');
  const y = top + height * 0.3, near = left + 40, far = left + width - 120;
  const mouse = (type, x, extra = {}) => chrome.page('Input.dispatchMouseEvent', { type, x, y, pointerType: 'mouse', ...extra });
  // Counted from the first gesture, the zoom included: a build that loads during it must not start the drag with a hidden
  // lead. Frames and CPU are those of the drag.
  const bytes = server.state.bars, asked = server.state.requests.length;
  // Turning touch on restyles the whole page (Chrome's own work, 250–450 ms at 4x in any version): not part of the drag.
  if (kind === 'touch') { await chrome.page('Emulation.setTouchEmulationEnabled', { enabled: true }); await settle(700); }
  await run('bench.watchTrip()');
  if (spacing) {
    // Zoomed out first by Ctrl+wheel over the newest bars, as a person does to see years at once.
    await run(`const el = document.querySelector(".chart-panel-canvas"), box = el.getBoundingClientRect(); for (let i = 0; i < 200 && bench.place().visible < box.width / ${spacing}; i++) { el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40, clientX: box.left + 200, clientY: box.top + 200 })); await new Promise(requestAnimationFrame); }`);
    await settle(rest);
  }
  const start = await run('return bench.place()');
  const m = await measured(async () => {
    await run('bench.dragStarts()');
    const begin = performance.now();
    let place = start;
    // Wheel notches, touchpad steps and repeated keys, about 60 or 30 a second.
    const step = { wheel: () => mouse('mouseWheel', near + 300, { deltaX: -100, deltaY: 0 }), zoom: () => mouse('mouseWheel', near + 300, { deltaX: 0, deltaY: 100 }),
      keys: () => chrome.page('Input.dispatchKeyEvent', { type: 'rawKeyDown', autoRepeat: true, key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 }) }[kind];
    if (step) {
      await mouse('mousePressed', near + 300, { button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mouseReleased', near + 300, { button: 'left', clickCount: 1 });
      for (let i = 0; i < bars; i++) { await step(); await new Promise(resolve => setTimeout(resolve, kind === 'keys' ? 30 : 14)); }
      return { place: await run('return bench.place()'), ms: performance.now() - begin };
    }
    const touch = (type, x) => chrome.page('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const [press, drag, release] = kind === 'touch' ? [x => touch('touchStart', x), x => touch('touchMove', x), x => touch('touchEnd', x)] :
      [x => mouse('mousePressed', x, { button: 'left', buttons: 1, clickCount: 1 }), x => mouse('mouseMoved', x, { button: 'left', buttons: 1 }), x => mouse('mouseReleased', x, { button: 'left', clickCount: 1 })];
    while (performance.now() - begin < ms) {
      const [from, to] = forward ? [far, near] : [near, far];
      if (kind === 'mouse') await mouse('mouseMoved', from);
      await press(from);
      const pressed = performance.now(), sent = [];
      const span = Math.abs(to - from), sign = Math.sign(to - from);
      for (let at = 0; at < span;) {
        await new Promise(resolve => setTimeout(resolve, 6));
        at = Math.min(span, (performance.now() - pressed) / 1000 * speed);
        sent.push(drag(from + sign * at));
      }
      await Promise.all(sent);
      await release(to);
      place = await run('return bench.place()');
      const passed = Math.abs((place.count - 1 - place.right) - (start.count - 1 - start.right));
      if (hold || passed >= bars || (forward ? place.right >= place.count - 1 : place.start && place.left < 1)) break;
    }
    return { place, ms: performance.now() - begin };
  });
  await settle(700);
  const trip = await run('return bench.tripResult()'), end = await run('return bench.place()');
  await mouse('mouseMoved', 5);
  const spell = ({ count, ms, longest }) => ({ count, ms: round(ms), longest: round(longest) });
  return { ms: round(m.value.ms), passed: round(Math.abs((end.count - 1 - end.right) - (start.count - 1 - start.right))), blank: spell(trip.blank), cold: spell(trip.cold), jumps: trip.jumps,
    requests: server.state.requests.length - asked, barsLoaded: server.state.bars - bytes, unusedBars: Math.max(0, Math.round(end.left)), arrival: stats(trip.arrivals),
    gap: stats(trip.gaps), ...smooth(trip.gaps), lateFrames: trip.gaps.filter(gap => gap > 25).length, frames: trip.gaps.length, longTasks: stats(m.tasks), cpuPerFrame: round(m.cpuMs / trip.gaps.length) };
}
const began = performance.now();
const save = (key, value) => {
  result.scenarios[key] = value;
  if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n');
  console.log(key, JSON.stringify(value));
  if (args.progress) console.error(`  ${Math.round((performance.now() - began) / 1000)} s  ${key}: ${value.fps ? value.fps + ' fps, ' : ''}${value.gap ? 'p95 ' + value.gap.p95 + ' ms, ' : ''}${value.cpuPerFrame ?? '-'} ms CPU/frame`);
};

try {
  if (wants('open')) {
    const cold = [];
    for (let i = 0; i < 13; i++) cold.push(await open({ indicators: 5 }));
    // Where an opening goes: ms from the navigation to each step.
    save('open-steps', await run('const at = name => performance.getEntriesByName(name)[0]?.startTime; const first = n => performance.getEntriesByType("resource").filter(e => e.name.includes(n))[0]; const h = first("/api/chart-history"); return { bundle: performance.getEntriesByType("resource").filter(e => e.name.endsWith(".js")).reduce((n, e) => n + e.decodedBodySize, 0) / 1e6, bootMs: performance.timeOrigin && bench.startedAt, renderMs: bench.renderedAt, historyAsked: h.startTime, historyIn: h.responseEnd, candles: await bench.opened }'));
    if (args.profile) { await chrome.page('Profiler.setSamplingInterval', { interval: 200 }); await chrome.page('Profiler.start'); await open({ indicators: 5 }); report((await chrome.page('Profiler.stop')).profile);
      console.log(JSON.stringify(await run('return performance.getEntriesByType("resource").filter(e => e.duration > 5 || e.name.includes(".js")).map(e => [e.name.split("/").pop().slice(0, 40), Math.round(e.startTime), Math.round(e.responseEnd), Math.round(e.decodedBodySize / 1000)])'))); }
    if (args.shot) { await settle(500); await shot(args.shot); }
    save('open', { browserStart: round(cold[0]), firstCandles: stats(cold.slice(1)), requests: server.state.requests.length });
  }
  if (wants('switch')) {
    await open({ indicators: 5 });
    await settle(600);
    const start = await memory();
    server.state.peak = 0;
    // A person reading each chart for a moment, then moving down the list.
    const first = await measured('const out = []; for (const s of bench.symbols.slice(1)) { out.push(await bench.select(s)); await new Promise(r => setTimeout(r, 150)); } return out');
    save('switch-100-new', { time: stats(first.value), cpuPerSwitch: round(first.cpuMs / first.value.length), commitsPerSwitch: round(first.commits / first.value.length),
      longTasks: stats(first.tasks), requests: first.requests, peakConcurrency: server.state.peak });
    const back = await measured('const out = []; for (const s of bench.symbols.slice(-41, -1).reverse()) { out.push(await bench.select(s)); await new Promise(r => setTimeout(r, 60)); } return out');
    save('switch-40-cached', { time: stats(back.value), cpuPerSwitch: round(back.cpuMs / back.value.length), commitsPerSwitch: round(back.commits / back.value.length), longTasks: stats(back.tasks), requests: back.requests });
    save('memory-after-switches', { start, end: await memory(), mismatches: await run('return bench.mismatches'), cache: await run('const { series, bars, evictions } = bench.cache(); return { series, bars, evictions }') });
  }
  if (wants('rapid')) {
    await open({ indicators: 5 });
    await settle(600);
    const aborted = server.state.aborted;
    // The key held down: a new ticker every 40 ms, without waiting for the bars; then the time to the last one.
    const rapid = await measured(`const rows = bench.symbols.slice(1, 41); const buttons = rows.map(s => [...document.querySelectorAll('.market-stock-row th button')].find(b => b.textContent === s));
      for (const b of buttons.slice(0, -1)) { b.click(); await new Promise(r => setTimeout(r, 40)); } return await bench.select(rows.at(-1))`);
    await settle(500);
    save('rapid-40', { last: round(rapid.value), cpuMs: rapid.cpuMs, commits: rapid.commits, requests: rapid.requests, aborted: server.state.aborted - aborted, mismatches: await run('return bench.mismatches') });
  }
  // Down the list at a steady pace: held key, quick reading, reading. `ahead` compares prefetch depths.
  const depths = args.ahead ? String(args.ahead).split(',') : [undefined];
  if (wants('walk')) for (const ahead of depths) for (const [every, count] of [[60, 40], [120, 40], [250, 30], [600, 12]]) {
    if (args.pace && !String(args.pace).split(',').includes(String(every))) continue;
    await open({ indicators: 5, ...(ahead ? { ahead } : {}), ...(args.timeframe ? { timeframe: args.timeframe } : {}) });
    await settle(600);
    const aborted = server.state.aborted;
    const walk = await measured(`return await bench.walk(bench.symbols.slice(1, ${count + 1}), ${every})`);
    await settle(500);
    const shown = walk.value.filter(ms => ms !== null);
    save(`walk-${every}ms${ahead ? '-ahead' + ahead : ''}`, { shown: `${shown.length}/${count}`, within100: walk.value.filter(ms => ms !== null && ms < 100).length, time: stats(shown),
      cpuPerSwitch: round(walk.cpuMs / count), requests: walk.requests, aborted: server.state.aborted - aborted, mismatches: await run('return bench.mismatches.length') });
  }
  // Real key presses on the list (versions with arrow keys): a held key at the usual repeat rate, then released.
  if (wants('keys')) for (const charts of [1, 4]) {
    await open({ indicators: 5, charts });
    await settle(600);
    const { x, y } = await run('const { left, top, width, height } = document.querySelector(".market-stock-row th").getBoundingClientRect(); return { x: left + width - 3, y: top + height / 2 }');
    for (const type of ['mousePressed', 'mouseReleased']) await chrome.page('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    const key = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
    const held = await measured(async () => {
      for (let i = 0; i < 60; i++) {
        await chrome.page('Input.dispatchKeyEvent', { type: 'rawKeyDown', autoRepeat: i > 0, ...key });
        await new Promise(resolve => setTimeout(resolve, 33));
      }
      return await run('const start = performance.now(); await bench.settled(bench.symbols[60]); return performance.now() - start');
    });
    await chrome.page('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    save(`keys-held-${charts}chart`, { afterLastKey: round(held.value), frame: stats(held.frames), cpuPerSwitch: round(held.cpuMs / 60), requests: held.requests, mismatches: await run('return bench.mismatches.length'),
      selectedInView: await run('const row = document.querySelector(".market-stock-row[data-selected]").getBoundingClientRect(), box = document.querySelector(".market-watch-table").getBoundingClientRect(); return row.top >= box.top && row.bottom <= box.bottom') });
  }
  // A long stay: the whole list and the timeframes, over and over. Memory, nodes and listeners must level off.
  if (wants('soak') || (args.data && wants('real-soak'))) {
    const sample = args.data && wants('real-soak') ? dailySample(args.data) : null;
    const real = sample && realBars(args.data, sample, '1D');
    if (real) configureMarketSource(real.read, real.last);
    await open({ indicators: 10, charts: 2, ...(real && { session: real.last,
      closes: JSON.stringify(Object.fromEntries(sample.map(s => [s, real.read(s, '1D').at(-1).close]))) }) });
    await settle(600);
    const readings = [await memory()];
    for (let round = 0; round < 5; round++) {
      const times = await run('const times = []; for (const s of bench.symbols.slice(1)) times.push(await bench.select(s)); times.push(await bench.select(bench.symbols[0])); return times');
      await settle(400);
      readings.push(await memory());
      save((real ? 'real-' : '') + 'round-' + round, { time: stats(times), ...readings.at(-1) });
    }
    save((real ? 'real-' : '') + 'soak-500-switches', { readings, cache: await run('const { series, bars, maxBars } = bench.cache(); return { series, bars, maxBars }'), mismatches: await run('return bench.mismatches.length') });
    if (real) { configureMarketSource(undefined, synthetic); real.close(); }
  }
  if (wants('soak')) {
    await open({ indicators: 5 });
    await settle(600);
    const before = await memory();
    await run('for (let i = 0; i < 20; i++) for (const t of ["1W", "1M", "1h", "5m", "1D"]) await bench.timeframe(t, bench.symbols[0])');
    await settle(400);
    save('soak-100-timeframes', { before, after: await memory(), mismatches: await run('return bench.mismatches.length') });
  }
  if (wants('timeframe')) {
    await open({ indicators: 5 });
    await settle(400);
    const visit = 'for (const t of ["1W", "1M", "1h", "5m", "1D"]) { out.push([t, await bench.timeframe(t, bench.symbols[0])]); await new Promise(r => setTimeout(r, 150)); }';
    const first = await measured(`const out = []; ${visit} return out`);
    const cached = await measured(`const out = []; for (let i = 0; i < 6; i++) { ${visit} } return out`);
    await open({ indicators: 5 });
    await settle(400);
    const rested = await measured(`const out = []; for (const t of ["1W", "1M", "1h", "5m", "1D"]) { out.push([t, await bench.timeframe(t, bench.symbols[0], 250)]); await new Promise(r => setTimeout(r, 150)); } return out`);
    save('timeframe-pointer-250ms', { first: Object.fromEntries(rested.value.map(([t, ms]) => [t, round(ms)])), requests: rested.requests });
    save('timeframe', { first: Object.fromEntries(first.value.map(([t, ms]) => [t, round(ms)])), cached: stats(cached.value.map(item => item[1])),
      cachedBy: Object.fromEntries(['1W', '1M', '1h', '5m', '1D'].map(t => [t, stats(cached.value.filter(item => item[0] === t).map(item => item[1])).median])),
      cpuPerSwitch: round(cached.cpuMs / 30), requests: cached.requests });
  }
  for (const indicators of [0, 5, 10, 20]) if (wants('gestures') || wants('gestures-' + indicators)) {
    await open({ indicators, count: 1 });
    await settle(500);
    for (const kind of ['crosshair', 'pan', 'zoom']) save(`${kind}-${indicators}ind`, await gesture(kind));
  }
  if (wants('zoomed-out')) {
    // The whole head of the series in view (750 bars), with the ten studies.
    await open({ indicators: 10, count: 1 });
    await settle(400);
    await run('const el = document.querySelector(".chart-panel-canvas"), box = el.getBoundingClientRect(); for (let i = 0; i < 60; i++) { el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 60, clientX: box.left + box.width - 120, clientY: box.top + 200 })); await new Promise(requestAnimationFrame); }');
    await settle(600);
    for (const kind of ['crosshair', 'pan', 'zoom']) save(`${kind}-zoomed-out`, await gesture(kind, 120));
  }
  if (wants('drawings')) {
    await open({ indicators: 5, drawings: 40, count: 1 });
    await settle(500);
    for (const kind of ['crosshair', 'pan']) save(`${kind}-40drawings`, await gesture(kind, 120));
  }
  for (const indicators of [5, 20]) if (wants('live')) {
    server.state.live = true;
    await open({ indicators, live: 1, count: 1 });
    await settle(500);
    const tick = await measured('const out = []; for (let i = 0; i < 30; i++) { await bench.tick(); await new Promise(r => setTimeout(r, 50)); } return out');
    save(`live-${indicators}ind`, { frame: stats(tick.frames), cpuPerUpdate: round(tick.cpuMs / 30), commitsPerUpdate: round(tick.commits / 30), clears: tick.clears });
    await open({ indicators, countdown: 1, count: 1, timeframe: '5m', clock: 'close' });
    await settle(500);
    const clock = await measured('await new Promise(r => setTimeout(r, 5000))');
    save(`countdown-${indicators}ind`, { cpuPerSecond: round(clock.cpuMs / 5), commits: clock.commits, clears: clock.clears });
    server.state.live = false;
  }
  // The engine alone: [page, gestures, how the page is prepared]. One page per scenario, about a second per gesture.
  const wide = 'const el = document.querySelector(".chart-panel-canvas"), box = el.getBoundingClientRect(); for (let i = 0; i < 60; i++) { el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 60, clientX: box.left + 200, clientY: box.top + 200 })); await new Promise(requestAnimationFrame); }';
  const engine = {
    'base': [{ indicators: 5 }, ['crosshair', 'pan', 'flip', 'zoom', 'pinch', 'scale', 'free', 'dates']],
    'ind20': [{ indicators: 20 }, ['crosshair', 'pan', 'zoom']],
    'wide': [{ indicators: 10 }, ['crosshair', 'pan', 'flip', 'zoom'], wide],
    'wide5m': [{ indicators: 5, timeframe: '5m' }, ['crosshair', 'pan', 'zoom'], wide],
    ...Object.fromEntries([0, 10, 50, 100, 500].map(drawings => ['draw' + drawings, [{ indicators: 5, drawings, mix: 1 }, ['crosshair', 'pan', 'zoom']]])),
    ...Object.fromEntries([2, 4, 8, 16].map(charts => ['charts' + charts, [{ indicators: 5, charts }, ['crosshair', 'pan']]])),
    'sync8': [{ indicators: 5, charts: 8, sync: 1 }, ['pan']],
    'live': [{ indicators: 10, live: 1 }, ['crosshair', 'pan']],
  };
  if (args.data) Object.assign(engine, {
    'real-1D': [{ indicators: 5, names: 'AAPL,SPY,QQQ' }, ['crosshair', 'pan', 'flip', 'zoom'], wide],
    'real-1D-20ind': [{ indicators: 20, names: 'SPY,AAPL,QQQ' }, ['crosshair', 'pan', 'zoom']],
    'real-1W': [{ indicators: 5, names: 'QQQ,SPY,AAPL', timeframe: '1W' }, ['crosshair', 'pan', 'zoom']],
    'real-5m': [{ indicators: 10, names: 'MSFT', timeframe: '5m' }, ['crosshair', 'pan', 'zoom'], wide],
    'real-1m': [{ indicators: 5, names: 'SPY', timeframe: '1m' }, ['crosshair', 'pan', 'zoom'], wide],
    'real-BTC': [{ indicators: 5, names: 'BTCUSD' }, ['crosshair', 'pan', 'zoom']],
  });
  for (const [name, [{ names, ...page }, kinds, prepare]] of Object.entries(engine)) if (wants('engine') || wants('engine-' + name)) {
    let real;
    if (names) {
      const list = names.split(','), base = { '1W': '1D' }[page.timeframe] ?? page.timeframe ?? '1D';
      const stored = symbol => symbol === 'BTCUSD' ? 'BTC/USD' : symbol;
      real = realBars(args.data, list.map(stored), base);
      configureMarketSource((symbol, interval) => real.read(stored(symbol), interval), real.last);
      Object.assign(page, { session: real.last, closes: JSON.stringify(Object.fromEntries(list.map(symbol => [symbol, real.read(stored(symbol), '1D').at(-1)?.close ?? 0]))) });
    }
    server.state.live = !!page.live;
    await open(page);
    await settle(700);
    if (prepare) { await run(prepare); await settle(1200); }
    for (const kind of kinds) {
      const ticks = page.live && run('window.ticking = true; while (window.ticking) { await bench.tick(); await new Promise(r => setTimeout(r, 200)); }');
      if (kind === 'free') { const { left, top, width, height } = await run('return bench.plot()'); await run(`const el = document.querySelector(".chart-panel-canvas"); el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 20, clientX: ${left + width - 20}, clientY: ${top + height * 0.3} }))`); }
      let value;
      const cost = args.trace ? await traced(async () => { value = await gesture(kind, 150); }) : (value = await gesture(kind, 150), undefined);
      if (ticks) { await run('window.ticking = false'); await ticks; }
      save(`${name}-${kind}`, { ...value, ...(cost ? { trace: cost } : {}) });
    }
    if (args.shot) await shot(String(args.shot).replace('*', name));
    save(name + '-memory', { ...await memory(), bars: await run('return bench.place().count') });
    server.state.live = false;
    if (real) { configureMarketSource(undefined, synthetic); real.close(); }
  }
  // The history of one asset, dragged through: speeds, zooms, studies, connections, timeframes and the way back.
  const trips = {
    'slow': [{ indicators: 5 }, { speed: 300, bars: 250 }],
    'steady': [{ indicators: 5 }, { speed: 1200, bars: 1700 }],
    'fast': [{ indicators: 5 }, { speed: 3500, bars: 1700 }],
    'held': [{ indicators: 5 }, { speed: 900, hold: true, spacing: 2.5 }],
    // From the newest bars, with only the first answer in the cache.
    'cold': [{ indicators: 5 }, { speed: 2500, bars: 3000, spacing: 2.5, rest: 0 }],
    'zoom': [{ indicators: 5 }, { kind: 'zoom', bars: 40 }],
    'wheel': [{ indicators: 5 }, { kind: 'wheel', bars: 250 }],
    'keys': [{ indicators: 5, timeframe: '1m' }, { kind: 'keys', bars: 200 }],
    'touch': [{ indicators: 5 }, { kind: 'touch', speed: 2500, bars: 1700, spacing: 2.5, rest: 0 }],
    'years': [{ indicators: 5 }, { speed: 2000, bars: 3000, spacing: 2.5 }],
    '20ind': [{ indicators: 20 }, { speed: 2000, bars: 1700 }],
    '1W': [{ indicators: 5, timeframe: '1W' }, { speed: 2000, bars: 700 }],
    '5m': [{ indicators: 5, timeframe: '5m' }, { speed: 3500, bars: 3000 }],
    '1m': [{ indicators: 5, timeframe: '1m' }, { speed: 3500, bars: 3000 }],
    'deep': [{ indicators: 5, timeframe: '5m' }, { speed: 2000, bars: 6000, spacing: 2.5, rest: 0 }],
    // The first chart is dragged; the last one, which follows it, is measured.
    'sync2': [{ indicators: 5, charts: 2, sync: 1 }, { speed: 2000, bars: 1700 }],
    'sync8': [{ indicators: 5, charts: 8, sync: 1 }, { speed: 2000, bars: 600 }],
    'deep20': [{ indicators: 20, timeframe: '5m' }, { speed: 2000, bars: 6000, spacing: 2.5, rest: 0 }],
  };
  for (const [name, [page, gesture]] of Object.entries(trips)) if (wants('history') || wants('history-' + name)) {
    for (const latency of args.latencies ? String(args.latencies).split(',') : [args.latency ?? '120']) {
      // `varies`: 40 to 900 ms, the same sequence every time.
      server.state.latencyMs = latency === 'varies' ? n => [40, 300, 90, 900, 60, 500, 120][n % 7] : Number(latency);
      server.state.providerMs = Number(args.provider ?? 0);
      await open({ ...page, ...(args.travel ? { travel: args.travel } : {}) });
      await settle(900);
      const key = `history-${name}${args.latencies ? '-' + latency : ''}`;
      save(key, await travel(gesture));
      if (name === 'steady') {
        // Back to 2024 and again to where the trip ended: nothing should be asked twice.
        save(key + '-return', await travel({ ...gesture, speed: 3500, bars: 900, forward: true }));
        save(key + '-again', await travel({ ...gesture, speed: 3500, bars: 850 }));
      }
      if (args.shot) await shot(args.shot);
    }
    server.state.latencyMs = latencyMs;
  }
  const chartEdge = edge => `.grid-panel[data-kind=chart] > .grid-panel-resize-${edge}`;
  // [page, handle, cells across and down at the far end of the drag]
  const edges = {
    'east': [{ indicators: 5, room: 1 }, chartEdge('e'), { x: 7 }],
    'west': [{ indicators: 5 }, chartEdge('w'), { x: 9 }],
    'south': [{ indicators: 5, room: 1 }, chartEdge('s'), { y: 11 }],
    'north': [{ indicators: 5 }, chartEdge('n'), { y: 14 }],
    'corner': [{ indicators: 5, room: 1 }, chartEdge('se'), { x: 7, y: 11 }],
    'saved': [{ indicators: 5, room: 1, saved: 1 }, chartEdge('e'), { x: 7 }],
    'axis': [{ indicators: 5, saved: 1 }, 'axis', { y: 10 }],
    'touched': [{ indicators: 5, room: 1, touched: 1 }, chartEdge('e'), { x: 7 }],
    'wide': [{ indicators: 5, room: 1, wide: 1 }, chartEdge('e'), { x: 7 }],
    'heavy': [{ indicators: 20, drawings: 100, mix: 1, room: 1 }, chartEdge('se'), { x: 7, y: 11 }],
    'draw500': [{ indicators: 5, drawings: 500, mix: 1, room: 1 }, chartEdge('e'), { x: 7 }],
    'shared4': [{ indicators: 5, charts: 4, joined: 1 }, '.joined-panel-divider[data-axis=x][aria-label="Resize divider between Chart and Chart"]', { x: -8 }],
    'shared4-row': [{ indicators: 5, charts: 4, joined: 1 }, '.joined-panel-divider[data-axis=y]', { y: -10 }],
    'shared8': [{ indicators: 5, charts: 8, joined: 1 }, '.joined-panel-divider[data-axis=x][aria-label="Resize divider between Chart and Chart"]', { x: -3 }],
  };
  for (const [name, [{ touched, wide, ...page }, handle, way]] of Object.entries(edges)) if (wants('resize') || wants('resize-' + name)) {
    const real = args.data && realBars(args.data, ['AAPL', 'SPY', 'QQQ'], '1D');
    if (real) {
      configureMarketSource(real.read, real.last);
      page.session = real.last;
      page.closes = JSON.stringify(Object.fromEntries(['AAPL', 'SPY', 'QQQ'].map(symbol =>
        [symbol, real.read(symbol, '1D').at(-1).close])));
    }
    await open(page);
    await settle(700);
    // The person has moved the chart: from then on it no longer keeps the extent it opened with.
    if (touched) await gesture('pan', 30);
    if (wide) await run('const el = document.querySelector(".chart-panel-canvas"), box = el.getBoundingClientRect(); for (let i = 0; i < 200 && bench.place().visible < box.width / 1.2; i++) { el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40, clientX: box.left + 200, clientY: box.top + 200 })); await new Promise(requestAnimationFrame); }');
    if (touched || wide) await settle(900);
    save('resize-' + name, await resize(handle, way, args.frames ? args.frames + name + '.json' : undefined));
    if (real) { configureMarketSource(undefined, synthetic); real.close(); }
  }
  if (wants('history-soak')) {
    // The same years back and forth: nothing asked again, and memory that stays.
    await open({ indicators: 10 });
    await settle(900);
    const readings = [await memory()], requests = [], late = [];
    for (let round = 0; round < 6; round++) {
      const back = await travel({ speed: 3500, bars: 1700 }), ahead = await travel({ speed: 3500, bars: 1700, forward: true });
      requests.push(back.requests + ahead.requests); late.push(back.lateFrames + ahead.lateFrames);
      readings.push(await memory());
      console.log('history pass', round + 1, 'of 6');
    }
    save('history-soak', { readings, requests, late, cache: await run('const { series, bars, maxBars } = bench.cache(); return { series, bars, maxBars }') });
  }
  for (const charts of [2, 4, 8]) if (wants('charts') || wants('charts-' + charts)) {
    await open({ charts, indicators: 5 });
    await settle(700);
    const switches = await measured('const out = []; for (const s of bench.symbols.slice(1, 11)) { out.push(await bench.select(s)); await new Promise(r => setTimeout(r, 150)); } return out');
    // A build that switches faster would be measured closer to the page's start, while the browser still warms up.
    await settle(4000);
    save(`charts-${charts}-switch`, { time: stats(switches.value), cpuPerSwitch: round(switches.cpuMs / 10), requests: switches.requests });
    for (const kind of ['crosshair', 'pan']) save(`charts-${charts}-${kind}`, await gesture(kind, 120));
  }
  result.consoleErrors = [...new Set(chrome.errors)];
  if (result.consoleErrors.length) console.log('console errors', result.consoleErrors);
} finally {
  await chrome.close();
  server.close();
}
if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n');
