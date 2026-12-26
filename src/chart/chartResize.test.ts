// The chart inside a panel being resized: panel and chart change in the same painted frame, and only once.
import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createChart, type Chart } from './engine/chart.ts';
import { toolDefaults } from './engine/index.ts';

const context = new Proxy({ canvas: document.createElement('canvas') } as Record<string | symbol, unknown>, {
  get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) :
    typeof key === 'string' && /^(create|get)/.test(key) ? () => ({ addColorStop() {} }) : () => {},
  set: (target, key, value) => { target[key] = value; return true; },
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => context;
const nextFrames = () => new Promise(resolve => setTimeout(resolve, 60));
const bars = Array.from({ length: 400 }, (_, i) => ({ time: 1_700_000_000 + i * 86400, open: 100, high: 104 + i % 7, low: 97 - i % 5, close: 101 + i % 3, volume: 10 }));

/** What each drawing of the candles found: the width of the canvas and where the newest bar goes. */
type Draw = { width: number; height: number; canvas: number; tail: number; spacing: number };

afterEach(() => { Reflect.deleteProperty(window, 'ResizeObserver'); document.body.replaceChildren(); });

async function setup(box = { left: 0, top: 0, width: 1000, height: 500 }) {
  // The browser calls it after the scripts of the frame and its layout, right before painting.
  let notify = () => {};
  Object.defineProperty(window, 'ResizeObserver', { configurable: true, value: class {
    constructor(callback: () => void) { notify = callback; }
    observe() {} disconnect() { notify = () => {}; }
  } });
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON() {} });
  document.body.append(el);
  const chart = createChart(el);
  const price = chart.addPane({ ratio: 4 }).addSeries('candlestick', {}, 0);
  chart.setTimes(bars.map(bar => bar.time));
  price.setData(bars);
  chart.resetView();
  await nextFrames();
  const draws: Draw[] = [];
  const engine = chart as unknown as { drawMain(strip: number | null): void };
  const native = engine.drawMain;
  engine.drawMain = function (strip) {
    draws.push({ width: chart.width, height: chart.height, canvas: el.querySelector<HTMLCanvasElement>('[data-layer=series]')!.width,
      tail: chart.plotLeft + chart.timeScale.indexToX(bars.length - 1), spacing: chart.timeScale.spacing });
    native.call(chart, strip);
  };
  return { el, chart, draws, resize(next: Partial<typeof box>) { Object.assign(box, next); notify(); } };
}
const layers = (chart: Chart) => [...chart.el.querySelectorAll<HTMLCanvasElement>('canvas')].map(layer => [layer.dataset.layer, layer.width, layer.height, layer.style.width, layer.style.height]);

describe('resizing the panel', () => {
  it('draws the new size before the browser paints it, and does not draw it again in the next frame', async () => {
    const { chart, draws, resize } = await setup();
    const { style, options } = toolDefaults('trendline');
    chart.drawings.load([{ id: 'line', type: 'trendline', style, options, text: '', locked: false, hidden: false,
      points: [{ time: bars[300].time, price: 100 }, { time: bars[390].time, price: 103 }] }]);
    await nextFrames();
    draws.length = 0;
    // Wider, narrower and back at once, taller, both: no step waits for the next one.
    for (const [width, height] of [[1053, 500], [1106, 500], [900, 500], [1106, 500], [1106, 640], [1106, 320], [700, 410]]) {
      resize({ width, height });
      assert.deepEqual(draws.map(draw => [draw.width, draw.height, draw.canvas]), [[width, height, width]], 'one drawing, at once');
      assert.deepEqual(layers(chart), ['background', 'series', 'crosshair', 'drawings'].map(name => [name, width, height, `${width}px`, `${height}px`]));
      draws.length = 0;
    }
    await nextFrames();
    assert.equal(draws.length, 0, 'nothing left for later');
    resize({});
    await nextFrames();
    assert.equal(draws.length, 0, 'the same size draws nothing');
    chart.destroy();
  });

  it('also takes a change that was waiting for its frame', async () => {
    const { chart, draws, resize } = await setup();
    chart.setSpacing(12);
    resize({ width: 1053 });
    await nextFrames();
    assert.deepEqual(draws.map(draw => [draw.width, draw.spacing]), [[1053, 12]]);
    chart.destroy();
    resize({ width: 800 });
    assert.equal(draws.length, 1, 'a chart taken off the page draws no more');
  });

  it('keeps the candles still when the panel is dragged by its left border, on any fraction of a pixel', async () => {
    const right = 1914, screen: number[] = [];
    const { chart, draws, resize } = await setup({ left: 486, top: 0, width: right - 486, height: 500 });
    for (let left = 486; left < 1000; left += 53.11) {
      resize({ left, width: right - left });
      const draw = draws.at(-1);
      if (!draw) continue;
      assert.equal(Math.round(left) + draw.width, right, 'the canvas reaches the right border exactly');
      screen.push(+(Math.round(left) + draw.tail).toFixed(6));
    }
    assert.ok(screen.length > 5);
    assert.equal(new Set(screen).size, 1, `the newest bar on the screen: ${[...new Set(screen)].join(' ')}`);
    chart.destroy();
  });

  it('asks where the view goes before drawing, so that the candles move once', async () => {
    const { chart, draws, resize } = await setup();
    // As ChartPanel keeps the extent of a saved view.
    chart.on('width', () => chart.showLatest(120, 6));
    for (const width of [1053, 1106, 847]) {
      draws.length = 0;
      resize({ width });
      await nextFrames();
      assert.equal(draws.length, 1, 'one drawing');
      assert.ok(Math.abs(draws[0].spacing - chart.plotWidth / 126) < 1e-9, 'already with the extent of the new width');
    }
    chart.destroy();
  });

  it('stops asking when the answer keeps changing the width', async () => {
    const { chart, draws, resize } = await setup();
    let asked = 0;
    const engine = chart as unknown as { neededAxisWidth(): number };
    engine.neededAxisWidth = () => 60 + asked % 2;
    chart.on('width', () => { asked++; });
    resize({ width: 1053 });
    assert.ok(asked <= 3, `${asked} times`);
    assert.equal(draws.length, 1);
    chart.destroy();
  });
});
