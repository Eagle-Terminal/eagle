import assert from 'node:assert/strict';
import test from 'node:test';
import { reportResults, reportScreens, validReportSelection } from './reports.ts';
import type { MarketData } from './marketData.ts';

const market: MarketData = {
  folders: [{ id: 'leaders', name: 'Positive', screen: { condition: 'PCT_D > 0' } }],
  lists: [
    { id: 'leaders', name: 'Above $10', folderId: 'leaders', symbols: ['AAA', 'BBB', 'CCC'], screen: { condition: 'PRICE > 10' } },
    { id: 'plain', name: 'Plain', folderId: 'leaders', symbols: ['AAA'] },
    { id: 'linked', name: 'Linked', folderId: null, symbols: [], screen: { source: { kind: 'list', id: 'leaders' }, condition: '' } },
  ],
  notes: {},
  watchMetrics: { AAA: { PRICE: 11, PCT_D: 1 }, BBB: { PRICE: 10, PCT_D: -1 }, CCC: { PCT_D: 2 } },
};

test('picks saved watchlist and folder scans by kind and ID', () => {
  const sources = reportScreens(market);
  assert.deepEqual(sources.map(({ name }) => name), ['Positive', 'Above $10', 'Linked']);
  assert.equal(validReportSelection(sources), true);
  assert.equal(validReportSelection([sources[0], sources[0]]), false);
  assert.equal(validReportSelection([{ id: 'unknown', kind: 'stock' }]), false);
});

test('counts distinct matches with the same filter and source rules as the watchlist', () => {
  const screens = reportScreens(market);
  assert.deepEqual(reportResults(market, screens).map(row => row.count), [2, 1, 1]);
  const changed: MarketData = { ...market, watchMetrics: { ...market.watchMetrics, BBB: { PRICE: 12, PCT_D: 2 } } };
  assert.deepEqual(reportResults(changed, screens).map(row => row.count), [3, 2, 2]);
});
