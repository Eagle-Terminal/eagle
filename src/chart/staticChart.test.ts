import test from 'node:test';
import assert from 'node:assert/strict';
import { STATIC_PERIODS, staticViewport, validStaticRange } from './staticChart.ts';
import { historyIntervalOf, historyTimeframesFor, historySymbolFor } from './historyUniverse.ts';
import { validChartSettings, DEFAULT_CHART } from './chartSettings.ts';
import { TimeScale } from './engine/core/timeScale.ts';
import { periodTicks } from './engine/core/timeTicks.ts';

const barsFor = (...days: string[]) => days.map(day => ({ time: Date.parse(day) / 1000 }));

test('every Static period resolves to a history interval, including grouped minutes', () => {
  const frames = historyTimeframesFor(historySymbolFor('AAPL'), true);
  for (const period of STATIC_PERIODS) assert.ok(frames.includes(period), period);
  assert.equal(historyIntervalOf('2m'), '1m');
  assert.equal(historyIntervalOf('10m'), '5m');
});

test('the static right margin accepts only whole bars and old settings are still valid', () => {
  const settings = { ...DEFAULT_CHART, staticMode: true };
  assert.ok(validChartSettings(settings));
  for (const value of [0, 7, 100]) assert.ok(validChartSettings({ ...settings, staticRightMargin: value }));
  for (const value of [-1, 1.5, 101, NaN]) assert.equal(validChartSettings({ ...settings, staticRightMargin: value }), false);
});

test('the right margin reserves empty slots after the range without exposing later bars', () => {
  const scale = new TimeScale();
  scale.setCount(100);
  scale.setWidth(600);
  scale.setFixedViewport({ from: 30, to: 49, margin: 4 });
  for (const width of [600, 240]) {
    scale.setWidth(width);
    assert.deepEqual(scale.visibleDataRange(), { from: 30, to: 49 });
    assert.equal(scale.indexToX(49) + 4.5 * scale.spacing, width);
  }
  scale.setFixedViewport({ spacing: 7, margin: 6 });
  assert.equal(scale.rightOffset, 6);
  assert.equal(scale.visibleDataRange().to, 99);
  scale.setWidth(100);
  scale.setFixedViewport({ spacing: 7, margin: 30 });
  assert.equal(scale.rightOffset, 30);
  assert.ok(scale.indexToX(99) > 0);
});

test('static ranges select inclusive dates and respect calendar-month boundaries', () => {
  const bars = barsFor('2026-02-27', '2026-02-28', '2026-03-30', '2026-03-31');
  assert.deepEqual(staticViewport({ kind: 'recent', years: 0, months: 1, days: 0 }, bars), { from: 1, to: 3 });
  assert.deepEqual(staticViewport({ kind: 'dates', start: '2026-02-28', end: '2026-03-30' }, bars), { from: 1, to: 2 });
  assert.equal(staticViewport({ kind: 'dates', start: '2026-01-01', end: '2026-01-31' }, bars), null);
  assert.equal(validStaticRange({ kind: 'dates', start: '2026-02-30', end: '2026-03-01' }), false);
  assert.deepEqual(staticViewport({ kind: 'fill', barWidth: 5, gap: 2 }, bars), { spacing: 7 });
});

test('static date ranges stay fixed on resize, including a single bar at the beginning', () => {
  const scale = new TimeScale();
  scale.setCount(100);
  scale.setWidth(600);
  scale.setFixedViewport({ from: 0, to: 0 });
  assert.deepEqual(scale.visibleDataRange(), { from: 0, to: 0 });
  assert.equal(scale.indexToX(0), 300);
  scale.setWidth(250);
  assert.deepEqual(scale.visibleDataRange(), { from: 0, to: 0 });
  assert.equal(scale.indexToX(0), 125);
  scale.setFixedViewport({ from: 10, to: 99 });
  assert.deepEqual(scale.visibleDataRange(), { from: 10, to: 99 });
});

test('period grid starts weeks, months and years on the first trading bar', () => {
  const bars = barsFor('2025-12-31', '2026-01-02', '2026-01-05', '2026-01-06', '2026-02-02');
  const ticks = periodTicks({ from: 1, to: 4, timeAt: index => bars[index]?.time, xAt: index => index * 45 });
  assert.deepEqual(ticks.map(tick => [tick.period, tick.label]), [['year', '2026'], ['week', '5'], ['month', 'Feb']]);
});
