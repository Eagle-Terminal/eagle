import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createChart } from './engine/chart.ts';
import { anchorView, keepAnchor } from './chartView.ts';

// jsdom has no canvas: a 2D context that draws nothing lets the engine lay out and render frames.
const context = new Proxy({ canvas: document.createElement('canvas') } as Record<string | symbol, unknown>, {
  get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) :
    typeof key === 'string' && /^(create|get)/.test(key) ? () => ({ addColorStop() {} }) : () => {},
  set: (target, key, value) => { target[key] = value; return true; },
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => context;
const frames = () => new Promise(resolve => setTimeout(resolve, 60));

const HOUR = 3600;
const bar = (i: number) => ({ time: 1_700_000_000 + i * 8 * HOUR, open: 100 + i % 7, high: 104 + i % 7, low: 97 + i % 7, close: 101 + i % 7, volume: 10 });

describe('older candles arriving during a historical scroll', () => {
  it('keep the candles under the same pixels and the manual price scale', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const chart = createChart(el);
    chart.setSize(1000, 500);
    const pane = chart.addPane({ ratio: 4 });
    const price = pane.addSeries('candlestick', {}, 0);
    // What ChartPanel does with each arrival of the same series: anchor, new bars, the anchor kept.
    const show = (bars: ReturnType<typeof bar>[]) => {
      const anchor = chart.timeScale.count ? anchorView(chart) : null;
      chart.setTimes(bars.map(item => item.time));
      chart.setBarSource(index => bars[index] ?? null);
      price.setData(bars);
      if (anchor) keepAnchor(chart, anchor); else chart.resetView();
    };
    show(Array.from({ length: 300 }, (_, i) => bar(i + 400)));
    await frames();
    // The user scrolled back two screens and stretched the price scale by hand.
    chart.setViewport({ spacing: chart.timeScale.spacing, rightOffset: chart.timeScale.rightOffset - 180 });
    pane.scale.setAutoScale(false);
    pane.scale.stretch(1.4);
    pane.scale.pan(30);
    await frames();
    const x = (time: number) => chart.timeScale.indexToX(chart.indexAtTime(time));
    const seen = [bar(450).time, bar(520).time, bar(600).time];
    const before = { xs: seen.map(x), spacing: chart.timeScale.spacing, top: pane.scale.yToPrice(0), bottom: pane.scale.yToPrice(400) };

    show(Array.from({ length: 700 }, (_, i) => bar(i))); // The scroll block: 400 older candles to the left.
    await frames();
    assert.deepEqual(seen.map(x).map(value => +value.toFixed(6)), before.xs.map(value => +value.toFixed(6)), 'the same candles under the same pixels');
    assert.equal(chart.timeScale.spacing, before.spacing);
    assert.equal(pane.scale.autoScale, false, 'the price scale stays manual');
    assert.ok(Math.abs(pane.scale.yToPrice(0) - before.top) < 1e-9 && Math.abs(pane.scale.yToPrice(400) - before.bottom) < 1e-9, 'with the same prices');
    chart.destroy();
  });
});
