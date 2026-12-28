// node --import ./test/register-tsx.mjs scripts/bench/profile.mjs <opening|revisit> <layout> [--dist artifacts/bench] [--delay 20]
// Where the main thread goes, by function. Build first with NOMINIFY=1 so the names are readable.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { launch } from './chrome.mjs';
import { startServer } from './server.mjs';

const { values: options, positionals: [action, name] } = parseArgs({ allowPositionals: true, options: { dist: { type: 'string', default: 'artifacts/bench' }, delay: { type: 'string', default: '20' } } });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const script = await readFile(new URL('./page.js', import.meta.url), 'utf8');
const server = await startServer(options.dist), chrome = await launch();
server.state.delayMs = Number(options.delay);
const page = await chrome.page();
try {
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: script });
  await page.call('Page.navigate', { url: server.origin + '/blank' }); await sleep(200);
  await page.eval(`fetch('/fixture?names=${action === 'revisit' ? 'p4,' : ''}${name}').then(r => r.text()).then(text => localStorage.setItem('eagle.workspace.v1', text))`);
  await page.call('Profiler.enable'); await page.call('Profiler.setSamplingInterval', { interval: 200 });
  const click = label => page.eval(`__bench.button('${label}', document.querySelector('.topnav')).click()`);
  if (action === 'opening') await page.call('Profiler.start');
  await page.call('Page.navigate', { url: server.origin + '/' });
  await page.eval(`__bench.until(() => document.querySelector('.dashboard-grid') && __bench.panels() >= 1)`);
  await sleep(2500);
  if (action === 'revisit') {
    await click(name); await sleep(3500); await click('p4'); await sleep(1200);
    await page.call('Profiler.start');
    for (let i = 0; i < 4; i++) { await click(name); await sleep(900); await click('p4'); await sleep(500); }
  }
  const { nodes, samples, timeDeltas } = (await page.call('Profiler.stop')).profile, runs = action === 'revisit' ? 4 : 1;
  const byId = new Map(nodes.map(node => [node.id, node])), self = new Map(), total = new Map();
  for (const node of nodes) for (const child of node.children ?? []) byId.get(child).parent = node;
  samples.forEach((id, i) => { const seen = new Set();
    for (let node = byId.get(id), first = true; node; node = node.parent, first = false) {
      const { functionName, url, lineNumber } = node.callFrame, key = (functionName || 'anonymous') + ' ' + url.split('/').pop().slice(0, 14) + ':' + lineNumber;
      if (first) self.set(key, (self.get(key) ?? 0) + timeDeltas[i] / 1000);
      if (!seen.has(key)) { seen.add(key); total.set(key, (total.get(key) ?? 0) + timeDeltas[i] / 1000); }
    } });
  for (const [title, map, n] of [['self', self, 35], ['total', total, 80]]) console.log(title + ' ms per round\n' + [...map].filter(([key]) => !/^\((idle|root)\)/.test(key)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, ms]) => '  ' + (ms / runs).toFixed(1).padStart(7) + '  ' + key).join('\n'));
} finally { await chrome.close(); await server.close(); }
