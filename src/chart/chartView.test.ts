import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TimeScale } from './engine/core/timeScale.ts';
import { PriceScale } from './engine/core/priceScale.ts';
import type { Chart } from './engine/index.ts';
import { anchorView, barEnd, barsAfter, captureView, carryView, indicatorWarmup, keepAnchor, leaveFraming, openingView, placeFraming, placeView, restoreView,
  switchPlacement, switchRequest, untouchedFraming, validChartView, validChartViews, viewNeed } from './chartView.ts';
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

  it('saves a visible newest candle with any space after it as following, and keeps zoom and space on another ticker', () => {
    const chart = chartWith(800);
    chart.setViewport({ spacing: 10, rightOffset: 49.5 });
    const view = captureView(chart, 'SPY', '1D', true)!;
    assert.ok(chart.timeScale.lastCenterVisible());
    assert.deepEqual([view.follow, view.bars, view.offset, view.to], [true, 50.5, 49.5, day(799)]);

    const other = chartWith(640, 0, 1000);
    restoreView(other, { ...view, symbol: 'QQQ' });
    assert.equal(other.timeScale.spacing, 10, 'the same zoom');
    assert.equal(other.timeScale.rightOffset, 49.5, 'the same space after the newest bar');
  });

  it('counts the newest candle as visible while its centre is inside the plot', () => {
    const chart = chartWith(800);
    chart.setViewport({ spacing: 10, rightOffset: -0.5 });
    assert.equal(chart.timeScale.indexToX(799), 1000);
    assert.ok(chart.timeScale.lastCenterVisible(), 'centre on the right edge');
    chart.setViewport({ spacing: 10, rightOffset: -0.6 });
    assert.equal(chart.timeScale.lastCenterVisible(), false, 'centre past the right edge');
    assert.equal(captureView(chart, 'SPY', '1D', true)!.follow, false);
  });

  it('new bars at the right take up the space beyond the margin, then move the chart; a smaller space stays', () => {
    const arrive = (space: number, added: number, margin = 10) => {
      const chart = chartWith(800);
      chart.timeScale.setRightMargin(margin);
      chart.setViewport({ spacing: 10, rightOffset: space });
      const anchor = anchorView(chart)!;
      const x = chart.timeScale.indexToX(799);
      chart.setTimes(Array.from({ length: 800 + added }, (_, i) => day(i)));
      assert.equal(barsAfter(chart, anchor), added);
      keepAnchor(chart, anchor);
      return { space: chart.timeScale.rightOffset, moved: chart.timeScale.indexToX(799) - x };
    };
    assert.deepEqual(arrive(20, 1), { space: 19, moved: 0 }, '20 → 19: the bars stay');
    assert.deepEqual(arrive(11, 1), { space: 10, moved: 0 });
    assert.deepEqual(arrive(10, 1), { space: 10, moved: -10 }, 'at the margin the chart moves one bar');
    assert.deepEqual(arrive(12, 3), { space: 10, moved: -10 }, '12 with 3 new bars: two take up the space, one moves the chart');
    assert.deepEqual(arrive(7, 1), { space: 7, moved: -10 }, 'a smaller space stays');
    assert.deepEqual(arrive(1, 2), { space: 1, moved: -20 });
  });

  it('new bars at the right with the newest candle off screen move nothing, nor do a bar in progress or older bars', () => {
    const chart = chartWith(800);
    chart.setViewport({ spacing: 10, rightOffset: -30 });
    assert.equal(chart.timeScale.lastCenterVisible(), false);
    const anchor = anchorView(chart)!;
    const x = chart.timeScale.indexToX(700);
    chart.setTimes(Array.from({ length: 803 }, (_, i) => day(i)));
    keepAnchor(chart, anchor);
    assert.equal(chart.timeScale.indexToX(700), x);

    const live = chartWith(800);
    live.setViewport({ spacing: 10, rightOffset: 20 });
    const same = anchorView(live)!;
    live.setTimes(Array.from({ length: 900 }, (_, i) => day(i - 100))); // older bars before, the same newest one
    assert.equal(barsAfter(live, same), 0);
    keepAnchor(live, same);
    assert.deepEqual([live.timeScale.rightOffset, live.timeScale.spacing], [20, 10]);
  });

  it('sets the space to the new margin when the newest candle is on screen, and moves nothing when it is not', () => {
    const chart = chartWith(800);
    chart.timeScale.setRightMargin(3);
    for (const space of [3, 20, 7, 0]) {
      chart.timeScale.setRightMargin(3);
      chart.setViewport({ spacing: 10, rightOffset: space });
      chart.timeScale.setRightMargin(10);
      assert.equal(chart.timeScale.rightOffset, 10, `from ${space}`);
      assert.equal(chart.timeScale.spacing, 10, 'the zoom stays');
    }
    chart.setViewport({ spacing: 10, rightOffset: -50 });
    chart.timeScale.setRightMargin(3);
    assert.equal(chart.timeScale.rightOffset, -50);
    assert.equal(chart.timeScale.options.rightOffset, 3);
  });

  it('opens a saved view at the present with the configured margin and the saved zoom', () => {
    const chart = chartWith(800);
    chart.showRange(100, 299); // an older stretch, 200 bars across the plot
    const older = captureView(chart, 'SPY', '1D', true)!;
    assert.equal(older.follow, false);
    const opened = openingView(older, 10);
    assert.deepEqual([opened.follow, opened.bars, opened.offset, opened.anchorTime], [true, 190, 10, undefined]);
    const later = chartWith(801, 0, 600);
    restoreView(later, opened);
    assert.equal(later.timeScale.spacing, 3, 'the same 200 bar slots across the plot');
    assert.equal(later.timeScale.rightOffset, 10);
    chart.showLatest(80, 20);
    const wide = openingView(captureView(chart, 'SPY', '1D', true)!, 10);
    assert.deepEqual([wide.bars, wide.offset], [90, 10], 'a space of 20 comes back as the margin, with the same zoom');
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
    assert.ok(validChartView({ ...view, scale: 'auto' }) && validChartView({ ...view, scale: 'manual', priceLow: 90, priceHigh: 120 }));
    assert.equal(validChartView({ ...view, scale: 'manual' }), false, 'a manual scale has its prices');
    assert.equal(validChartView({ ...view, scale: 'manual', priceLow: 120, priceHigh: 90 }), false);
    assert.equal(validChartView({ ...view, scale: 'auto', priceLow: 90, priceHigh: 120 }), false);
    assert.ok(validChartView({ ...view, offset: 400 }), 'a wide space after the newest bar');
  });

  it('brings a saved manual price range back, moved or widened as little as needed for the newest bar to fit', () => {
    const placed = (mode: 'linear' | 'log', low: number, high: number) => {
      const scale = new PriceScale();
      scale.setMode(mode);
      scale.setHeight(400);
      scale.restorePriceRange(100, 120, { low, high });
      return [scale.autoScale, ...Object.values(scale.priceRange()).map(value => +value.toFixed(6))];
    };
    assert.deepEqual(placed('linear', 105, 110), [false, 100, 120], 'it fits: the saved range');
    assert.deepEqual(placed('linear', 118, 126), [false, 106, 126], 'above: moved up with the same 20');
    assert.deepEqual(placed('linear', 92, 99), [false, 92, 112], 'below: moved down');
    assert.deepEqual(placed('linear', 95, 130), [false, 95, 130], 'larger than 20: widened to the bar');
    // Log: the same top/bottom ratio (1.2).
    assert.deepEqual(placed('log', 110, 132), [false, 110, 132]);
    assert.deepEqual(placed('log', 90, 99), [false, 90, 108]);
    assert.deepEqual(placed('log', 80, 120), [false, 80, 120], 'a ratio of 1.5 widens it');
  });
});

