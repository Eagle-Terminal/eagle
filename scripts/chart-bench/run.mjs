// node scripts/chart-bench/run.mjs [--ref=origin/main] [--only=open,switch,...] [--headless] [--latency=120] [--out=file.json] [--no-build] [--profile] [--profile]
// Measures the chart in the installed Chrome, over the DevTools protocol, with a production build and synthetic data.
// Times are processing times read inside the page; `cpu` is the main-thread task time Chrome reports for the scenario.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { buildBench } from './build.mjs';
import { serveBench } from './server.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, value = true] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const only = typeof args.only === 'string' ? args.only.split(',') : undefined;
const wants = name => !only || only.includes(name);

const chromePath = process.env.CHROME_PATH ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chromePath) throw new Error('Chrome not found: set CHROME_PATH');

async function openChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'eagle-bench-'));
  const child = spawn(chromePath, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-features=CalculateNativeWinOcclusion', '--window-size=1940,1180', ...(args.headless ? ['--headless=new'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start')), 20_000);
    child.stderr.on('data', data => { text += data; const found = /ws:\/\/\S+/.exec(text); if (found) { clearTimeout(timer); resolve(found[0]); } });
  });
  const socket = new WebSocket(endpoint);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  let next = 0;
  const waiting = new Map(), errors = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { const { resolve, reject } = waiting.get(message.id) ?? {}; waiting.delete(message.id);
      if (!resolve) return; // Answered after its limit.
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result); }
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
  });
  // A step without an answer fails by name, and so does whatever still waits when the browser goes away: neither holds the run.
  let gone = false;
  socket.addEventListener('close', () => { gone = true; for (const { reject } of waiting.values()) reject(new Error('Chrome closed the connection')); waiting.clear(); });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (gone) { reject(new Error('Chrome closed the connection')); return; }
    const id = ++next, late = setTimeout(() => { waiting.delete(id); reject(new Error(`No answer in 180 s: ${method} ${String(params.expression ?? '').slice(0, 160)}`)); }, 180_000);
    const ended = done => value => { clearTimeout(late); done(value); };
    waiting.set(id, { resolve: ended(resolve), reject: ended(reject) });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetInfos } = await send('Target.getTargets');
  const { sessionId } = await send('Target.attachToTarget', { targetId: targetInfos.find(item => item.type === 'page').targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await Promise.all(['Page', 'Runtime', 'Performance', 'HeapProfiler', 'Profiler'].map(domain => page(domain + '.enable')));
  await page('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await page('Page.bringToFront');
  return { page, errors, version: (await send('Browser.getVersion')).product,
    async close() {
      const exited = new Promise(resolve => child.exitCode !== null ? resolve() : child.once('exit', resolve));
      send('Browser.close').catch(() => {});
      const late = setTimeout(() => child.kill(), 10_000);
      await exited;
      clearTimeout(late);
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temporary profile */ }
    } };
}

const round = value => Math.round(value * 100) / 100;
export function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = share => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)];
  return sorted.length ? { n: sorted.length, median: round(at(0.5)), p95: round(at(0.95)), ...(sorted.length >= 100 ? { p99: round(at(0.99)) } : {}), max: round(sorted.at(-1)) } : { n: 0 };
}

const { name, outDir } = args['no-build'] ? { name: String(args.ref ?? 'work'), outDir: join(import.meta.dirname, '../../node_modules/.chart-bench/dist-' + (args.ref ?? 'work')) } : await buildBench(args.ref, { readable: !!args.profile });
const latencyMs = Number(args.latency ?? 120);
const server = await serveBench(outDir, { latencyMs });
const chrome = await openChrome();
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
  if (kind === 'pan') await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
  await settle(100);
  const m = await measured(async () => {
    await run('bench.watchInput()');
    const sent = [];
    const begin = performance.now();
    for (let i = 0; i < count; i++) {
      const wave = Math.sin(i / 20);
      sent.push(kind === 'zoom' ? mouse('mouseWheel', x, y, { deltaX: 0, deltaY: Math.floor(i / 20) % 2 ? 40 : -40 })
        : mouse('mouseMoved', x + wave * width * 0.35, y + (kind === 'pan' ? 0 : wave * height * 0.2), kind === 'pan' ? { button: 'left', buttons: 1 } : {}));
      const wait = begin + (i + 1) * every - performance.now();
      if (wait > 1) await new Promise(resolve => setTimeout(resolve, wait));
    }
    await Promise.all(sent);
    return await run('await new Promise(r => setTimeout(r, 60)); bench.input.stop(); return { response: bench.input.response, work: bench.input.work, gaps: bench.input.gaps }');
  });
  if (kind === 'pan') await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', 5, 5);
  // cpu: the whole main thread per frame shown, React, style and layout included.
  return { work: stats(m.value.work), response: stats(m.value.response), frame: stats(m.frames), gap: stats(m.value.gaps), lateFrames: m.value.gaps.filter(gap => gap > 25).length,
    cpuPerFrame: round(m.cpuMs / m.value.gaps.length), scriptPerFrame: round(m.scriptMs / m.value.gaps.length), stylePerFrame: round(m.styleMs / m.value.gaps.length), commits: m.commits, longTasks: m.tasks.length, clears: m.clears };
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
    if (kind === 'touch') await chrome.page('Emulation.setTouchEmulationEnabled', { enabled: true });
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
    gap: stats(trip.gaps), lateFrames: trip.gaps.filter(gap => gap > 25).length, frames: trip.gaps.length, longTasks: stats(m.tasks), cpuPerFrame: round(m.cpuMs / trip.gaps.length) };
}
const save = (key, value) => { result.scenarios[key] = value; console.log(key, JSON.stringify(value)); };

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
  if (wants('soak')) {
    await open({ indicators: 10, charts: 2 });
    await settle(600);
    const readings = [await memory()];
    for (let round = 0; round < 5; round++) {
      await run('for (const s of bench.symbols.slice(1)) { await bench.select(s); } await bench.select(bench.symbols[0])');
      await settle(400);
      readings.push(await memory());
    }
    save('soak-500-switches', { readings, cache: await run('const { series, bars, maxBars } = bench.cache(); return { series, bars, maxBars }'), mismatches: await run('return bench.mismatches.length') });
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
  if (wants('history-soak')) {
    // The same years back and forth: nothing asked again, and memory that stays.
    await open({ indicators: 10 });
    await settle(900);
    const readings = [await memory()], requests = [], late = [];
    for (let round = 0; round < 6; round++) {
      const back = await travel({ speed: 3500, bars: 1700 }), ahead = await travel({ speed: 3500, bars: 1700, forward: true });
      requests.push(back.requests + ahead.requests); late.push(back.lateFrames + ahead.lateFrames);
      readings.push(await memory());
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
