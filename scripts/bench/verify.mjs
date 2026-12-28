// Real-browser checks jsdom cannot make. node --import ./test/register-tsx.mjs scripts/bench/verify.mjs [--dist artifacts/bench] [--base artifacts/bench-base]
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { launch } from './chrome.mjs';
import { startServer } from './server.mjs';

const { values: options } = parseArgs({ options: { dist: { type: 'string', default: 'artifacts/bench' }, base: { type: 'string' }, only: { type: 'boolean' } } });
const script = await readFile(new URL('./page.js', import.meta.url), 'utf8');
const sleep = ms => new Promise(done => setTimeout(done, ms));
const chrome = await launch();
const servers = [];
async function open(dist, name, panels, size) {
  const server = await startServer(dist);
  servers.push(server);
  const page = await chrome.page();
  if (size) await page.call('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: script + ";window.__saved = () => JSON.parse(localStorage.getItem('eagle.workspace.v1'));" });
  await page.call('Page.navigate', { url: server.origin + '/blank' });
  await sleep(200);
  await page.eval(`fetch('/fixture?names=${name}').then(r => r.text()).then(text => localStorage.setItem('eagle.workspace.v1', text))`);
  await page.call('Page.navigate', { url: server.origin + '/' });
  await page.eval(`__bench.until(() => document.querySelector('.dashboard-grid') && __bench.panels() >= ${panels})`);
  for (let last = -1; last !== server.log.length;) { last = server.log.length; await sleep(700); }
  return page;
}
const saved = '__saved()';
const passed = name => console.log('ok  ' + name);

try {
  const page = await open(options.dist, 'wl2000', 3);
  const symbols = await page.eval(`${saved}.looseDashboards.concat(__saved().folders.flatMap(f => f.dashboards)).find(d => d.id === __saved().activeDashboardId).marketData.lists.find(l => l.id === 'favorites').symbols`);
  const shown = `(() => { const view = document.querySelector('.market-watch-table').getBoundingClientRect(), head = document.querySelector('.market-watch-table thead').getBoundingClientRect().bottom;
    return [...document.querySelectorAll('.market-stock-row')].filter(r => { const b = r.getBoundingClientRect(); return b.top >= head - 1 && b.bottom <= view.bottom + 1; }).map(r => r.dataset.symbol); })()`;
  const scroll = top => page.eval(`(async () => { document.querySelector('.market-watch-table').scrollTop = ${top}; await __bench.until(() => true); await __bench.until(() => true); })()`);
  const filled = async () => { const list = await page.eval(shown), at = symbols.indexOf(list[0]); assert.ok(list.length > 5, 'rows on screen'); assert.deepEqual(list, symbols.slice(at, at + list.length)); return at; };
  assert.equal(await filled(), 0);
  const height = await page.eval(`document.querySelector('.market-watch-table').scrollHeight`);
  for (const part of [0.13, 0.5, 0.501, 0.9, 0.3]) { await scroll(height * part); assert.ok(Math.abs(await filled() - symbols.length * part) < 30); }
  await scroll(1e9);
  assert.equal((await page.eval(shown)).at(-1), symbols.at(-1));
  assert.ok(await page.eval(`document.querySelectorAll('.market-stock-row').length`) < 80);
  assert.equal(await page.eval(`document.querySelector('table[aria-label="Watchlist assets"]').getAttribute('aria-rowcount')`), '2001');
  passed('long watchlist: every position shows the right rows, up to the last one');

  await scroll(0);
  await page.eval(`document.querySelectorAll('.market-stock-row th button')[2].focus()`);
  await scroll(20_000);
  assert.equal(await page.eval(`document.activeElement.closest('.market-stock-row')?.dataset.symbol`), symbols[2]);
  const visited = [];
  for (let i = 0; i < 12; i++) {
    for (const type of ['keyDown', 'keyUp']) await page.call('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await page.eval('__bench.until(() => true)');
    visited.push(symbols.indexOf(await page.eval(`document.activeElement.closest('.market-stock-row')?.dataset.symbol`)));
  }
  assert.ok(visited.every((row, i) => row >= 2 && row - (visited[i - 1] ?? 2) <= 1) && visited.at(-1) > 3, 'Tab order ' + visited);
  passed('focus survives scrolling away and Tab goes on from the same row');

  await page.eval(`document.activeElement.blur()`);
  await scroll(0);
  await page.eval(`(async () => { const data = window.__data = new DataTransfer(), fire = (el, type) => { const b = el.getBoundingClientRect(); el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: b.left + 40, clientY: b.top + 2 })); };
    window.__fire = fire; window.__source = document.querySelector('.market-stock-row[data-symbol=${JSON.stringify(symbols[1])}]'); fire(__source, 'dragstart'); await __bench.until(() => document.querySelector('[data-watch-drag]')); })()`);
  await scroll(20_000);
  assert.equal(await page.eval('__source.isConnected'), true);
  const target = (await page.eval(shown))[3];
  await page.eval(`(async () => { const row = document.querySelector('.market-stock-row[data-symbol=${JSON.stringify(target)}]'); __fire(row, 'dragover'); await __bench.until(() => row.dataset.watchDrop); __fire(row, 'drop'); __fire(__source, 'dragend'); await __bench.until(() => ${saved}.looseDashboards.concat(__saved().folders.flatMap(f => f.dashboards)).find(d => d.id === __saved().activeDashboardId).marketData.lists.find(l => l.id === 'favorites').symbols[1] !== ${JSON.stringify(symbols[1])}); })()`);
  const moved = await page.eval(`${saved}.looseDashboards.concat(__saved().folders.flatMap(f => f.dashboards)).find(d => d.id === __saved().activeDashboardId).marketData.lists.find(l => l.id === 'favorites').symbols`);
  assert.equal(moved[moved.indexOf(target) - 1], symbols[1]);
  assert.deepEqual([...moved].sort(), [...symbols].sort());
  passed('a row dragged past the mounted rows lands where it is dropped and no asset is lost');
  assert.deepEqual(page.errors, []);
  await page.close();

  const touch = await open(options.dist, 'p4', 4, [1024, 768]);
  await touch.call('Emulation.setTouchEmulationEnabled', { enabled: true });
  const cell = await touch.eval(`(() => { const g = document.querySelector('.dashboard-grid').getBoundingClientRect(), e = document.querySelector('.grid-panel:nth-of-type(1) > .grid-panel-resize-s').getBoundingClientRect(); return { x: e.left + e.width / 2, y: e.top + 3, h: g.height / 36 }; })()`);
  const before = await touch.eval(`${saved}.looseDashboards.concat(__saved().folders.flatMap(f => f.dashboards)).find(d => d.id === __saved().activeDashboardId).panels[0].h`);
  const at = (type, y) => touch.call('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cell.x, y }] });
  await at('touchStart', cell.y);
  for (let i = 1; i <= 10; i++) await at('touchMove', cell.y - i * cell.h * 0.4);
  await at('touchEnd');
  await sleep(300);
  assert.equal(await touch.eval(`${saved}.looseDashboards.concat(__saved().folders.flatMap(f => f.dashboards)).find(d => d.id === __saved().activeDashboardId).panels[0].h`), before - 4);
  assert.deepEqual(touch.errors, []);
  passed('resizing by touch saves the new size');
  await touch.close();

  if (options.base) for (const [name, panels, size] of (options.only ? [['p25', 25]] : [['p8', 8], ['p25', 25], ['wl500', 3], ['p50', 40], ['p16', 16, [1920, 1080]], ['p8', 8, [1024, 768]]])) {
    const shots = [];
    for (const dist of [options.base, options.dist]) {
      const view = await open(dist, name, panels, size);
      await view.eval(`document.fonts.ready.then(() => { document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '*{caret-color:transparent!important;animation:none!important;transition:none!important}' })); })`);
      await sleep(300);
      shots.push((await view.call('Page.captureScreenshot', { format: 'png' })).data);
      assert.deepEqual(view.errors, []);
      await view.close();
    }
    const judge = await chrome.page();
    const diff = await judge.eval(`(async () => { const [a, b] = await Promise.all(${JSON.stringify(shots)}.map(async data => { const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob()); const c = new OffscreenCanvas(img.width, img.height).getContext('2d'); c.drawImage(img, 0, 0); return c.getImageData(0, 0, img.width, img.height); }));
      let n = 0, box = [1e9, 1e9, 0, 0]; for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 24) { n++; const x = i / 4 % a.width, y = Math.floor(i / 4 / a.width); box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]; }
      return { changedPixels: n, box: n ? box : null }; })()`);
    await judge.close();
    if (name === 'p25') await writeFile('artifacts/shot-p25.png', Buffer.from(shots[1], 'base64'));
    const label = name + (size ? '-' + size.join('x') : '');
    console.log(diff.changedPixels ? '??  ' : 'ok  ', 'same image as the base build:', label, JSON.stringify(diff));
    if (diff.changedPixels) for (const [i, data] of shots.entries()) await writeFile(`artifacts/shot-${label}-${i ? 'after' : 'before'}.png`, Buffer.from(data, 'base64'));
  }
} finally {
  await chrome.close();
  await Promise.all(servers.map(server => server.close()));
}
