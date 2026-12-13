import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayChartTime, groupDailyBars, timeframeStart } from './barAggregation.ts';
import { groupIntraday } from './intraday.ts';
import { isIntraday, timeframeSeconds } from './timeframes.ts';
import { sampleDailyBars, sampleMinuteBars } from '../../test/chartSamples.ts';
import { newIndicator, validChartSettings, indicatorVisible, CHART_TYPES, DEFAULT_CHART, TIMEFRAMES } from './chartSettings.ts';
import { engineSeriesType, isBarChart, isCandleChart, priceData } from './priceSeries.ts';
import { resolveIndicatorVisibility } from './indicatorVisibility.ts';
import { calculateTechnical } from './technicalStudies.ts';
import { TECHNICAL_STUDIES } from './technicalCatalog.ts';

test('intraday aggregation preserves the daily OHLCV and localizes the exchange time across DST', () => {
  const daily = sampleDailyBars('EAGLE');
  const day = daily.at(-1)!;
  const regular = groupIntraday(sampleMinuteBars(daily), 5, 'regular').filter(bar => bar.time >= day.time);
  assert.equal(regular.length, 78);
  assert.equal(regular[0].open, day.open);
  assert.equal(regular.at(-1)!.close, day.close);
  assert.equal(Math.max(...regular.map(bar => bar.high)), day.high);
  assert.equal(Math.min(...regular.map(bar => bar.low)), day.low);
  assert.equal(regular.reduce((sum, bar) => sum + bar.volume, 0), day.volume);
  assert.equal(displayChartTime(regular[0].time, 'UTC') - regular[0].time, 5 * 3600);
  const summer = Date.parse('2026-07-07T09:30:00Z') / 1000;
  assert.equal(displayChartTime(summer, 'UTC') - summer, 4 * 3600);
});

test('session VWAP restarts on each day and the volume profile uses the selected session', () => {
  const daily = sampleDailyBars('EAGLE');
  const bars = groupIntraday(sampleMinuteBars(daily, true), 5, 'extended');
  const vwap = newIndicator('vwap', 'vwap');
  const profile = { ...newIndicator('sessionProfile', 'profile'), study: { session: 'Market' } };
  const study = calculateTechnical(vwap, bars, '5m');
  assert.equal(study.lines[0].data.length, bars.length);
  assert.equal(indicatorVisible(vwap, '1D'), true);
  const dailyVwap = calculateTechnical(vwap, daily, '1D').lines[0].data;
  assert.ok(dailyVwap.every(({ value }, i) => Math.abs(value - (daily[i].high + daily[i].low + daily[i].close) / 3) < 1e-10));
  const nextSession = bars.findIndex(bar => Math.floor(bar.time / 86400) !== Math.floor(bars[0].time / 86400));
  const first = bars[nextSession];
  assert.ok(Math.abs(study.lines[0].data[nextSession].value - (first.high + first.low + first.close) / 3) < 1e-10);
  const volumeStudy = calculateTechnical(profile, bars, '5m');
  assert.ok(volumeStudy.boxes.length > 0);
  assert.equal(volumeStudy.segments[0].from, 66 - 0.5);
  assert.deepEqual(volumeStudy.readout?.(0), []);
  const labels = volumeStudy.readout?.(66);
  assert.deepEqual(labels?.map(item => item.label), ['VAH', 'VAL', 'POC']);
  assert.ok(labels && labels[1].value <= labels[2].value && labels[2].value <= labels[0].value);
  assert.equal(calculateTechnical(profile, daily, '1D').boxes.length, 0);
  assert.equal(validChartSettings({ ...DEFAULT_CHART, indicators: [vwap, profile] }), true);
});

test('all twenty periods aggregate without crossing sessions or calendar boundaries', () => {
  const daily = sampleDailyBars('EAGLE');
  const day = daily.at(-1)!;
  assert.equal(TIMEFRAMES.length, 20);
  for (const [timeframe, count] of [['1m', 390], ['3m', 130], ['39m', 10], ['65m', 6], ['1h', 7], ['4h', 2]] as const) {
    const regular = groupIntraday(sampleMinuteBars(daily), timeframeSeconds(timeframe) / 60, 'regular').filter(bar => bar.time >= day.time);
    assert.equal(regular.length, count, timeframe);
    assert.equal(regular[0].open, day.open);
    assert.equal(regular.at(-1)!.close, day.close);
    assert.equal(Math.max(...regular.map(bar => bar.high)), day.high);
    assert.equal(Math.min(...regular.map(bar => bar.low)), day.low);
    assert.equal(regular.reduce((sum, bar) => sum + bar.volume, 0), day.volume);
  }
  const extended = groupIntraday(sampleMinuteBars(daily, true), 240, 'extended').filter(bar => bar.time >= day.time);
  assert.deepEqual(extended.map(bar => (bar.time - day.time) / 3600), [4, 8, 12, 16]);
  assert.equal(timeframeStart(day.time, '3M'), Date.UTC(2026, 9, 1) / 1000);
  assert.equal(timeframeStart(day.time, '6M'), Date.UTC(2026, 6, 1) / 1000);
  assert.equal(timeframeStart(day.time, '12M'), Date.UTC(2026, 0, 1) / 1000);
});

