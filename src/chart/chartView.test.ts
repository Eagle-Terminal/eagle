import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TimeScale } from './engine/core/timeScale.ts';
import { PriceScale } from './engine/core/priceScale.ts';
import type { Chart } from './engine/index.ts';
import { anchorView, captureView, indicatorWarmup, keepAnchor, restoreView, validChartView, validChartViews, viewNeed } from './chartView.ts';
import { defaultKma, defaultRs } from './studySettings.ts';
import type { Indicator } from './chartSettings.ts';

const DAY = 86_400;
const start = Date.UTC(2020, 0, 1) / 1000;

/** The parts of the chart the view code uses, on the real time scale, with one bar a day. */
function chartWith(count: number, first = 0, width = 1000) {
  const ts = new TimeScale();
  let times: number[] = [];
  const chart = {
    timeScale: ts,
    setTimes(next: number[]) { times = next; ts.setCount(next.length); },
    timeAt: (i: number) => i < times.length ? times[i] : times.at(-1)! + (i - times.length + 1) * DAY,
    indexAtTime(t: number) { let found = -1; times.forEach((time, i) => { if (time <= t) found = i; }); return found; },
    showLatest: (bars: number, offset: number) => ts.showLatest(bars, offset),
    showRange: (from: number, to: number) => ts.setRange(from, to),
    setViewport(v: { spacing: number; rightOffset: number }) { ts.setSpacing(v.spacing); ts.scrollBars(v.rightOffset - ts.rightOffset); },
  };
  ts.setWidth(width);
  chart.setTimes(Array.from({ length: count }, (_, i) => start + (first + i) * DAY));
  return chart as typeof chart & Chart;
}
const day = (i: number) => start + i * DAY;
const indicator = (kind: Indicator['kind'], period = 20, extra: Partial<Indicator> = {}) =>
  ({ id: kind + period, kind, period, color: '#fff', width: 1, behindPrice: false, colorByBar: false, ...extra }) as Indicator;

