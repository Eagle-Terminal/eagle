import assert from 'node:assert/strict';
import { test } from 'node:test';
import { day } from '../metrics/inputs.ts';
import { createMetricEvaluator } from '../metrics/evaluate.ts';
import { createMarket, marketFields } from './market.ts';
import { batchPage, batchTable, createBatchProjector, planBatchMetrics, projectBatchMetrics } from './batchMetrics.ts';

function daily(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    time: Date.UTC(2024, 0, i + 1) / 1000, open: 100, high: 110 + i % 4, low: 90,
    close: 100 + Math.sin(i) + i / 500, volume: 100 + i % 31,
  }));
}

test('batch plans canonicalize aliases and mark unsupported dependencies before loading history', () => {
  assert.deepEqual(planBatchMetrics(['price', 'CLOSE', 'LAB_3', 'volume', 'PCT_D', 'changePct']), {
    fields: ['price', 'volume', 'changePct'], bars: 2, profile: false, benchmark: false, intraday: false, unsupported: [],
  });
  assert.equal(planBatchMetrics(['symbol', 'sector', 'industry', 'sp500', 'nasdaq100']).bars, 0);
  assert.equal(planBatchMetrics(['sector']).profile, true);
  assert.equal(planBatchMetrics(['MA50', 'SMA 200']).bars, 200);
  assert.deepEqual(planBatchMetrics(['CHANGE', 'PCT_D']).fields, ['change', 'changePct']);
  assert.deepEqual(planBatchMetrics(['ADR', 'adrPct20d']).unsupported, ['ADR']);
  assert.equal(planBatchMetrics(['RSI 14', 'ema20']).bars, 300);
  assert.equal(planBatchMetrics(['high52w']).bars, 367);
  const unavailable = ['MARKET_CAP', 'EPS', 'beta', 'vwapDaily', 'changePct2y', 'unknown'];
  assert.deepEqual(planBatchMetrics(unavailable).unsupported, unavailable);
  assert.throws(() => projectBatchMetrics({ symbol: 'A' }, unavailable));
});

test('profile values preserve unknown membership and distinguish it from a negative answer', () => {
  const fields = ['symbol', 'sector', 'industry', 'sp500', 'nasdaq100', 'dowJones', 'russell2000', 'price'];
  const input = { symbol: 'A', profile: { sector: 'Energy', industry: 'Oil', sp500: false, 'Nasdaq 100': true, dowJones: 2 } };
  assert.deepEqual(projectBatchMetrics(input, fields), {
    symbol: 'A', sector: 'Energy', industry: 'Oil', sp500: 0, nasdaq100: 1, dowJones: null, russell2000: null, price: null,
  });
});

test('quote readers agree with the Screener and never use bars after the requested day', () => {
  const bars = daily(3);
  const cutoff = day(bars[1].time);
  const input = { symbol: 'A', bars, asOf: cutoff };
  const evaluate = createMetricEvaluator({ ...input, bars: bars.slice(0, 2) });
  const row = projectBatchMetrics(input, ['price', 'previousClose', 'changePct', 'volume', 'sma50', 'rsi14']);
  assert.deepEqual(row, {
    price: evaluate('LAB-3'), previousClose: bars[0].close, changePct: evaluate('LAB-218'),
    volume: evaluate('LAB-6'), sma50: null, rsi14: null,
  });
  assert.throws(() => projectBatchMetrics({ ...input, asOf: '2024-02-31' }, ['price']));
  assert.equal(projectBatchMetrics({ ...input, bars: [{ ...bars[0], close: 0 }, bars[1]] }, ['changePct']).changePct, null);
});

test('every supported daily field agrees with the SDK for the declared history and warm-up', () => {
  const all = planBatchMetrics(marketFields.map(field => field.id));
  const fields = all.fields.filter(id => !planBatchMetrics([id]).profile);
  for (const n of [0, 1, 21, 200, 300, 367]) {
    const bars = daily(n);
    const sdk = bars.map(bar => ({ ...bar, date: day(bar.time), openTime: bar.time * 1000 }));
    const market = createMarket({ symbol: 'A', period: 'D', bars: sdk });
    const warmed = createMarket({ symbol: 'A', period: 'D', bars: sdk.slice(-300) });
    const row = projectBatchMetrics({ symbol: 'A', bars }, fields);
    for (const field of fields) {
      const depth = planBatchMetrics([field]).bars;
      assert.equal(row[field], (depth === 300 ? warmed : market).get('A', field), field + ' at ' + n);
      if (n === 367) {
        const alone = projectBatchMetrics({ symbol: 'A', bars: bars.slice(-depth) }, [field]);
        assert.equal(row[field], alone[field], field + ' changed when combined with other columns');
      }
    }
  }
});

test('the same immutable input reuses calculated values across panels and returns separate rows', () => {
  let reads = 0;
  const bars = daily(50).map(bar => ({ ...bar, get close() { reads++; return bar.close; } }));
  const project = createBatchProjector({ symbol: 'A', bars });
  const row = project(['sma50']);
  const previous = row.sma50;
  row.sma50 = 0;
  assert.equal(project(['SMA 50'])['SMA 50'], previous);
  assert.equal(reads, 50);
});

test('batch filtering, null ordering and stable ties match the single market scanner', () => {
  const series = [30, 10, 30, null, 20].map((close, i) => ({
    symbol: 'S' + i, period: 'D', bars: close === null ? [] : [{ ...daily(1)[0], date: '2024-01-01', close }],
  }));
  const sdk = createMarket({ ...series[0], feeds: series.slice(1) });
  const rows = series.map(input => projectBatchMetrics(input, ['symbol', 'price']));
  const page = batchTable(rows);
  for (const order of ['asc', 'desc'] as const) {
    const query = { fields: ['symbol'], filters: { symbol: { contains: 's' } }, sort: 'price', order, limit: 3, offset: 2 };
    assert.deepEqual(page(query), sdk.scan(query));
    const filtered = { ...query, filters: { price: { gte: 20 } }, offset: 0 };
    assert.deepEqual(page(filtered), sdk.scan(filtered));
    assert.deepEqual(batchPage(filtered, rows), sdk.scan(filtered));
  }
  assert.throws(() => page({ fields: ['symbol'], limit: 501 }));
  assert.throws(() => page({ fields: ['symbol'], filters: { price: { contains: 's' } } }));
  assert.throws(() => page({ fields: ['symbol'], universe: [] } as never));
});

test('50 pages over 5,000 members reuse the original sort and stay within the universe limit', () => {
  let reads = 0;
  const rows = Array.from({ length: 5000 }, (_, i) => ({
    symbol: 'S' + i, volume: 1, get price() { reads++; return 5000 - i; },
  }));
  const page = batchTable(rows);
  const query = { fields: ['symbol'], sort: 'price', filters: { volume: { gt: 0 } } };
  assert.equal(page(query).rows[0].symbol, 'S4999');
  const firstSort = reads;
  assert.ok(firstSort > 0);
  for (let offset = 100; offset < rows.length; offset += 100) {
    assert.equal(page({ ...query, offset }).rows[0].symbol, 'S' + (4999 - offset));
  }
  assert.equal(reads, firstSort);
  assert.equal(page({ ...query, order: 'desc' }).rows[0].symbol, 'S0');
  assert.ok(reads > firstSort);
  assert.throws(() => batchTable([...rows, rows[0]]));
});
