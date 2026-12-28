// node scripts/chart-bench/visual.mjs [--base=99b1a73] [--no-build] [--only=base,wide] [--out=dir] [--width=1916]
// The same pages and the same gestures in two builds: after each step, every chart as the screen shows it (its canvas
// layers put together), pixel by pixel, and the legend. `--tolerance`: channel levels that count as equal (0). Prints the steps that differ, with how many pixels and by how much, and saves both images of each to --out.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBench } from './build.mjs';
import { openChrome } from './chrome.mjs';
import { serveBench } from './server.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, value = true] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const base = String(args.base ?? '99b1a73');
const dist = name => join(import.meta.dirname, '../../node_modules/.chart-bench/dist-' + name);
const builds = args['no-build'] ? [dist(base), dist(String(args.work ?? 'work'))] : [(await buildBench(base)).outDir, (await buildBench()).outDir];

const pages = {
  base: { indicators: 5 }, ind20: { indicators: 20 }, wide: { indicators: 10, wide: 1 }, week: { indicators: 5, timeframe: '1W' }, month: { indicators: 5, timeframe: '1M' },
  hour: { indicators: 10, timeframe: '1h' }, wide5m: { indicators: 10, timeframe: '5m', wide: 1 }, minute: { indicators: 5, timeframe: '1m' },
  drawings: { indicators: 0, drawings: 64, mix: 1 }, 'drawings-wide': { indicators: 5, drawings: 500, mix: 1, wide: 1 }, trend: { indicators: 0, drawings: 40 }, charts4: { indicators: 5, charts: 4, sync: 1 },
};
// Gestures made by the page itself, so both builds get the same ones at the same points.
const steps = `
  const el = document.querySelector('.chart-panel-canvas'), box = el.getBoundingClientRect(), at = (fx, fy) => ({ clientX: Math.round(box.left + box.width * fx), clientY: Math.round(box.top + box.height * fy) });
  const frames = async n => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
  const pointer = (type, point, buttons = 0) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons, ...point }));
  const wheel = async (point, deltaY, times, extra = {}) => { for (let i = 0; i < times; i++) { el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ...point, ...extra })); await frames(1); } };
  const drag = async (from, to, moves = 12) => { pointer('pointerdown', from, 1); for (let i = 1; i <= moves; i++) { pointer('pointermove', { clientX: from.clientX + (to.clientX - from.clientX) * i / moves, clientY: from.clientY + (to.clientY - from.clientY) * i / moves }, 1); await frames(1); } };
  const whole = chart => { const layers = [...chart.querySelectorAll('canvas[data-layer]')].filter(canvas => canvas.width), out = document.createElement('canvas'); out.width = layers[0].width; out.height = layers[0].height; for (const layer of layers) out.getContext('2d').drawImage(layer, 0, 0); return out.toDataURL(); };
  const quiet = () => new Promise(resolve => setTimeout(resolve, 700));
  const list = [
    ['open', async () => {}],
    ...(WIDE ? [['zoomed out', async () => { await wheel(at(0.3, 0.3), 80, 50); await quiet(); }]] : []),
    ['crosshair', async () => pointer('pointermove', at(0.41, 0.33))],
    ['crosshair on a lower pane', async () => pointer('pointermove', at(0.63, 0.9))],
    ['holding a drag', async () => drag(at(0.3, 0.4), at(0.47, 0.4))],
    ['released', async () => { pointer('pointerup', at(0.47, 0.4)); await quiet(); }],
    ['zoomed in', async () => { await wheel(at(0.5, 0.4), -90, 9); await quiet(); }],
    ['pinched out at the cursor', async () => { await wheel(at(0.35, 0.4), 60, 14, { ctrlKey: true }); await quiet(); }],
    ['price scale stretched', async () => { await wheel({ clientX: box.right - 15, clientY: at(0, 0.3).clientY }, 60, 3); }],
    ['dragged across and down', async () => { await drag(at(0.5, 0.3), at(0.31, 0.45)); pointer('pointerup', at(0.31, 0.45)); await quiet(); }],
    ['a long drag back', async () => { for (let i = 0; i < 3; i++) { await drag(at(0.05, 0.3), at(0.9, 0.3), 20); pointer('pointerup', at(0.9, 0.3)); } await quiet(); await quiet(); }],
    ['back to the newest bar', async () => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); await quiet(); }],
    ['pointer out', async () => { pointer('pointerleave', at(0.5, 0.5)); }],
  ];`;