describe('chart view', () => {
  it('moves a manual price range between symbols using the same relative zoom and vertical position', () => {
    for (const mode of ['linear', 'log', 'percent'] as const) {
      const scale = new PriceScale();
      scale.setMode(mode);
      scale.setHeight(500);
      scale.setBase(100);
      scale.fit(95, 110);
      assert.equal(scale.manualView(95, 110), undefined);
      scale.stretch(1.7);
      scale.pan(80);
      const view = scale.manualView(95, 110)!;
      const oldTop = scale.priceToY(110) / 500;
      const oldBottom = scale.priceToY(95) / 500;

      const other = new PriceScale();
      other.setMode(mode);
      other.setHeight(350);
      other.setBase(600);
      other.restoreManualView(view, 590, 680);
      other.fit(590, 680);
      assert.equal(other.autoScale, false);
      assert.ok(Math.abs(other.priceToY(680) / 350 - oldTop) < 1e-10);
      assert.ok(Math.abs(other.priceToY(590) / 350 - oldBottom) < 1e-10);

      other.setAutoScale(true);
      other.fit(590, 680);
      assert.equal(other.manualView(590, 680), undefined);
    }
  });

  it('saves a view that follows the newest bar as its extent and reopens it on a newer session', () => {
    const chart = chartWith(800);
    chart.showLatest(500, 3);
    const view = captureView(chart, 'SPY', '1D', true)!;
    assert.deepEqual([view.follow, view.bars, view.offset], [true, 500, 3]);
    assert.equal(view.to, day(799));

    const later = chartWith(801, 0, 1400);
    assert.ok(restoreView(later, view));
    const reopened = captureView(later, 'SPY', '1D', true)!;
    assert.deepEqual([reopened.follow, reopened.bars, reopened.offset, reopened.to], [true, 500, 3, day(800)],
      'the same extent at any width, ending on the new bar');
  });

  it('saves an older stretch by its dates and reopens the same dates when newer bars exist', () => {
    const chart = chartWith(800);
    chart.showRange(100, 299);
    const view = captureView(chart, 'SPY', '1D', true)!;
    assert.deepEqual([view.follow, view.from, view.to, view.bars], [false, day(100), day(299), 200]);
    const later = chartWith(900, 0, 600);
    restoreView(later, view);
    assert.deepEqual([captureView(later, 'SPY', '1D', true)!.from, captureView(later, 'SPY', '1D', true)!.to], [day(100), day(299)]);
  });

  it('keeps a visible last candle detached at the same horizontal position after a ticker switch or a new session', () => {
    const chart = chartWith(800);
    chart.setViewport({ spacing: 10, rightOffset: 49.5 });
    const view = captureView(chart, 'SPY', '1D', true)!;
    assert.ok(chart.timeScale.lastBarVisible());
    assert.equal(view.follow, false);
    assert.equal(view.to, day(799));
    assert.equal(chart.timeScale.indexToX(799), 500);

    const later = chartWith(801, 0, 1400);
    restoreView(later, { ...view, symbol: 'QQQ' });
    assert.equal(later.timeScale.indexToX(799), 700);
    assert.equal(later.timeScale.spacing, 14);
    assert.equal(captureView(later, 'QQQ', '1D', true)?.follow, false);
  });

  it('keeps the fixed candle position when an already visible newest candle gets a successor', () => {
    const chart = chartWith(800);
    chart.setViewport({ spacing: 10, rightOffset: 49.5 });
    const anchor = anchorView(chart)!;
    assert.equal(anchor.follow, false);
    chart.setTimes(Array.from({ length: 801 }, (_, i) => day(i)));
    keepAnchor(chart, anchor);
    assert.equal(chart.timeScale.indexToX(799), 500);
  });

  it('keeps the saved scale while the first visible date is still loading', () => {
    const view = { symbol: 'SPY', interval: '1D' as const, follow: false, bars: 500, offset: 0, from: day(300), to: day(799) };
    const partial = chartWith(300, 500); // days 500..799: the first 200 visible days are missing
    restoreView(partial, view);
    assert.equal(partial.timeScale.spacing, 2, '1000 px for 500 bars');
    assert.equal(partial.timeAt(Math.floor(partial.timeScale.xToIndex(1000))), day(799));
    const full = chartWith(500, 300);
    restoreView(full, view);
    assert.equal(full.timeScale.spacing, 2);
    assert.deepEqual([captureView(full, 'SPY', '1D', false)!.from, captureView(full, 'SPY', '1D', false)!.to], [day(300), day(799)]);
  });

  it('does not count an older stretch loaded alone as following the newest bar', () => {
    const chart = chartWith(200);
    chart.showLatest(100, 3);
    const view = captureView(chart, 'SPY', '1D', false)!;
    assert.equal(view.follow, false);
    assert.ok(view.to > day(199), 'the empty space after it asks for the bars that follow');
  });

  it('stays on the same bars when older bars are added before them', () => {
    const chart = chartWith(300, 500);
    chart.showRange(100, 200); // days 600..700
    const anchor = anchorView(chart)!;
    const spacing = chart.timeScale.spacing;
    chart.setTimes(Array.from({ length: 800 }, (_, i) => day(i)));
    keepAnchor(chart, anchor);
    assert.equal(chart.timeScale.spacing, spacing);
    const view = captureView(chart, 'SPY', '1D', true)!;
    assert.deepEqual([view.from, view.to], [day(600), day(700)]);
  });

  it('asks for the visible bars plus the warm-up of the indicators', () => {
    const follow = { follow: true, bars: 504, to: day(10) };
    assert.deepEqual(viewNeed(follow, indicatorWarmup([indicator('sma', 200)], '1D')), { end: null, bars: 703 });
    assert.deepEqual(viewNeed({ ...follow, follow: false }, 0), { end: day(10), bars: 504 });
    assert.deepEqual(viewNeed(null, 49), { end: null, bars: 50 });
    assert.equal(indicatorWarmup([indicator('ema', 21), indicator('sma', 50)], '1h'), 49);
    assert.equal(indicatorWarmup([indicator('kma', 0, { kma: defaultKma() })], '1D'), 199, 'the 200-day line');
    assert.equal(indicatorWarmup([indicator('rsline', 0, { rs: defaultRs() })], '1D'), 20 + 12 * 21);
    assert.equal(indicatorWarmup([indicator('macd' as Indicator['kind'])], '1D'), 25 + 8, 'the slow average and its signal');
    assert.equal(indicatorWarmup([], '1D'), 0);
  });

  it('validates saved views', () => {
    const view = { symbol: 'SPY', interval: '1D' as const, follow: true, bars: 500, offset: 3, from: day(0), to: day(10) };
    assert.ok(validChartView(view) && validChartViews({ '1D': view }) && validChartViews(undefined));
    assert.equal(validChartViews({ '1h': view }), false, 'stored under its own interval');
    assert.equal(validChartView({ ...view, bars: 0 }), false);
    assert.equal(validChartView({ ...view, to: day(-1) }), false);
    assert.equal(validChartView({ ...view, interval: '7x' as '1D' }), false);
  });
});
