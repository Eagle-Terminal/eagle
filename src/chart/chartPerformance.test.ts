import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rsNewHighs } from './calc/rs.ts';
import { futureTime, tickWeight } from './engine/core/timeTicks.ts';
import { createChart } from './engine/chart.ts';
import { toolDefaults } from './engine/index.ts';

const DAY = 86400;

// --- The previous implementations, kept here as the reference of the faster ones. ---

function weightByDates(prev: number, t: number) {
  const a = new Date(prev * 1000), b = new Date(t * 1000);
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return 70;
  if (a.getUTCMonth() !== b.getUTCMonth()) return 60;
  if (a.getUTCDate() !== b.getUTCDate()) return 50;
  const ma = a.getUTCHours() * 60 + a.getUTCMinutes(), mb = b.getUTCHours() * 60 + b.getUTCMinutes();
  const crosses = (n: number) => Math.floor(ma / n) !== Math.floor(mb / n);
  return crosses(120) ? 45 : crosses(60) ? 40 : 10;
}
function futureByDays(last: number, k: number) {
  let t = last;
  for (let left = k; left > 0;) {
    t += DAY;
    const weekday = new Date(t * 1000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return t;
}
function highsByScan(closes: number[], rs: number[], window: number, minBars: number) {
  return closes.map((close, i) => {
    if (i < minBars || !Number.isFinite(rs[i])) return [false, false];
    let maxRs = -Infinity, maxClose = -Infinity;
    for (let k = Math.max(0, i - window + 1); k < i; k++) {
      if (Number.isFinite(rs[k])) maxRs = Math.max(maxRs, rs[k]);
      maxClose = Math.max(maxClose, closes[k]);
    }
    return [rs[i] > maxRs, rs[i] > maxRs && !(close > maxClose)];
  });
}

describe('faster calculations give the results of the previous ones', () => {
  it('weighs every pair of neighbouring days from 1900 to 2100, and the clock inside a day', () => {
    for (let day = Date.UTC(1900, 0, 2) / 1000; day < Date.UTC(2101, 0, 1) / 1000; day += DAY) {
      assert.equal(tickWeight(day - DAY, day), weightByDates(day - DAY, day), new Date(day * 1000).toISOString());
    }
    const start = Date.UTC(2026, 11, 31) / 1000;
    for (let t = start; t < start + 2 * DAY; t += 300) for (const step of [60, 300, 3600, 14_400, 3 * DAY, 40 * DAY, 400 * DAY]) {
      assert.equal(tickWeight(t - step, t), weightByDates(t - step, t));
    }
  });

  it('places the daily bars to come on the same business days, from any weekday', () => {
    for (let weekday = 0; weekday < 7; weekday++) {
      const last = Date.UTC(2026, 11, 6 + weekday) / 1000 + (weekday % 2 ? 9.5 * 3600 : 0);
      for (let k = 0; k <= 400; k++) assert.equal(futureTime([last - DAY, last], k), futureByDays(last, k), `${weekday} + ${k}`);
    }
  });

  it('marks the same new highs of the relative strength line, with gaps and ties', () => {
    let seed = 7;
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
    for (const [count, window, minBars] of [[400, 252, 20], [400, 5000, 20], [60, 1, 1], [60, 3, 1], [5, 252, 20]]) {
      const closes = Array.from({ length: count }, () => 90 + Math.floor(random() * 30));
      const rs = closes.map(() => random() < 0.05 ? NaN : 90 + Math.floor(random() * 30));
      const bars = closes.map((close, i) => ({ time: i, open: close, high: close, low: close, close, volume: 1 }));
      const { rsnh, rsnhbp } = rsNewHighs(bars, rs, window, { minBars });
      assert.deepEqual(rsnh.map((hit, i) => [hit, rsnhbp[i]]), highsByScan(closes, rs, window, minBars), `${count} bars, window ${window}`);
    }
  });
});

describe('each change redraws only its own layer', () => {
  // jsdom has no canvas: a context that only records which layers start over.
  const cleared: string[] = [];
  const labels: string[] = [];
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  function record(this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (!context) contexts.set(this, context = new Proxy({ canvas: this } as Record<string | symbol, unknown>, {
      get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) :
        key === 'fillRect' && this.dataset.layer === 'background' ? (_x: number, _y: number, width: number) => { if (width === 1000) cleared.push('background'); } :
        key === 'fillText' && this.dataset.layer === 'series' ? (text: string) => labels.push(text) :
        key === 'clearRect' ? (x: number) => { if (this.dataset.layer) cleared.push(this.dataset.layer + (x > 0 ? ' strip' : '')); } :
          typeof key === 'string' && /^(create|get)/.test(key) ? () => ({ addColorStop() {} }) : () => {},
      set: (target, key, value) => { target[key] = value; return true; },
    }));
    return context;
  }
  const frame = async () => { cleared.length = 0; await new Promise(resolve => setTimeout(resolve, 60)); return [...cleared]; };
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) / 1000 + i * DAY, open: 100, high: 104 + i % 7, low: 97 - i % 5, close: 101 + i % 3, volume: 10 }));
  async function setup() {
    (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = record;
    const el = document.createElement('div');
    document.body.append(el);
    const chart = createChart(el);
    chart.setSize(1000, 500);
    const pane = chart.addPane({ ratio: 4 });
    const price = pane.addSeries('candlestick', {}, 0), average = pane.addSeries('line', {});
    chart.setTimes(bars.map(bar => bar.time));
    price.setData(bars);
    average.setData(bars.map(bar => ({ value: bar.close })));
    chart.resetView();
    await frame();
    return { chart, pane, price, average };
  }

  it('shows only the hovered average badge and leaves permanent badges visible', async () => {
    const { chart, pane, average } = await setup();
    const second = pane.addSeries('line', { lastValueBadge: 'hover', badgeText: () => 'Second' });
    const permanent = pane.addSeries('line', { lastValueBadge: true, badgeText: () => 'Permanent' });
    average.applyOptions({ lastValueBadge: 'hover', hoverHighlight: true, badgeText: () => 'First' });
    average.setData(bars.map(() => ({ value: 100 })));
    second.setData(bars.map(() => ({ value: 105 })));
    permanent.setData(bars.map(() => ({ value: 110 })));
    const badges = async () => {
      labels.length = 0;
      await frame();
      return labels.filter(label => ['First', 'Second', 'Permanent'].includes(label)).sort();
    };
    try {
      assert.deepEqual(await badges(), ['Permanent']);
      const x = chart.timeScale.indexToX(290);
      chart.setCrosshair({ x, y: pane.priceToY(100) });
      assert.deepEqual(await badges(), ['First', 'Permanent']);
      chart.setCrosshair({ x, y: pane.priceToY(105) });
      assert.deepEqual(await badges(), ['Permanent', 'Second']);
      chart.setCrosshair(null);
      assert.deepEqual(await badges(), ['Permanent']);
      average.applyOptions({ lastValueBadge: false });
      chart.setCrosshair({ x, y: pane.priceToY(100) });
      assert.deepEqual(await badges(), ['Permanent']);
    } finally { chart.destroy(); }
  });

  it('the crosshair and the drawings leave the candles, the background and each other alone', async () => {
    const { chart } = await setup();
    const layer = chart.el.querySelector<HTMLCanvasElement>('[data-layer="drawings"]')!;
    assert.equal(layer.width, 0, 'without drawings their layer holds no memory');
    let crosshair: number | null = null;
    chart.on('crosshair', event => { crosshair = event.price; });
    chart.setCrosshair({ x: 300, y: 200 });
    assert.deepEqual(await frame(), ['crosshair']);
    assert.equal(typeof crosshair, 'number');

    const { style, options } = toolDefaults('trendline');
    chart.drawings.load([{ id: 'line', type: 'trendline', style, options, text: '', locked: false, hidden: false,
      points: [{ time: bars[200].time, price: 100 }, { time: bars[290].time, price: 103 }] }]);
    assert.deepEqual(await frame(), [], 'the first drawing opens its layer, already empty');
    assert.equal(layer.width, 1000);
    chart.drawings.selectIds(['line']);
    assert.deepEqual(await frame(), ['drawings'], 'selecting a drawing');
    chart.setCrosshair({ x: 310, y: 210 });
    assert.deepEqual(await frame(), ['crosshair'], 'the crosshair over a chart with drawings');
    chart.destroy();
  });

  it('a scale or a view changed without a redraw request is still noticed by the next crosshair move', async () => {
    const { chart, pane } = await setup();
    pane.scale.setAutoScale(false);
    pane.scale.stretch(1.5);
    chart.setCrosshair({ x: 300, y: 200 });
    assert.ok((await frame()).includes('series'));
    chart.timeScale.pan(50);
    chart.setCrosshair({ x: 301, y: 200 });
    assert.ok((await frame()).includes('background'));
    chart.destroy();
  });

  it('the bar in progress redraws the end of the series; equal data, nothing; a correction, from the corrected bar', async () => {
    const { chart, price, average } = await setup();
    price.setData(bars.map(bar => ({ ...bar })));
    average.applyOptions({ color: average.options.color });
    assert.deepEqual(await frame(), []);

    price.setData([...bars.slice(0, -1), { ...bars[299], close: 102.5 }]);
    assert.deepEqual(await frame(), ['series strip', 'crosshair']);
    assert.equal(price.valueAt(299), 102.5);

    price.setData([...bars.slice(0, 280), { ...bars[280], close: 99.5 }, ...bars.slice(281)]);
    assert.deepEqual(await frame(), ['series strip', 'crosshair']);
    assert.equal(price.valueAt(280), 99.5);

    price.setData(bars.map(bar => ({ ...bar, open: bar.open / 2, high: bar.high / 2, low: bar.low / 2, close: bar.close / 2 })));
    assert.ok((await frame()).includes('background'), 'a split changes every bar and the scale');
    price.setData(bars.slice(0, 200));
    assert.ok((await frame()).includes('series'), 'fewer bars');
    chart.destroy();
  });

  it('a dashed line is redrawn whole, so its dashes do not shift', async () => {
    const { chart, average } = await setup();
    average.applyOptions({ lineStyle: 'dashed' });
    await frame();
    average.setData(bars.map((bar, i) => ({ value: i === 299 ? 101.7 : bar.close })));
    assert.deepEqual(await frame(), ['series', 'crosshair']);
    chart.destroy();
  });
});