describe('chart view across timeframes', () => {
  const gapOf = (chart: ReturnType<typeof chartWith>) => chart.timeScale.rightOffset * chart.timeScale.spacing / chart.timeScale.width;
  const visibleBars = (chart: ReturnType<typeof chartWith>) => chart.timeScale.width / chart.timeScale.spacing - chart.timeScale.rightOffset;

  it('keeps the visible bars and the space after the last one on another timeframe without a saved view', () => {
    const daily = chartWith(800);
    daily.showLatest(120, 80); // The newest bar moved away from the price axis: 40% of the width is empty.
    assert.equal(captureView(daily, 'ZTS', '1D', true)!.follow, true, 'the newest bar on screen: following, with its space');
    const carried = carryView(daily, 'ZTS', '1W', true)!;
    assert.deepEqual([carried.follow, carried.interval, Math.round(carried.bars), Math.round(carried.offset)], [true, '1W', 120, 80]);

    const weekly = chartWith(560);
    assert.ok(placeView(weekly, carried, 560));
    assert.ok(Math.abs(gapOf(weekly) - 0.4) < 1e-9);
    assert.ok(Math.abs(visibleBars(weekly) - 120) < 1e-9);
    assert.equal(weekly.timeScale.visibleDataRange().to, 559, 'the newest bar is on screen');

    // 12M has 11 bars: all of them, with the same share of the width after the last one.
    const yearly = chartWith(11);
    const again = carryView(weekly, 'ZTS', '12M', true, carried)!;
    assert.ok(placeView(yearly, again, 11));
    assert.ok(Math.abs(gapOf(yearly) - 0.4) < 1e-9);
    assert.ok(Math.abs(visibleBars(yearly) - 11) < 1e-9);

    // Back on a long series without a gesture, the carried view has not shrunk.
    const back = carryView(yearly, 'ZTS', '1W', true, again)!;
    assert.ok(placeView(weekly, back, 560));
    assert.ok(Math.abs(visibleBars(weekly) - 120) < 1e-9);
    assert.ok(Math.abs(gapOf(weekly) - 0.4) < 1e-9);
  });

  it('does not carry a view whose newest bar is off screen, nor a series being left that has no bars', () => {
    const scrolled = chartWith(800);
    scrolled.showRange(300, 420);
    assert.equal(carryView(scrolled, 'ZTS', '1W', true), null);
    assert.equal(carryView(chartWith(800), 'ZTS', '1W', false), null, 'an older stretch loaded on its own');
    assert.equal(carryView(chartWith(0), 'ZTS', '1W', true), null);
  });

  it('keeps a manual price scale manual on another timeframe and frames it again while the first bars arrive', () => {
    const weekly = new PriceScale();
    weekly.setHeight(500);
    weekly.fit(70, 210);
    weekly.stretch(1.6); // The user compresses the axis: margins above and below.
    const view = leaveFraming(weekly, { low: 70, high: 210, base: 80 })!;
    assert.ok(view.bottom < 0 && view.top > 1);

    const monthly = new PriceScale();
    monthly.setHeight(500);
    monthly.setAutoScale(false); // The scale the chart keeps: still manual after the switch.
    // First answer: the newest months only.
    let framed = placeFraming(monthly, view, { low: 70, high: 130, base: 80 })!;
    assert.equal(monthly.autoScale, false);
    assert.ok(monthly.priceToY(130) > 0 && monthly.priceToY(70) < 500);
    // The older months arrive with higher prices: the same framing is placed on the wider window.
    const again = untouchedFraming(monthly, framed)!;
    assert.deepEqual(again, view);
    framed = placeFraming(monthly, again, { low: 70, high: 250, base: 80 })!;
    assert.ok(monthly.priceToY(250) > 0 && monthly.priceToY(70) < 500, 'every visible bar is inside the axis');
    assert.ok(Math.abs(monthly.priceToY(250) / 500 - weekly.priceToY(210) / 500) < 1e-9, 'the same relative framing');

    // Once the user changes the scale, later arrivals leave it alone.
    monthly.stretch(0.7);
    assert.equal(untouchedFraming(monthly, framed), undefined);
  });

  it('leaves an automatic scale automatic on another timeframe', () => {
    const scale = new PriceScale();
    scale.setHeight(500);
    scale.fit(70, 210);
    assert.equal(leaveFraming(scale, { low: 70, high: 210, base: 80 }), undefined);
    const other = new PriceScale();
    other.setHeight(500);
    assert.equal(placeFraming(other, { mode: 'linear', bottom: -0.5, top: 1.5 }, { low: 1, high: 2, base: 1 }), undefined);
    assert.equal(other.autoScale, true);
  });
});

