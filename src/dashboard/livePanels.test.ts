import assert from 'node:assert/strict';
import test from 'node:test';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import { DEFAULT_MARKET, validMarketData, watchColumnValue } from './marketData.ts';
import { liveMarketDefaults } from './marketDefaults.ts';
import { heatMapView } from './heatMap.ts';
import { marketBreadthGauges } from './marketBreadth.ts';
import { moverHistory } from './moverHistory.ts';

test('live presets resolve real catalog members, remain serializable and use the closed daily fields', () => {
  const market = liveMarketDefaults(DEFAULT_MARKET);
  assert.equal(validMarketData(JSON.parse(JSON.stringify(market))), true);
  assert.deepEqual(market.lists.map(l => l.symbols.length), [17, 11, 4, 17, 15, 15]);
  assert.ok(market.lists.every(l => l.symbols.every(historySymbolFor)));
  assert.equal(heatMapView(market, undefined, true).source?.kind, 'overview');
  assert.equal(liveMarketDefaults(market), market);
  const metrics = { PRICE: 326.57, PCT_D: -0.34, POST_PRICE: 327, POST_REFERENCE: 326.57 };
  const priced = { ...market, watchMetrics: { AAPL: metrics } };
  const fields = market.lists[3].columns!.slice(1).map(c => watchColumnValue(priced, c, 'AAPL'));
  assert.deepEqual(fields, [326.57, -0.34, 327, (327 / 326.57 - 1) * 100]);
  assert.equal(DEFAULT_MARKET.lists[0].symbols.length, 0);
});

test('saved, customized or cleared lists and selected symbols survive initialization', () => {
  const [universe, sectors, indices, ...other] = DEFAULT_MARKET.lists;
  const lists = [{ ...universe, history: { '2026-12-16': ['NVDA'] } }, { ...sectors, symbols: ['XLV'] },
    { ...indices, columns: [] }, ...other];
  const market = liveMarketDefaults({ ...DEFAULT_MARKET, symbol: 'NVDA', lists });
  assert.equal(market.symbol, 'NVDA');
  for (let i = 0; i < 3; i++) assert.equal(market.lists[i], lists[i]);
  const cleared = { ...market, lists: market.lists.map(list => ({ ...list, symbols: [] })) };
  assert.equal(liveMarketDefaults(cleared), cleared);
});

const bar = (date: string, close: number, volume = 100) => ({ date, close, open: close + 1, high: close + 2, low: close - 1, volume });
test('session movers keep dated quotes separate and never use a stale prior close', () => {
  const a = bar('2026-12-14', 10), b = bar('2026-12-15', 11), c = bar('2026-12-16', 12);
  const days = moverHistory({ AAPL: [a,b,c], MSFT: [a,c] }, {
    AAPL: { POST_DATE: 20261215, POST_PRICE: 12, POST_REFERENCE: 11 },
    MSFT: { PRE_DATE: 20260230, PRE_PRICE: 11, PRE_REFERENCE: 10 },
  }, [b.date]);
  assert.equal(days.length, 2);
  assert.equal(days[0].sessions.Post?.[0].symbol, 'AAPL');
  assert.equal(days[1].sessions.Post, undefined);
  assert.equal(days[1].sessions.Regular?.length, 2);
  assert.deepEqual(days[1].sessions.Daily?.map(q => q.symbol), ['AAPL']);
});

test('up on volume requires 50 prior sessions and excludes equal volume', () => {
  const history = Array.from({ length: 50 }, (_, i) => bar(new Date(Date.UTC(2026, 9, i + 1)).toISOString().slice(0, 10), 10));
  const today = bar('2026-12-16', 11, 101);
  assert.equal(marketBreadthGauges({ AAPL: [...history.slice(1), today] })[3].available, false);
  assert.equal(marketBreadthGauges({ AAPL: [...history, today] })[3].up, 1);
  assert.equal(marketBreadthGauges({ AAPL: [...history, { ...today, volume: 100 }] })[3].up, 0);
});
import { observeMinutes } from './useLocalAlerts.ts';
import { mergeRemoteEvents } from '../useWorkspace.ts';
import { initialWorkspace } from '../workspace.ts';

test('local alert follows closed minutes only, deduplicating replays and a matching private event', () => {
  const rule = { id: 'target', symbol: 'AAPL', price: 325, direction: 'above' as const, duration: 'once' as const };
  const time = Date.parse('2026-12-16T10:00:00Z') / 1000;
  const start = Date.parse('2026-12-16T15:02:00Z');
  const bars = [324, 326, 324, 326, 324, 326].map((close, i) => ({
    time: time + 60 * i, open: close, close, high: close, low: close, volume: 100,
  }));
  const cursor = { rule, start };
  assert.deepEqual(observeMinutes(cursor, bars, false, start + 119999), []);
  const events = observeMinutes(cursor, bars, false, start + 300000);
  assert.equal(events.length, 1);
  assert.equal(events[0].trigger.at, start + 120000);
  assert.deepEqual(observeMinutes(cursor, bars, false, start + 300000), []);
  const updated = mergeRemoteEvents({ ...initialWorkspace(), assetAlerts: [rule] }, events);
  assert.ok(updated.assetAlerts?.[0].completed);
  const remote = { ...events[0], trigger: { ...events[0].trigger, id: 'remote-id' } };
  assert.equal(mergeRemoteEvents(updated, [remote]), updated);
});
