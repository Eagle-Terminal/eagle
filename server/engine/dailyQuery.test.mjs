import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openHistoryStore } from '../historyStore.mjs';
import { seriesKey } from '../historyPilot.mjs';
import { createEagleEngine } from './index.mjs';
import { dailyQueryResponse, dailyQueryParams } from './marketData/dailyQuery.mjs';

const at = Date.parse('2026-12-15T02:00:00Z');
const stamp = date => Date.parse(date + 'T00:00:00Z') / 1000;
const bar = (date, close, volume = 100) => ({ time: stamp(date), open: close, high: close + 1, low: close - 1, close, volume });

test('query reads only the stored closed session, separates markets and reports missing, short and gap', async t => {
  const store = openHistoryStore(':memory:');
  let providerCalls = 0;
  const engine = createEagleEngine({ store, headers: {}, now: () => at, fetch: async () => { providerCalls++; throw Error('unexpected network'); } });
  t.after(async () => { await engine.stop(); store.close(); });
  const put = (symbol, rows, end) => store.write(seriesKey(symbol, '1D'), rows, rows[0].time, stamp(end) + 86400, { date: end, complete: true });
  put('AAPL', [bar('2026-12-10', 10), bar('2026-12-11', 12), bar('2026-12-14', 50), bar('2026-12-15', 99)], '2026-12-15');
  put('MSFT', [bar('2026-12-10', 20), bar('2026-12-14', 21)], '2026-12-14');
  put('BTC/USD', [bar('2026-12-13', 80), bar('2026-12-14', 90)], '2026-12-14');
  const query = engine.marketData.query;
  const output = await query.query({ symbols: ['AAPL', 'AAPL', 'BTC/USD', 'MSFT', 'NVDA'], bars: 4, at, metricIds: ['LAB-3', 'LAB-6'] });
  assert.equal(output.requested, 4);
  assert.deepEqual(output.cutoff, { us: '2026-12-14', crypto: '2026-12-14' });
  assert.deepEqual(output.coverage, { ready: 0, short: 2, missing: 1, gapped: 1 });
  const apple = output.rows.find(row => row.symbol === 'AAPL');
  assert.equal(apple.bars.at(-1).close, 50);
  assert.equal(apple.metrics['LAB-3'], 50);
  assert.equal(apple.metrics['LAB-6'], 100);
  assert.ok(output.rows.find(row => row.symbol === 'MSFT').gaps);
  assert.equal(output.rows.find(row => row.symbol === 'NVDA').version, null);
  const old = await query.query({ symbols: ['AAPL'], bars: 4, at, metricIds: ['LAB-3'] });
  assert.equal(old.rows[0].version, apple.version);
  assert.ok(engine.analytics.stats().hits > 0);
  put('AAPL', [bar('2026-12-14', 50, 900)], '2026-12-14');
  const amended = await query.query({ symbols: ['AAPL'], bars: 4, at, metricIds: ['LAB-6'] });
  assert.notEqual(amended.rows[0].version, apple.version);
  assert.equal(amended.rows[0].metrics['LAB-6'], 900);
  assert.equal(providerCalls, 0);
});

test('historical cutoffs exclude future dates and unavailable stores are explicit', async t => {
  const engine = createEagleEngine({ headers: {}, now: () => at });
  t.after(() => engine.stop());
  const params = new URLSearchParams({ symbols: 'AAPL', bars: '260', at: String(at) });
  assert.equal((await dailyQueryResponse(engine.marketData.query, params)).status, 503);
  assert.equal(dailyQueryParams(new URLSearchParams({ symbols: 'BAD!', at: String(at) })), undefined);
  assert.equal(dailyQueryParams(new URLSearchParams({ symbols: 'AAPL', at: String(at), bars: '5000' })), undefined);
  assert.equal(dailyQueryParams(new URLSearchParams({ symbols: 'AAPL', at: String(at), metrics: 'x' })), undefined);
  await assert.rejects(engine.marketData.query.query({ symbols: ['AAPL'], at: at + 86400000 }), RangeError);
});