test('opening range uses complete minute history instead of synthesizing prices from daily bars', () => {
  const day = Date.UTC(2026, 10, 24) / 1000;
  const daily = [{ time: day, open: 100, high: 180, low: 90, close: 110, volume: 350 }];
  const minutes = [11, 12, 9, 15, 16, 20].map((price, index) => ({
    time: day + (570 + index) * 60, open: price, close: price, low: price - 1, high: price + 1, volume: 10,
  }));
  const bars = groupIntraday(minutes, 5, 'regular');
  const study = { ...newIndicator('openingRange', 'openingRange'), study: { duration: 3, showMid: true } };
  const output = calculateTechnical(study, bars, '5m', daily, undefined, undefined, minutes);
  assert.deepEqual(output.segments.map(line => line.price), [13, 8, 10.5]);
  assert.deepEqual(calculateTechnical(study, bars, '5m', daily).segments, []);
  assert.deepEqual(calculateTechnical(study, bars, '5m', daily, undefined, undefined, minutes.slice(1)).segments, []);
});

test('all enabled chart types use the price shape their renderer expects', () => {
  const bars = sampleDailyBars('EAGLE').slice(-2);
  assert.equal(CHART_TYPES.length, 12);
  for (const { id } of CHART_TYPES) {
    const result = priceData(id, bars, '#ffffff', '#000000');
    assert.equal(result.length, bars.length, id);
    assert.equal('open' in result[0], isCandleChart(id) || isBarChart(id), id);
    assert.equal(validChartSettings({ ...DEFAULT_CHART, type: id }), true, id);
  }
  assert.equal(engineSeriesType('heikinAshi'), 'candlestick');
  const [bar] = bars;
  const heikin = priceData('heikinAshi', bars, '#ffffff', '#000000')[0];
  assert.ok('close' in heikin);
  assert.equal(heikin.close, (bar.open + bar.high + bar.low + bar.close) / 4);
});

test('every migrated technical study can be recalculated as chart intervals change', () => {
  const daily = sampleDailyBars('EAGLE');
  const minutes = sampleMinuteBars(daily);
  for (const timeframe of TIMEFRAMES) {
    const bars = isIntraday(timeframe.id)
      ? groupIntraday(minutes, timeframeSeconds(timeframe.id) / 60, 'regular')
      : groupDailyBars(daily, timeframe.id);
    for (const definition of TECHNICAL_STUDIES) {
      const indicator = newIndicator(definition.id, definition.id);
      const output = calculateTechnical(indicator, bars, timeframe.id, daily, undefined, undefined, minutes);
      assert.ok(output.lines.every(line => line.data.length >= bars.length), definition.name);
      assert.ok(output.boxes.every(box => box.to > box.from && box.high >= box.low), definition.name);
      assert.ok(output.markers.every(marker => marker.index >= 0 && marker.index < bars.length), definition.name);
    }
  }
});

test('indicator visibility honors the numeric range and keeps legacy timeframe settings', () => {
  const indicator = newIndicator('rsi', 'rsi');
  const visibility = resolveIndicatorVisibility();
  visibility.Minutes.to = 3;
  visibility.Months.on = false;
  assert.equal(indicatorVisible({ ...indicator, visibility }, '5m'), false);
  assert.equal(indicatorVisible({ ...indicator, visibility }, '1M'), false);
  assert.equal(indicatorVisible({ ...indicator, visibility }, '1D'), true);
  assert.equal(indicatorVisible({ ...indicator, visibleOn: ['1M'] }, '1M'), true);
  assert.equal(indicatorVisible({ ...indicator, visibleOn: ['1M'] }, '1D'), false);
  visibility.Hours.from = 2;
  assert.equal(indicatorVisible({ ...indicator, visibility }, '1h'), false);
  assert.equal(indicatorVisible({ ...indicator, visibility }, '2h'), true);
});
