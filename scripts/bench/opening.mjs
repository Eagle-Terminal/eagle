// Run from the repository root with node --import ./test/register-tsx.mjs scripts/bench/opening.mjs
// Production React, real entry and session watcher. Only the loopback server supplies data.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { build } from 'vite';
import { dependencyConfig } from '../../vite.config.mjs';
import { launch } from './chrome.mjs';
import { fixture } from './fixtures.mjs';
import { startServer } from './server.mjs';

const profile = process.argv.includes('--profile');
const rounds = profile ? 1 : Number(process.env.ROUNDS ?? 10);
const ref = 'b'.repeat(20), project = 'https://' + ref + '.supabase.co';
const id = '00000000-0000-4000-8000-000000000001';
const dist = 'artifacts/opening' + (profile ? '-profile' : process.argv.includes('--cold') ? '-cold' : '');
const settings = { EAGLE_ACCESS_ENV: 'staging', EAGLE_STAGING_PROJECT_REF: ref, VITE_EAGLE_SUPABASE_URL: project,
  VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_bench', EAGLE_HISTORY_PILOT: true };
await build({ configFile: false, envDir: false, envPrefix: [], logLevel: 'error', worker: { format: 'es' },
  define: Object.fromEntries(Object.entries(settings).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)])),
  resolve: { alias: { ...dependencyConfig.resolve.alias, ...(profile ? { 'react-dom/client': 'react-dom/profiling' } : {}) } },
  plugins: profile ? [{
    name: 'local-profiler', enforce: 'pre',
    transform(code, path) {
      if (!path.endsWith('/src/main.tsx')) return;
      return "import { Profiler } from 'react';\n" + code.replace('<StrictMode>',
        '<StrictMode><Profiler id="entry" onRender={(...args) => window.commits.push(args)}>').replace('</StrictMode>', '</Profiler></StrictMode>')
        .replace('function render(content', 'window.unmount = () => root.unmount(); function render(content');
    },
  }] : [],
  build: { outDir: dist, emptyOutDir: true, reportCompressedSize: false },
});
const accessMs = Number(process.env.ACCESS_MS ?? 400);
let approved = false;
const server = await startServer(dist, 0, async (req, res) => {
  if (req.method !== 'GET' || req.headers.authorization !== 'Bearer bench.token.here' || req.headers['x-eagle-opening'] !== '1') {
    return res.writeHead(403).end();
  }
  await wait(accessMs);
  approved = true;
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({
    account: { id, role: 'member', status: 'active', expiresAt: null }, openingProfile: { id, username: 'bench' },
  }));
});
const browser = await launch();
const results = [];
try {
  const page = await browser.page();
  const { call } = page;
  await call('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
  const session = { access_token: 'bench.token.here', refresh_token: 'bench', user: { id }, expires_at: Math.floor(Date.now()/1000) + 3600 };
  const prefix = 'eagle.account.v1:' + encodeURIComponent(project) + ':' + id + ':';
  const workspace = fixture(['opening5', 'p0']);
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.commits = [];
    localStorage.setItem('sb-${ref}-auth-token', JSON.stringify(${JSON.stringify(session)}));
    localStorage.setItem('${prefix}eagle.workspace.v1', ${JSON.stringify(workspace)});
    for (const scope of ['appearance', 'workspace', 'journal', 'builder'])
      localStorage.setItem('${prefix}eagle.sync.' + scope + '.enabled.v1', '0');
    addEventListener('click', e => { if (e.isTrusted && !window.clicked) window.clicked = performance.now() }, true);
  ` });
  async function until(expression) {
    const end = Date.now() + 5000;
    do {
      const result = await page.eval(expression);
      if (result) return result;
      await wait(5);
    } while (Date.now() < end);
    throw Error(JSON.stringify([expression, await page.eval('document.body.innerText.slice(0,350)'), page.errors.slice(0,2), server.log.slice(0,3)]));
  }
  async function click(selector) {
    const point = await until(`(() => {
      const r = document.querySelector('${selector}')?.getBoundingClientRect();
      return r?.width && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
  }
  async function sample(mode, cold) {
    await call('Page.navigate', { url: server.origin + '/blank' });
    await until("document.title === 'blank'");
    if (cold) await call('Network.clearBrowserCache');
    server.log.length = 0;
    approved = false;
    await call('Page.navigate', { url: server.origin + '/?eaglePerf=on&detail&startup=' + mode });
    await click('button.brand');
    assert(approved);
    const menu = await until("document.querySelector('#workspace-dropdown')?.checkVisibility() && performance.now()");
    await until("performance.getEntriesByName('eagle:chart').length");
    assert.equal(server.log[0], '/api/access');
    assert.equal(server.log.filter(s => s === '/api/access').length, 1);
    assert.deepEqual(page.errors, []);
    const row = await page.eval(`(() => {
      const marks = Object.fromEntries(performance.getEntriesByType('mark').filter(e => e.name.startsWith('eagle:')).map(e => [e.name.slice(6), e.startTime]));
      const nav = performance.getEntriesByType('navigation')[0];
      const resources = performance.getEntriesByType('resource');
      const access = resources.find(e => e.name.endsWith('/api/access'));
      const js = resources.filter(e => e.name.endsWith('.js') && e.startTime < marks.layout);
      return { html: nav.responseEnd, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        ...marks, start: access.startTime, ttfb: access.responseStart - access.requestStart, end: access.responseEnd,
        clicked, commits, jsBytes: js.reduce((n, e) => n + e.transferSize, 0),
        js: js.map(e => [e.name.split('/').pop(), e.startTime, e.responseEnd, e.encodedBodySize]),
        dashboard: document.querySelector('main.workspace')?.getAttribute('aria-label') };
    })()`);
    assert.equal(row.dashboard, 'Page opening5');
    assert(row.clicked >= row.layout && menu >= row.clicked && row.layout >= row.end);
    if (profile) assert(row.commits.length);
    return { mode, cold, ...row, menu, response: menu - row.clicked };
  }
  if (!profile) await sample('lazy', true);
  for (let i = 0; i < rounds; i++) {
    for (const mode of i % 2 ? ['direct','lazy'] : ['lazy','direct']) {
      const row = await sample(mode, process.argv.includes('--cold'));
      results.push(row);
      console.log(mode, ...['entry','client','watch','start','layout','menu','chart'].map(k => Math.round(row[k])));
    }
  }
  if (profile) {
    async function memory() {
      await wait(300);
      await call('HeapProfiler.collectGarbage');
      return { ...await call('Memory.getDOMCounters'), attached: await page.eval("document.querySelectorAll('*').length"),
        bytes: (await call('Runtime.getHeapUsage')).usedSize };
    }
    const memorySamples = [];
    for (let i = 0; i <= 20; i++) {
      if ([0,5,20].includes(i)) memorySamples.push(await memory());
      if (i === 20) break;
      await click('button.brand');
      await until("!document.querySelector('#workspace-dropdown')");
      await click('button.brand');
      await until("document.querySelector('#workspace-dropdown')?.checkVisibility()");
    }
    await page.eval('window.unmount()');
    await until("!document.querySelector('button.brand')");
    memorySamples.push(await memory());
    await wait(2500);
    memorySamples.push(await memory());
    await call('DOM.enable');
    const { detachedNodes } = await call('DOM.getDetachedDomNodes');
    const detached = detachedNodes.map(item => [item.treeNode.nodeName, item.retainedNodeIds.length]);
    results.at(-1).detached = detached;
    console.log(memorySamples);
    results.at(-1).memorySamples = memorySamples;
  }
  await writeFile(dist + '.json', JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  await server.close();
}
