import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newIndicator } from '../chartSettings.ts';
import { calculateTechnical } from '../technicalStudies.ts';
import { sampleDailyBars } from '../../../test/chartSamples.ts';
import type { Bar } from '../barAggregation.ts';
import { volumeProfile } from './favoriteVolume.ts';
import { atrReferenceLevels, baseCount, openingRanges, pivotMethods, standardPivots } from './referenceStudies.ts';
import { arnaudLegoux, chaikinMoneyFlow, chaikinOscillator, commodityChannel, connorsRsi, donchian, hullAverage,
  multiEma, onBalanceVolume, stochasticRsi, trueStrength, volumeWeightedAverage, williamsR } from './standardStudies.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
const bar = (close: number, high: number, low: number, volume = 100, time = 0): Bar => ({ time, open: close, close, high, low, volume });

test('moving averages match weighted windows and EMA compositions', () => {
  const prices = [1, 2, 3, 4, 5];
  assert.deepEqual(volumeWeightedAverage(prices.slice(0, 3), [1, 3, 1], 2), [NaN, 1.75, 2.25]);
  assert.deepEqual(volumeWeightedAverage([1, 2], [0, 0], 2), [NaN, NaN]);
  near(multiEma(prices, 2, false)[2], 3);
  near(multiEma(prices, 2, true)[3], 4);
  near(hullAverage(prices, 4)[4], 5);
  near(arnaudLegoux(prices, 3, 0.5, 6, false)[4], 4);
  near(arnaudLegoux(prices, 3, 0, 3, true)[2], (1 + 2 * Math.exp(-0.5) + 3 * Math.exp(-2)) / (1 + Math.exp(-0.5) + Math.exp(-2)));
});

test('momentum uses the selected periods and preceding returns', () => {
  const wave = [1, 2, 1, 3, 2, 4];
  const stoch = stochasticRsi(wave, 2, 2, 1, 2);
  assert.ok(Number.isNaN(stoch.k[2]));
  assert.deepEqual(stoch.k.slice(3).map(Math.round), [100, 0, 100]);
  near(stoch.d[4], 50);
  near(commodityChannel([1, 2, 3], 3)[2], 100);
  assert.ok(Number.isNaN(commodityChannel([3, 3, 3], 3)[2]));
  const tsi = trueStrength([1, 2, 3, 4, 5, 6], 2, 2, 2);
  near(tsi.main[3], 100);
  near(tsi.signal[4], 100);
  near(connorsRsi([10, 11, 10, 12], 2, 2, 2)[3], (100 * 5 / 6 + 100 * 5 / 7 + 100) / 3);
  near(williamsR([bar(8, 10, 4), bar(9, 12, 6)], 2)[1], -37.5);
});

test('volatility and volume match simple hand-calculated values', () => {
  const prices = [bar(1, 2, 0), bar(2, 3, 1), bar(3, 4, 2)];
  assert.deepEqual(donchian(prices, 2), { upper: [NaN, 3, 4], lower: [NaN, 0, 1], middle: [NaN, 1.5, 2.5] });
  const bbWidth = { ...newIndicator('bbWidth', 'w'), study: { length: 3 } };
  const bbPercent = { ...newIndicator('bbPercent', 'p'), study: { length: 3 } };
  near(calculateTechnical(bbWidth, prices, '1D').lines[0].data[2].value, 200 * Math.sqrt(2 / 3));
  near(calculateTechnical(bbPercent, prices, '1D').lines[0].data[2].value, 0.5 + 1 / (4 * Math.sqrt(2 / 3)));
  const bars = [bar(10, 10, 0, 100), bar(7, 7, 3, 50), bar(7, 7, 7, 30), bar(0, 10, 0, 100)];
  assert.deepEqual(onBalanceVolume(bars), [0, -50, -50, -150]);
  near(chaikinMoneyFlow(bars, 2)[2], 50 / 80);
  near(chaikinMoneyFlow(bars, 2)[3], -100 / 130);
  near(chaikinOscillator(bars, 1, 2)[1], 25);
});

test('range profiles preserve allocated volume and respect fixed and visible bounds', () => {
  const base = Date.UTC(2026, 10, 23) / 1000;
  const bars = [bar(9, 20, 0, 200), bar(24, 25, 19, 100), bar(36, 40, 30, 200)]
    .map((item, index) => ({ ...item, time: base + 86400 * index }));
  const profile = volumeProfile(bars, 0, 1, 8, 70)!;
  near(profile.bins.reduce((sum, bin) => sum + bin.up + bin.down, 0), 300);
  const visible = newIndicator('visibleProfile', 'visible');
  const first = calculateTechnical(visible, bars, '1D', bars, { from: 0, to: 1 });
  const second = calculateTechnical(visible, bars, '1D', bars, { from: 2, to: 2 });
  assert.ok(first.boxes.length && second.boxes.length);
  assert.notDeepEqual(first.readout?.(0), second.readout?.(0));
  const fixed = { ...newIndicator('fixedProfile', 'fixed'), study: { start: '2026-11-23', end: '2026-11-24' } };
  const same = calculateTechnical(fixed, bars, '1D', bars, { from: 2, to: 2 });
  assert.deepEqual(first.boxes, same.boxes);
  assert.deepEqual(calculateTechnical(fixed, [], '1D').boxes, []);
});

test('pivot types, opening ranges and reference levels use only completed reference data', () => {
  const previous = { ...bar(110, 120, 100), open: 105 };
  for (const [i, expected] of [110, 110, 107, 110, 112.5, 110].entries()) near(standardPivots(pivotMethods[i], previous, 104).P, expected);
  near(standardPivots('Camarilla', previous, 104).R5, 132);
  near(standardPivots('Traditional', previous, 104).R4, 150);
  const start = Date.UTC(2026, 10, 23) / 1000;
  const minutes = [bar(10, 11, 9), bar(11, 12, 8), bar(14, 16, 11)].map((item, i) => ({ ...item, time: start + 34200 + i * 60 }));
  assert.deepEqual(openingRanges(minutes, minutes, 2, 1), [{ from: 2, to: 2, levels: { High: 12, Low: 8, Mid: 10 } }]);
  const daily = [bar(100, 104, 96), bar(102, 110, 98), bar(106, 130, 102)]
    .map((item, i) => ({ ...item, time: start + 86400 * i }));
  const [{ levels }] = atrReferenceLevels(daily, daily, '1D', 2, 1, 1);
  assert.deepEqual(levels, { Open: 106, Upper: 116, Lower: 96 });
  const altered = daily.map((item, i) => i === 2 ? { ...item, high: 1000 } : item);
  assert.deepEqual(atrReferenceLevels(altered, altered, '1D', 2, 1, 1)[0].levels, levels);
});

test('base count only increments after a separate range breaks on the close, then resets on drawdown', () => {
  const bars = [bar(9, 10, 9), bar(9, 10, 9), bar(10, 12, 9), bar(13, 14, 10), bar(15, 15, 14), bar(16, 16, 15),
    bar(17, 18, 15), bar(19, 20, 17), bar(21, 21, 20), bar(16, 20, 16)];
  const marks = baseCount(bars, 3, 5, 45, 20);
  assert.deepEqual(marks.map(item => item.total), [0, 0, 0, 1, 1, 1, 1, 2, 2, 0]);
  assert.deepEqual(marks.flatMap((item, i) => item.breakout ? [i] : []), [3, 7]);
  const daily = sampleDailyBars('EAGLE');
  assert.deepEqual(baseCount(daily, 20, 5, 30, 20).slice(0, 90), baseCount(daily.slice(0, 90), 20, 5, 30, 20));
});
