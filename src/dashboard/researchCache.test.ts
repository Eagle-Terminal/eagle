import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResearchCache } from './researchCache.ts';
import { fetchDailySnapshot } from './useMarketSnapshot.ts';
import { researchBatch } from '../metrics/useMetrics.ts';
test('parallel research subscribers share requests, respect TTL and retry without holding failures or oversized results', async () => {
  let now = 0, calls = 0;
  const cache = createResearchCache(2, 100, () => now);
  const fetcher = async () => Response.json({ n: ++calls });
  const load = (url: string, retry = false) => cache.load(url, 100, retry, fetcher);
  assert.deepEqual(await Promise.all([load('one'),load('one')]), [{ n: 1 }, { n: 1 }]);
  assert.equal(calls, 1);
  await load('one'); assert.equal(calls, 1);
  now = 100; await load('one'); await load('one', true); assert.equal(calls, 3);
  await load('two'); await load('three'); assert.equal(cache.stats().entries, 2);
  await assert.rejects(cache.load('bad', 100, false, async () => new Response(null, { status: 500 })));
  await load('bad');
  await cache.load('huge', 100, false, async () => Response.json('x'.repeat(200)));
  assert.ok(cache.stats().retained <= 100);
});
test('compact daily wire format restores OHLCV and rejects malformed rows', async () => {
  const get = async (bar: unknown[]) => fetchDailySnapshot(['AAPL'], [], 123, async () => Response.json({
    schema: 1, format: 'tuple', at: 123, cutoff: { us: '2026-12-14', crypto: '2026-12-14' },
    rows: [{ symbol: 'AAPL', market: 'us', asOf: '2026-12-14', state: 'short', bars: [bar] }] }));
  assert.deepEqual((await get([10,1,2,1,2,0])).rows.AAPL.bars[0], { time: 10, open: 1, high: 2, low: 1, close: 2, volume: 0 });
  assert.equal((await get([10,1,2,1,2,null])).error, true);
});
test('fundamental batches split on size limits and reject mismatched dates', async () => {
  const cut = '2026-12-14';
  const fetcher: typeof fetch = async path => {
    const ids = new URL(String(path), 'http://localhost').searchParams.get('symbols')!.split(',');
    if (ids.length > 1) return new Response(null, { status: 413 });
    return Response.json({ asOf: ids[0] === 'AAPL' ? cut : '2026-12-15', rows: { [ids[0]]: { observation: { version: 'x', cut } } } });
  };
  assert.deepEqual(Object.keys(await researchBatch(['AAPL','MSFT'], cut, fetcher)), ['AAPL']);
});

test('leaving a dashboard stops the remaining daily universe requests', async () => {
  const members = Array.from({ length: 640 }, (_, index) => 'SYM' + index);
  const controller = new AbortController();
  let calls = 0;
  const snapshot = await fetchDailySnapshot(members, [], 123, async () => {
    calls++; controller.abort(); throw new Error('left view');
  }, members, controller.signal);
  assert.equal(calls, 1);
  assert.equal(snapshot.error, true);
  assert.deepEqual(snapshot.rows, {});
});
