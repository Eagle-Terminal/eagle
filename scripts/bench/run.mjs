// node --import ./test/register-tsx.mjs scripts/bench/run.mjs [--dist artifacts/bench] [--groups load,grid] [--cpu 1,4] [--runs 5] [--out file.json]
import { readFile, writeFile } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';
import { parseArgs } from 'node:util';
import { launch } from './chrome.mjs';
import { startServer } from './server.mjs';

const { values: options } = parseArgs({ options: {
  dist: { type: 'string', default: 'artifacts/bench' }, groups: { type: 'string', default: 'load,switch,grid,watch,renders,idle' },
  cpu: { type: 'string', default: '1' }, runs: { type: 'string', default: '5' }, out: { type: 'string' },
  sizes: { type: 'string', default: '100,2000' }, layouts: { type: 'string', default: 'p8,p25' }, network: { type: 'string' }, requests: { type: 'boolean' }, check: { type: 'boolean' },
} });

const sleep = ms => new Promise(done => setTimeout(done, ms));
const round = value => Math.round(value * 10) / 10;
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
/** p95 needs 20 samples and p99 needs 100; below that only the maximum is honest. */
export function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { median: round(at(sorted, 0.5)), ...(sorted.length >= 20 ? { p95: round(at(sorted, 0.95)) } : {}),
    ...(sorted.length >= 100 ? { p99: round(at(sorted, 0.99)) } : {}), max: round(sorted.at(-1)), n: sorted.length };
}
const busy = async () => { const read = () => cpus().reduce(([idle, all], { times }) => [idle + times.idle, all + Object.values(times).reduce((a, b) => a + b)], [0, 0]);
  const a = read(); await sleep(500); const b = read(); return Math.round(100 * (1 - (b[0] - a[0]) / (b[1] - a[1]))); };

const script = await readFile(new URL('./page.js', import.meta.url), 'utf8');
const server = await startServer(options.dist);
const chrome = await launch();
if (options.requests) options.groups = 'requests';
if (options.check) Object.assign(options, { groups: 'renders,watch,requests', sizes: '5000', layouts: 'p25', runs: '1' });
const runs = Number(options.runs);
const results = { environment: { cpu: cpus()[0].model, threads: cpus().length, ramGB: round(totalmem() / 2 ** 30), freeGB: round(freemem() / 2 ** 30),
  busyBefore: await busy(), chrome: 'headless', dist: options.dist, date: new Date().toISOString() }, results: {} };
const put = (name, value) => { results.results[name] = value; console.log(name.padEnd(38), JSON.stringify(value)); };

