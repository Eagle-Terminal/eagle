import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchDailySnapshot } from './useMarketSnapshot.ts';
import { panelPriceSymbols, applyPanelPrices } from './panelMarketData.ts';
import { recordClosedScreenHistory } from './closedScreenHistory.ts';
import { screenRequirements } from './screenRequirements.ts';
import { watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { reportResults } from './reports.ts';
import { dailyMarketClose, marketCloseMovers } from './marketClose.ts';
import { dailyIndustryScores } from './industryRanks.ts';
import type { DashboardPanel } from '../workspace.ts';

const market: MarketData = {
  folders: [], notes: {}, listId: 'filtered',
  lists: [{ id: 'filtered', name: 'Scan', folderId: null, symbols: ['AAPL', 'MSFT'],
    screen: { condition: 'LAB_3 > 15' }, columns: [] }],
};
const panels: DashboardPanel[] = [
  { id: 'w', kind: 'watchlist', x: 0, y: 0, w: 1, h: 1 },
  { id: 'r', kind: 'reports', x: 0, y: 0, w: 1, h: 1, reportSources: [{ kind: 'list', id: 'filtered' }] },
  { id: 'b', kind: 'stage-analysis', x: 0, y: 0, w: 1, h: 1 },
];
const date = '2026-12-14';
const source = { kind: 'list' as const, id: 'filtered' };
test('shared scope includes saved Reports and the watchlist, and excludes crypto from stock stage universe', () => {
  const scopes = panelPriceSymbols(market, panels, date);
  assert.deepEqual(scopes.get('r'), scopes.get('w'));
  assert.ok(scopes.get('b')!.includes('AAPL'));
  assert.ok(!scopes.get('b')!.includes('BTCUSD'));
  assert.deepEqual(screenRequirements(market, panels, date), { metricIds: ['LAB-3'], metricSymbols: ['AAPL', 'MSFT'] });
});

test('fetches deduplicated capped batches and rejects a conflicting cutoff', async () => {
  const symbols = Array.from({ length: 130 }, (_, i) => 'SYM' + i);
  let calls = 0;
  const at = Date.parse('2026-12-15T02:00:00Z');
  const fetcher: typeof fetch = async input => {
    const params = new URL(String(input), 'http://localhost').searchParams;
    assert.equal(params.get('at'), String(at));
    const requested = params.get('symbols')!.split(',');
    assert.ok(requested.length <= 64);
    const date = ++calls === 3 ? '2026-12-11' : '2026-12-14';
    return Response.json({ schema: 1, at, cutoff: { us: date, crypto: date },
      rows: requested.map(symbol => ({ symbol, market: 'us', asOf: date, state: 'missing', bars: [] })) });
  };
  const response = await fetchDailySnapshot([...symbols, symbols[0]], ['LAB-3'], at, fetcher);
  assert.equal(calls, 3);
  assert.equal(response.error, true);
  assert.equal(Object.keys(response.rows).length, 0);
});

test('projects authoritative prices, shared metric results and reports partial coverage without overwriting saved workspace', () => {
  const raw = { ...market, watchMetrics: { AAPL: { PRICE: 99 }, MSFT: { PRICE: 77 } } };
  const bars = [{ time: Date.parse(date) / 1000, open: 20, high: 21, low: 19, close: 20, volume: 100 }];
  const priced = applyPanelPrices(raw, ['AAPL', 'MSFT'], { AAPL: bars }, true);
  const data = { ...priced, resolvedMetrics: { AAPL: { 'LAB-3': 20 } }, dailyCoverage: {
    requested: ['AAPL', 'MSFT'], available: ['AAPL'], settled: true } };
  assert.equal(data.watchMetrics?.AAPL.PRICE, 20);
  assert.equal(data.watchMetrics?.MSFT.PRICE, undefined);
  assert.equal(raw.watchMetrics.AAPL.PRICE, 99);
  assert.deepEqual(watchSymbolsFor(data, source), ['AAPL']);
  assert.deepEqual(reportResults(data, [{ ...source, name: 'Scan' }]), [
    { ...source, name: 'Scan', count: 1, covered: 1, total: 2, partial: true, pending: false },
  ]);
});

test('industry scores compare equal-weight series with a matching cutoff', () => {
  const dates = ['2026-12-10', '2026-12-11', date];
  const make = (values: number[]) => values.map((close, i) => ({ date: dates[i], close, high: close, low: close, volume: 1 }));
  const scores = dailyIndustryScores({ AAPL: { sector: 'Tech' }, MSFT: { sector: 'Tech' }, NVDA: { sector: 'Tech' } },
    { AAPL: make([10, 10, 12]), MSFT: make([10, 10, 8]), NVDA: make([10, 100]).slice(0, 2) });
  assert.ok(Math.abs(scores.current.sector!.Tech['1D']!) < 1e-10);
  assert.equal(scores.previous?.sector?.Tech['1D'], 0);
  assert.equal(scores.current.sector!.Tech['12M'], undefined);
});

test('market close and movers use aligned closes from the same US collection', () => {
  const bars = (prior: string, last: string, value: number) => [{ date: prior, close: 10, high: 10, low: 10, volume: 100 },
    { date: last, close: value, high: value, low: value, volume: 100 }];
  const result = dailyMarketClose({ AAPL: bars('2026-12-11', date, 20), MSFT: bars('2026-12-10', date, 99),
    NVDA: bars('2026-12-10', '2026-12-11', 99) }, date, 3)!;
  assert.equal(result.source, 'Alpaca');
  assert.equal(result.previous, '2026-12-11');
  assert.deepEqual(Object.keys(result.bars), ['AAPL']);
  assert.deepEqual(marketCloseMovers(result).sessions.Daily?.map(row => row.symbol), ['AAPL']);
});
test('screen history persists only complete evaluations under the actual cutoff and is idempotent', () => {
  const projection = { ...market, resolvedMetrics: { AAPL: { 'LAB-3': 20 }, MSFT: { 'LAB-3': 10 } },
    dailyCoverage: { requested: ['AAPL', 'MSFT'], available: ['AAPL', 'MSFT'], settled: true,
      cutoff: { us: date, crypto: date } } };
  const saved = recordClosedScreenHistory(market, projection, panels);
  assert.deepEqual(saved.lists[0].history?.[date], ['AAPL']);
  assert.equal(saved.resolvedMetrics, undefined);
  assert.equal(recordClosedScreenHistory(saved, projection, panels), saved);
  const incomplete = { ...projection, dailyCoverage: { ...projection.dailyCoverage, available: ['AAPL'] } };
  assert.equal(recordClosedScreenHistory(market, incomplete, panels), market);
});