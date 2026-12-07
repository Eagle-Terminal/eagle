import assert from 'node:assert/strict';
import { it } from 'node:test';
import { defaultPositionSize, positionSizeInputs, positionSizeResult, resolvePositionSizePair, validPositionSize } from './positionSize.ts';
import type { PositionSizeSettings } from './positionSize.ts';

const settings: PositionSizeSettings = {
  ...defaultPositionSize, account: '100000', entry: '227.54',
  risk: { amount: '1', unit: 'percent' }, limit: { amount: '20000', unit: 'dollars' },
  target: { amount: '249.85', unit: 'dollars' }, stop: { amount: '222.60', unit: 'dollars' },
};

it('uses the maximum position limit without rounding up to a share beyond the cap', () => {
  const result = positionSizeResult(settings).result;
  assert.equal(result?.shares, 87);
  assert.equal(result?.positionValue, 19795.98);
  assert.equal(result?.moneyAtRisk, 429.78);
  assert.equal(result?.r.toFixed(2), '4.52');
});

it('pairs dollar and percentage fields against the right reference', () => {
  assert.deepEqual(resolvePositionSizePair({ amount: '2', unit: 'percent' }, '15000', 'budget'), { dollars: 300, percent: 2 });
  assert.deepEqual(resolvePositionSizePair({ amount: '97', unit: 'dollars' }, '100', 'stop'), { dollars: 97, percent: 3 });
  assert.deepEqual(resolvePositionSizePair({ amount: '12', unit: 'percent' }, '100', 'target'), { dollars: 112, percent: 12 });
  assert.equal(resolvePositionSizePair({ amount: '12', unit: 'percent' }, '', 'target').dollars, NaN);
});

it('honors the risk budget, handles decimal stop differences and returns zero for a zero budget', () => {
  const trade = {
    ...settings, entry: '100.03', risk: { amount: '1', unit: 'dollars' } as const,
    stop: { amount: '100.01', unit: 'dollars' } as const, target: { amount: '100.13', unit: 'dollars' } as const,
  };
  assert.equal(positionSizeResult(trade).result?.shares, 50);
  assert.equal(positionSizeResult(trade).result?.moneyAtRisk, 1);
  assert.equal(positionSizeResult({ ...trade, limit: { amount: '100.0299998', unit: 'dollars' } }).result?.shares, 0);
  assert.equal(positionSizeResult({ ...trade, risk: { amount: '0', unit: 'dollars' } }).result?.shares, 0);
});

it('keeps an empty form saveable and prevents calculations with an invalid stop or missing inputs', () => {
  assert.equal(validPositionSize(defaultPositionSize), true);
  assert.equal(positionSizeResult(defaultPositionSize).result, undefined);
  assert.equal(positionSizeResult({ ...settings, stop: { amount: settings.entry, unit: 'dollars' } }).result, undefined);
  assert.equal(positionSizeResult({ ...settings, target: { amount: '220', unit: 'dollars' } }).result, undefined);
});

it('follows the selected dashboard quote only while linked and keeps manual inputs independent', () => {
  const manual = { ...settings, symbol: 'ORBX' };
  const quotes = { ORBX: { PRICE: 227.54 }, NRTX: { PRICE: 72.5 } };
  assert.deepEqual(positionSizeInputs(manual, 'NRTX', quotes), { symbol: 'ORBX', ticker: 'ORBX', quote: '227.54', entry: '227.54' });
  assert.deepEqual(positionSizeInputs({ ...manual, linked: true }, 'NRTX', quotes), { symbol: 'NRTX', ticker: 'NRTX', quote: '72.5', entry: '72.5' });
  assert.equal(positionSizeInputs({ ...manual, linked: true }, 'MISSING', quotes).entry, '');
});