async function open(names, { cpu = 1, active, cold = false } = {}) {
  const page = await chrome.page();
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
const settle = async page => { let last = -1; for (let quiet = 0; quiet < 4;) { await sleep(120); quiet = server.log.length === last ? quiet + 1 : 0; last = server.log.length; } await page.eval('__bench.until(() => true)'); };
const panelsOf = { p0: 0, p1: 1, p4: 4, p8: 8, p16: 16, p25: 25, p50: 50, charts: 4 };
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
const frameReport = list => { const frames = list.flatMap(item => item.frames), wall = list.reduce((sum, item) => sum + item.wall, 0);
  return { frame: summary(frames), fps: round(frames.length * 1000 / frames.reduce((a, b) => a + b, 0)), droppedPct: round(100 * frames.filter(ms => ms > 25).length / frames.length),
    longTasks: list.flatMap(item => item.long).length, longMs: Math.round(list.flatMap(item => item.long).reduce((a, b) => a + b, 0)),
    mainThreadPct: round(list.reduce((sum, item) => sum + item.cpu * item.wall, 0) / wall), scriptMs: Math.round(list.reduce((s, i) => s + i.script, 0) / list.length),
    layoutMs: Math.round(list.reduce((s, i) => s + i.layout, 0) / list.length), gesture: list[0].active }; };

const groups = {
  async load(cpu, tag) {
    for (const cold of [true, false]) for (const name of options.layouts.split(',')) {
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
      const page = await open('wl' + size, { cpu });
      await ready(page, 3); await settle(page);
      const nodes = await page.eval('document.querySelectorAll("*").length'), heap = (await page.metrics()).JSHeapUsedSize;
      const select = await page.eval(`(async () => { const out = []; for (let i = 0; i < ${runs * 4}; i++) { const row = document.querySelectorAll('.market-stock-row')[2 + i % 7], name = row.querySelector('th button').textContent;
        out.push(await __bench.timed(() => row.querySelector('th button').click(), () => document.querySelector('.market-stock-row[data-selected] th button')?.textContent === name)); } return out; })()`);
      const sort = await page.eval(`(async () => { const out = []; for (const title of ['PRICE', 'ATR', 'SMA50', 'PRICE / SMA50', 'ADR'].slice(0, ${runs})) { const head = [...document.querySelectorAll('.market-column-label')].find(b => b.title === title);
        out.push(await __bench.timed(() => head.click(), () => head.closest('th').getAttribute('aria-sort') === 'ascending')); } return out; })()`);
      const search = await page.eval(`(async () => { const input = document.querySelector('input[aria-label="Search assets"]'), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set, out = [];
        input.focus(); for (const text of ['A', 'AA', 'A', '', 'M', '']) out.push(await __bench.timed(() => { set.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); }, () => input.value === text)); input.blur(); return out; })()`);
      await page.eval('__bench.long.length = 0');
      const scroll = await page.eval(`(async () => { const view = document.querySelector('.market-watch-table'), stop = __bench.frames(); for (let i = 0; i < 60; i++) { view.scrollTop += 120; await new Promise(requestAnimationFrame); } return stop(); })()`);
      put(`watchlist ${size}${tag}`, { select: summary(select), sort: summary(sort), search: summary(search), scrollFrame: summary(scroll), rows: await page.eval(`document.querySelectorAll('.market-stock-row').length`), nodes, heapMB: round(heap / 2 ** 20) });
      if (page.errors.length) console.error(page.errors.slice(0, 3));
      await page.close();
    }
  },
  async renders(_, tag) {
    const page = await open('p25,wl2000');
    await ready(page, 25); await settle(page);
    const counted = async run => { await page.eval('__bench.commits = __bench.renders = __bench.writes.length = __bench.serialize.length = 0; __bench.count = true'); await run(); await sleep(300);
      return page.eval('(__bench.count = false, { commits: __bench.commits, renders: __bench.renders, writes: __bench.writes.length, writtenKB: Math.round(__bench.writes.reduce((s, w) => s + w.size, 0) / 1024), persistMs: Math.round(10 * (__bench.writes.reduce((s, w) => s + w.ms, 0) + __bench.serialize.reduce((s, w) => s + w.ms, 0))) / 10 })'); };
    put('renders drag p25' + tag, await counted(() => gesture(page, '.grid-panel:nth-of-type(2) .grid-panel-header', 420, 260)));
    put('renders resize p25' + tag, await counted(() => gesture(page, '.grid-panel:nth-of-type(1) > .grid-panel-resize-e', 90, 0)));
    put('renders select asset p25' + tag, await counted(() => page.eval(`document.querySelectorAll('.market-stock-row th button')[4].click()`)));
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
    const before = await heap(), cycles = runs * 20;
    for (let i = 0; i < cycles; i++) {
      const name = names[i % names.length], q = JSON.stringify(name);
      await page.eval(`(async () => { if (!document.querySelector('#apps-catalog')) await __bench.timed(() => document.querySelector('.topnav-tools .add-apps, .add-apps').click(), () => document.querySelector('#apps-catalog')); })()`);
      (i < names.length ? first : again).push(await page.eval(`__bench.timed(() => [...document.querySelectorAll('#apps-catalog button')].find(b => b.textContent.trim() === ${q}).click(),
        () => { const p = [...document.querySelectorAll('.grid-panel')].find(p => p.getAttribute('aria-label') === ${q}); return p && p.querySelector('.grid-panel-content')?.childElementCount; })`));
      menus.push(await page.eval(`__bench.timed(() => document.querySelector('[aria-label=' + CSS.escape('Options for ' + ${q}) + ']').click(), () => document.querySelector('.action-menu'))`));
      closes.push(await page.eval(`__bench.timed(() => [...document.querySelectorAll('.action-menu [role=menuitem]')].find(b => b.textContent.trim() === 'Delete').click(), () => __bench.panels() === 4)`));
    }
    put('panels open close' + tag, { firstOpen: summary(first), open: summary(again), menu: summary(menus), close: summary(closes), cycles, before, after: await heap(), errors: page.errors.length });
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

try {
  for (const cpu of options.cpu.split(',').map(Number)) for (const name of options.groups.split(',')) await groups[name](cpu, cpu > 1 ? ` cpu/${cpu}` : '');
  results.environment.busyAfter = await busy();
  if (options.check) {
    // Counts, not times: they do not depend on the machine or on what else it is running.
    const { results: r } = results;
    const limits = [['components rendered by a drag', r['renders drag p25'].renders, 300], ['components rendered by a resize', r['renders resize p25'].renders, 500],
      ['components rendered by opening a menu', r['renders open menu p25'].renders, 200], ['rows mounted for 5,000 assets', r['watchlist 5000'].rows, 80],
      ['workspace writes to select an asset', r['renders select asset p25'].writes, 1], ['repeated requests on opening', r['requests p25'].repeated, 1]];
    for (const [name, value, limit] of limits) console.log(value > limit ? 'FAIL' : 'ok  ', name, value, 'limit', limit);
    if (limits.some(([, value, limit]) => value > limit)) process.exitCode = 1;
  }
  if (options.out) await writeFile(options.out, JSON.stringify(results, null, 2));
} finally {
  await chrome.close();
  await server.close();
}