const chrome = await openChrome({ headless: !!args.headless });
// 1916 px: every column of the grid ends on a whole pixel, and the charts have the same size with or without rounding by edges.
if (args.width) await chrome.page('Emulation.setDeviceMetricsOverride', { width: Number(args.width), height: 1080, deviceScaleFactor: 1, mobile: false });
const run = async expression => { const { result, exceptionDetails } = await chrome.page('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text); return result.value; };
/** Every step of a page: the legend and each layer as PNG (lossless). */
async function capture(url, page) {
  await chrome.page('Page.navigate', { url: `${url}/?${new URLSearchParams(page)}` });
  for (let i = 0; i < 200 && !await run('return !!window.bench').catch(() => false); i++) await new Promise(resolve => setTimeout(resolve, 25));
  await run('await bench.opened; await new Promise(r => setTimeout(r, 900))');
  const kept = await run(steps.replace('WIDE', String(!!page.wide)) + `
    const out = [];
    for (const [name, step] of list) { await step(); await frames(3);
      out.push({ name, legend: [...document.querySelectorAll('.chart-data-line')].map(item => item.textContent).join(' / '), layers: [...document.querySelectorAll('.chart-panel-canvas')].map(whole) }); }
    window.captured = out; return out.map(({ name, legend, layers }) => ({ name, legend, layers: layers.length }));`);
  // One image per message: a page's images together pass what the connection carries.
  for (const [i, step] of kept.entries()) step.layers = await Promise.all(Array.from({ length: step.layers }, (_, k) => run(`return captured[${i}].layers[${k}]`)));
  return kept;
}
const difference = (a, b) => run(`const read = async url => { const bitmap = await createImageBitmap(await (await fetch(url)).blob()), canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); return ctx.getImageData(0, 0, bitmap.width, bitmap.height); };
  const [a, b] = await Promise.all([read(${JSON.stringify(a)}), read(${JSON.stringify(b)})]); if (a.width !== b.width || a.height !== b.height) return { size: true };
  let pixels = 0, most = 0, strong = 0; for (let i = 0; i < a.data.length; i += 4) { const d = Math.max(...[0, 1, 2, 3].map(k => Math.abs(a.data[i + k] - b.data[i + k]))); if (d) { pixels++; most = Math.max(most, d); if (d > 24) strong++; } } return { pixels, most, strong };`);
let compared = 0, different = 0, near = 0;
const servers = [];
try {
  for (const outDir of builds) servers.push(await serveBench(outDir, { latencyMs: 30 }));
  for (const [name, page] of Object.entries(pages)) {
    if (args.only && !String(args.only).split(',').includes(name)) continue;
    const [before, after] = [await capture(servers[0].url, page), await capture(servers[1].url, page)];
    // What arrives first (the asset or its benchmark) may order the panes differently, in the same build too: a page that
    // differs is opened again in both, and each step has to match one of the captures of the base.
    const seen = before.map(step => [step.layers.join()]);
    const same = () => after.every((step, i) => seen[i].includes(step.layers.join()));
    for (let again = 0; again < Number(args.tries ?? 0) && !same(); again++) {
      const [first, second] = [await capture(servers[0].url, page), await capture(servers[1].url, page)];
      first.forEach((step, i) => seen[i].push(step.layers.join()));
      after.forEach((step, i) => { if (!seen[i].includes(step.layers.join())) after[i] = second[i]; });
    }
    after.forEach((step, i) => { if (seen[i].includes(step.layers.join())) before[i] = { ...before[i], layers: step.layers }; });
    let bad = 0;
    for (const [i, step] of before.entries()) {
      if (step.legend !== after[i].legend) { bad++; console.log(`${name}, ${step.name}: legend\n  ${step.legend}\n  ${after[i].legend}`); }
      for (const [k, image] of step.layers.entries()) {
        compared++;
        if (image === after[i].layers[k]) continue;
        const gap = await difference(image, after[i].layers[k]);
        if (gap.most <= Number(args.tolerance ?? 0)) { near++; continue; }
        bad++;
        console.log(`${name}, ${step.name}, chart ${k}:`, JSON.stringify(gap));
        if (args.out) { mkdirSync(args.out, { recursive: true }); for (const [side, url] of [['before', image], ['after', after[i].layers[k]]]) writeFileSync(join(args.out, `${name}-${step.name}-${k}-${side}.png`.replaceAll(' ', '_')), Buffer.from(url.split(',')[1], 'base64')); }
      }
    }
    different += bad;
    console.log(`${name}: ${bad ? bad + ' differences' : 'identical'} in ${before.length} steps`);
  }
} finally { await chrome.close(); for (const server of servers) server.close(); }
console.log(`${compared} images compared, ${near} within the tolerance, ${different} differences`, chrome.errors.length ? [...new Set(chrome.errors)] : 'no console errors');
process.exitCode = different || chrome.errors.length ? 1 : 0;
