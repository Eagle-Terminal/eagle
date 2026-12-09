import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createChart } from './engine/chart.ts';
import { anchorView, keepAnchor, leaveFraming, placeFraming } from './chartView.ts';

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

describe('dragging the price axis while the first candles load', () => {
  const pointer = (el: HTMLElement, type: string, x: number, y: number) =>
    // jsdom has no PointerEvent: a mouse event with a pointer id carries every field the engine reads.
    el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }), { pointerId: 1 }));
  const setup = async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const chart = createChart(el);
    chart.setSize(1000, 500);
    const pane = chart.addPane({ ratio: 4 });
    const price = pane.addSeries('candlestick', {}, 0);
    await frames();
    // As ChartPanel places the first bars: the whole view reset, or only the time view under a saved price framing.
    const deliver = (bars: ReturnType<typeof bar>[], framed = false) => {
      chart.setTimes(bars.map(item => item.time));
      chart.setBarSource(index => bars[index] ?? null);
      price.setData(bars);
      if (framed) chart.resetTimeView(); else chart.resetView();
    };
    return { el, chart, pane, deliver, axisX: chart.plotLeft + chart.plotWidth + 10 };
  };
  const bars = Array.from({ length: 200 }, (_, i) => bar(i)); // Prices from 97 to 110.
  const middle = (pane: { scale: { yToPrice: (y: number) => number }; height: number }) => pane.scale.yToPrice(pane.height / 2);

  it('starts on the empty axis and, once the candles arrive, scales around them', async () => {
    const { el, chart, pane, deliver, axisX } = await setup();
    assert.equal(chart.region(axisX, 150).kind, 'priceAxis');
    pointer(el, 'pointerdown', axisX, 150);
    pointer(el, 'pointermove', axisX, 170); // Still no candles: the axis shows the empty chart's range.
    deliver(bars); // The first candles arrive during the gesture, before the next frame.
    pointer(el, 'pointermove', axisX, 175);
    await frames();
    pointer(el, 'pointermove', axisX, 190);
    pointer(el, 'pointerup', axisX, 190);
    await frames();
    const mid = middle(pane);
    assert.ok(mid > 95 && mid < 112, 'the scale is centred on the candles, not on the empty range (middle ' + mid.toFixed(2) + ')');
    assert.equal(pane.scale.autoScale, false, 'the part of the gesture after the candles still sets a manual scale');
    chart.destroy();
  });

  it('drags normally once the chart is drawn, and restores a saved manual scale before the first fit', async () => {
    const { el, chart, pane, deliver, axisX } = await setup();
    deliver(bars);
    await frames();
    const before = [pane.scale.yToPrice(0), pane.scale.yToPrice(pane.height)];
    pointer(el, 'pointerdown', axisX, 150);
    pointer(el, 'pointermove', axisX, 200);
    pointer(el, 'pointerup', axisX, 200);
    await frames();
    assert.equal(pane.scale.autoScale, false);
    assert.notDeepEqual([pane.scale.yToPrice(0), pane.scale.yToPrice(pane.height)], before, 'the drag changed the range');
    const view = pane.scale.manualView(97, 110)!;
    chart.destroy();

    const other = await setup();
    other.pane.scale.restoreManualView(view, 97, 110); // A saved framing, placed before any fit.
    other.deliver(bars, true);
    await frames();
    assert.equal(other.pane.scale.autoScale, false);
    assert.ok(Math.abs(other.pane.scale.yToPrice(0) - pane.scale.yToPrice(0)) < 1e-9, 'the saved range is kept');
    other.chart.destroy();
  });

  it('carries a manual scale through an unavailable series to a valid one, as ChartPanel does', async () => {
    const { el, chart, pane, deliver, axisX } = await setup();
    deliver(bars);
    await frames();
    pointer(el, 'pointerdown', axisX, 150);
    pointer(el, 'pointermove', axisX, 200);
    pointer(el, 'pointerup', axisX, 200);
    await frames();
    const carried = leaveFraming(pane.scale, { low: 97, high: 110, base: 101 })!;
    deliver([], true); // A symbol with no history: no bars, so no numbers on the axis.
    await frames();
    const empty = [pane.scale.yToPrice(0), pane.scale.yToPrice(pane.height)];
    pointer(el, 'pointerdown', axisX, 150);
    pointer(el, 'pointermove', axisX, 230);
    pointer(el, 'pointerup', axisX, 230);
    assert.deepEqual([pane.scale.yToPrice(0), pane.scale.yToPrice(pane.height)], empty, 'a drag on the empty axis records nothing');
    const valid = bars.map(item => ({ ...item, open: item.open * 5, high: item.high * 5, low: item.low * 5, close: item.close * 5 }));
    deliver(valid, true);
    placeFraming(pane.scale, carried, { low: 485, high: 550, base: 505 });
    await frames();
    const mid = middle(pane);
    assert.equal(pane.scale.autoScale, false, 'the manual scale is still on');
    assert.ok(mid > 470 && mid < 560, 'its framing is placed on the new prices (middle ' + mid.toFixed(2) + ')');
    const placed = pane.scale.manualView(485, 550)!;
    assert.ok(Math.abs(placed.top - carried.top) < 1e-9 && Math.abs(placed.bottom - carried.bottom) < 1e-9, 'with the same relative framing');
    chart.destroy();
  });
});