describe('switching out of an older stretch (the 300-bar rule)', () => {
  const times = Array.from({ length: 420 }, (_, i) => day(i));
  const request = (index: number, slots = 80) => ({ end: barEnd(times[index], '1D'), slots });

  it('keeps the date on the 299th and 300th bars counted from the newest, and takes the 300th for an older one', () => {
    for (const [nth, expected] of [[299, 299], [300, 300], [301, 300], [400, 300]]) {
      const placed = switchPlacement(times, request(420 - nth), false, 10, 'AAPL', '1D')!;
      assert.equal(placed.to, times[420 - expected], `${nth}th`);
      assert.deepEqual([placed.follow, placed.rightAligned, placed.bars], [false, true, 80]);
      const chart = chartWith(420);
      assert.ok(restoreView(chart, placed));
      const right = 420 - expected;
      assert.equal(chart.timeScale.indexToX(right) + chart.timeScale.spacing / 2, 1000, 'its right edge on the price axis');
      assert.equal(chart.timeScale.spacing, 12.5, 'the zoom of 80 bars');
    }
  });

  it('takes the bar of the destination that holds the date: the week of a day, the last hour of a day', () => {
    const weeks = [day(0), day(7), day(14)];
    assert.equal(switchPlacement(weeks, { end: barEnd(day(10), '1D'), slots: 2 }, true, 0, 'ZTS', '1W')!.to, day(7));
    const hours = [day(3) + 9.5 * 3600, day(3) + 10.5 * 3600, day(3) + 15.5 * 3600, day(4) + 9.5 * 3600, day(4) + 10.5 * 3600];
    assert.equal(switchPlacement(hours, { end: barEnd(day(3), '1D'), slots: 2 }, true, 0, 'ZTS', '1h')!.to, day(3) + 15.5 * 3600);
    assert.equal(barEnd(day(3) + 9.5 * 3600, '1h'), day(3) + 10.5 * 3600);
  });

  it('a date before a history of fewer than 300 bars: every bar with the margin when they fit, the first at the left edge otherwise', () => {
    // 26 weekly bars in a zoom of 60 with a margin of 10: all of them, ending at the newest with the margin.
    const weeks = times.slice(-26);
    const fits = switchPlacement(weeks, request(10, 60), true, 10, 'ZYME', '1W')!;
    assert.deepEqual([fits.follow, fits.bars, fits.offset], [true, 50, 10]);
    // 126 daily bars in a window of 80: the first one at the left edge, the 80 first on screen, at the same zoom.
    const daily = times.slice(-126);
    const placed = switchPlacement(daily, request(10, 80), true, 10, 'ZYME', '1D')!;
    assert.deepEqual([placed.follow, placed.leftAligned, placed.bars, placed.to], [false, true, 80, daily[79]]);
    const chart = chartWith(126);
    assert.ok(restoreView(chart, placed));
    assert.equal(chart.timeScale.spacing, 12.5, 'the zoom of 80 bars');
    assert.equal(chart.timeScale.indexToX(0) - chart.timeScale.spacing / 2, 0, 'the first bar at the left edge');
    assert.equal(Math.floor(chart.timeScale.xToIndex(1000) + 1e-9), 79, 'the 80th bar the last one on screen');
    // 300 bars or more, or a history that may go on: the 300th, or the oldest held, against the axis.
    const full = switchPlacement(times.slice(-300), request(10, 80), true, 10, 'ZYME', '1D')!;
    assert.deepEqual([full.rightAligned, full.to], [true, times[120]]);
    assert.equal(switchPlacement(weeks, request(10, 60), false, 10, 'ZYME', '1D')!.to, weeks[0], 'more history to come: not the exception');
  });

  it('the newest bar against the axis follows it with no space; no bars, no placement', () => {
    assert.deepEqual(Object.values((({ follow, bars, offset }) => ({ follow, bars, offset }))(switchPlacement(times, request(419), false, 10, 'AAPL', '1D')!)), [true, 80, 0]);
    assert.equal(switchPlacement([], request(0), true, 10, 'AAPL', '1D'), null);
  });

  it('carries the end of the rightmost bar whose centre is on screen, and nothing with the newest bar on screen', () => {
    const chart = chartWith(420);
    chart.setViewport({ spacing: 10, rightOffset: -50 });
    const right = Math.floor(chart.timeScale.xToIndex(1000) + 1e-9);
    assert.equal(right, 369);
    assert.deepEqual(switchRequest(chart, '1D', 100, true), { end: day(370), slots: 100 });
    chart.setViewport({ spacing: 10, rightOffset: 5 });
    assert.equal(switchRequest(chart, '1D', 100, true), null);
    assert.deepEqual(switchRequest(chart, '1D', 100, false), { end: day(420), slots: 100 }, 'an older stretch loaded alone');
  });
});
