import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createHistoryPilot, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { dailyAlpaca, et, wallTime } from '../test/dailyAlpaca.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-revisions-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ } });
let files = 0;
const newPath = () => join(dir, `r${++files}.sqlite`);
const bar = (time, price) => ({ time, open: price, high: price + 1, low: price - 1, close: price, volume: 10 });
const everything = (store, key) => ({ head: store.head(key, 5000), spans: store.spans(key) });

// A stored daily stretch, then a provider whose next answers go through `tamper(body, call)`.
async function scenario(tamper) {
  const alpaca = dailyAlpaca({ split: { date: '2026-12-01', factor: 2 } });
  const store = openHistoryStore(newPath());
  let armed = false, call = 0, stored = [];
  const pilot = createHistoryPilot({
    headers: {}, store, now: () => et('2026-12-04', '21:00'),
    fetch: async url => {
      const current = armed ? ++call : 0;
      alpaca.state.split.on = current > 0 && tamper.split?.(current);
      const response = await alpaca.fetch(url);
      const data = await response.json();
      return { ok: true, status: 200, json: async () => current ? tamper.body?.(data, stored) ?? data : data };
    },
  });
  await pilot.range('AAPL', '1D', { before: wallTime('2024-01-02'), bars: 50 });
  armed = true;
  const key = seriesKey('AAPL', '1D');
  const old = everything(store, key);
  stored = old.head.bars;
  return { store, pilot, key, old, calls: () => call };
}

for (const [name, tamper, error, calls] of [
  // Only the first answer of each pair is adjusted, so its confirmation disagrees.
  ['an unconfirmed price difference', { split: call => call % 2 === 1 }, /adjustment/, 2],
  ['an empty answer', { body: () => ({ bars: {}, next_page_token: null }) }, /missing/, 1],
  ['an answer lacking a stored bar', {
    split: () => true,
    // One bar among the oldest stored ones and one among the newest, each inside an overlap checked below.
    // Without a next page, the truncated answer is prematurely final.
    body: (data, stored) => ({ next_page_token: null, bars: { AAPL: data.bars.AAPL.filter(item =>
      ![stored[2], stored.at(-3)].some(known => known.time === Date.parse(item.t.slice(0, 10)) / 1000)) } }),
  }, /missing/, 1],
]) {
  test(`${name} keeps the stored history and claims no coverage`, async () => {
    const { store, pilot, key, old, calls: asked } = await scenario(tamper);
    // Entirely below the stored stretch's end, so nothing but the check of the stored bars can refuse the answer.
    const result = await pilot.range('AAPL', '1D', { before: wallTime('2024-01-02'), bars: 120 });
    const body = JSON.parse(result.entry.json);
    assert.deepEqual([body.bars.length, body.revision, body.reachedStart], [50, 0, false], 'only the stored bars');
    assert.deepEqual(everything(store, key), old);
    assert.equal(store.revision(key), 0);
    assert.deepEqual(store.generations(), []);
    assert.equal(asked(), calls);
    // Without stored bars to serve, the request fails.
    await assert.rejects(pilot.range('AAPL', '1D', { before: wallTime('2024-01-10'), bars: 20 }), error);
    assert.deepEqual(everything(store, key), old);
    store.close();
  });
}

// A 37-bar request reads 38 complete buckets from 1m. Only the newest is missing from 5m.
function derivedFixture(t, { price = 50, fail = false, onFetch } = {}) {
  const store = openHistoryStore(':memory:');
  t.after(() => store.close());
  const key = seriesKey('SPY', '5m'), fine = seriesKey('SPY', '1m');
  const times = ['2026-12-03', '2026-12-04'].flatMap(day =>
    Array.from({ length: 192 }, (_, i) => wallTime(day) + 14400 + i * 300));
  const last = wallTime('2026-12-07') + 14400;
  const old = times.map(time => bar(time, 100));
  store.write(key, old, times[0], times.at(-1) + 300);
  const buckets = [...times.slice(-37), last];
  const minutes = buckets.flatMap(time => Array.from({ length: 5 }, (_, i) => bar(time + i * 60, price)));
  store.write(fine, minutes, minutes[0].time, last + 300);
  let calls = 0;
  const pilot = createHistoryPilot({ headers: {}, store, now: () => et('2026-12-08', '12:00'),
    fetch: async () => {
      calls++;
      onFetch?.();
      if (fail) return new Response(null, { status: 503 });
      return Response.json({ bars: { SPY: (calls <= 2 ? buckets.slice(-6) : buckets.slice(1, -1)).reverse().map(time => ({
        t: new Date((time + 5 * 3600) * 1000).toISOString(), o: price, h: price + 1, l: price - 1, c: price, v: 50,
      })) }, next_page_token: null });
    } });
  t.after(() => pilot.close());
  const load = signal => pilot.range('SPY', '5m', { before: last + 300, bars: 37, warehouse: true, signal });
  return { store, key, fine, load, old, calls: () => calls };
}

test('conflicting derived prices cannot overwrite 37 of 384 bars without confirmation', async t => {
  const { store, key, load, old } = derivedFixture(t, { fail: true });
  await assert.rejects(load(), /503/);
  assert.deepEqual(store.head(key, 500).bars.map(b => ({ ...b })), old);
  assert.equal(store.revision(key), 0);
  assert.deepEqual(store.generations(), []);
});

test('confirmed derived conflict archives the bases together and publishes only the new revision', async t => {
  const { store, key, fine, load, calls } = derivedFixture(t);
  const body = JSON.parse((await load()).entry.json);
  assert.equal(calls(), 3, 'two confirmations, then refill after archiving');
  assert.equal(body.bars.length, 37);
  assert.equal(body.revision, 1);
  assert.equal(store.revision(fine), 1);
  assert.equal(store.head(fine, 1), undefined);
  assert.ok(store.generations().length);
  assert.ok(body.bars.length && body.bars.every(b => b.close === 50));
  assert.ok(store.head(key, 500).bars.every(b => b.close === 50));
});

test('derived volume corrections publish the revised stored values without a price reset', async t => {
  const { store, key, load, calls } = derivedFixture(t, { price: 100 });
  const body = JSON.parse((await load()).entry.json);
  assert.deepEqual([calls(), body.revision, store.revision(key), body.bars.length], [0, 1, 1, 37]);
  assert.ok(body.bars.every(b => b.volume === 50));
  assert.deepEqual(store.generations(), []);
});

test('already cancelled maintenance cannot derive or store a single bucket', async t => {
  const { store, key, load, calls } = derivedFixture(t, { price: 100 });
  const before = everything(store, key);
  await assert.rejects(load(AbortSignal.abort()), { name: 'AbortError' });
  assert.deepEqual(everything(store, key), before);
  assert.deepEqual([calls(), store.revision(key)], [0, 0]);
});

test('cancellation during confirmation prevents retirement even if fetch ignores the signal', async t => {
  const cancel = new AbortController();
  const { store, key, load, calls } = derivedFixture(t, { onFetch: () => { if (calls() === 2) cancel.abort(); } });
  const before = everything(store, key);
  await assert.rejects(load(cancel.signal));
  assert.equal(calls(), 2);
  assert.deepEqual(everything(store, key), before);
  assert.deepEqual(store.generations(), []);
});

test('an intraday volume correction advances the revision without retiring bars', async () => {
  const store = openHistoryStore(newPath());
  const key = seriesKey('SPY', '5m');
  // Five bars from 10:00 ET; the last three are stored.
  const minutes = [0, 5, 10, 15, 20];
  const times = minutes.map(minute => wallTime('2026-12-03') + 36_000 + minute * 60);
  const answer = minutes.map((minute, i) => ({ t: new Date(et('2026-12-03', '10:00') + minute * 60_000).toISOString(),
    o: 40, h: 41, l: 39, c: 40, v: i === 3 ? 25 : 10 }));
  store.write(key, times.slice(2).map(time => bar(time, 40)), times[2], times[4] + 300);
  let calls = 0;
  const pilot = createHistoryPilot({
    headers: {}, store, now: () => et('2026-12-04', '21:00'),
    fetch: async () => {
      calls++;
      return { ok: true, status: 200, json: async () => ({ bars: { SPY: [...answer].reverse() }, next_page_token: null }) };
    },
  });
  const result = await pilot.range('SPY', '5m', { before: times[4] + 300, bars: 5 });
  const body = JSON.parse(result.entry.json);
  assert.deepEqual(body.bars.map(item => item.volume), [10, 10, 10, 25, 10]);
  assert.deepEqual([body.revision, store.revision(key), calls], [1, 1, 1]);
  assert.deepEqual(store.generations(), []);
  store.close();
});

test('a confirmed adjustment archives the old bars, recoverable after reopening', async () => {
  const path = newPath();
  const key = seriesKey('AAPL', '1D');
  let store = openHistoryStore(path);
  store.write(key, [bar(100, 40), bar(200, 42)], 100, 300, { date: '2026-12-03', complete: true });
  const old = everything(store, key);
  assert.equal(store.replace([key], key, { bars: [bar(200, 21)], start: 200, end: 300, revision: 0 }), true);
  assert.equal(store.replace([key], key, { bars: [bar(200, 5)], start: 200, end: 300, revision: 0 }), false, 'outdated revision');
  store.close();

  store = openHistoryStore(path);
  assert.deepEqual(store.head(key, 10).bars.map(item => item.close), [21]);
  const [{ generation }] = store.generations();
  const replaced = store.restore(generation);
  assert.deepEqual(everything(store, key), old);
  assert.deepEqual({ ...store.info(key) }, { session: '2026-12-03', complete: 1, resets: 2 });
  store.restore(replaced);
  assert.deepEqual(store.head(key, 10).bars.map(item => item.close), [21], 'the replaced generation was preserved');
  assert.equal(store.revision(key), 3);
  assert.throws(() => store.restore(999), /Unknown/);
  store.close();
});

test('intraday siblings are retired and restored together, and a failure changes nothing', () => {
  const store = openHistoryStore(newPath());
  const keys = ['1m', '5m', '30m'].map(interval => seriesKey('SPY', interval));
  store.write(keys[0], [bar(100, 40)], 100, 200);
  store.write(keys[2], [bar(100, 40)], 100, 200);
  const old = keys.map(key => everything(store, key));
  const broken = { ...bar(100, 20), close: null }; // Refused by the table after the archive step.
  assert.throws(() => store.replace(keys, keys[1], { bars: [broken], start: 100, end: 200, revision: 0 }));
  assert.deepEqual(keys.map(key => everything(store, key)), old);
  assert.deepEqual(keys.map(store.revision), [0, 0, 0]);
  assert.deepEqual(store.generations(), []);

  store.replace(keys, keys[1], { bars: [bar(100, 20)], start: 100, end: 200, revision: 0 });
  assert.deepEqual(keys.map(key => store.head(key, 10)?.bars[0].close), [undefined, 20, undefined]);
  assert.deepEqual(keys.map(store.revision), [1, 1, 1]);
  store.restore(store.generations()[0].generation);
  assert.deepEqual(keys.map(key => everything(store, key)), old, 'the sibling that was empty is empty again');
  assert.deepEqual(keys.map(store.revision), [2, 2, 2]);
  store.close();
});

test('a batch lacking stored bars writes nothing, even when confirmed', () => {
  const store = openHistoryStore(newPath());
  const key = seriesKey('AAPL', '1D');
  store.write(key, [bar(100, 40), bar(200, 42)], 100, 300);
  const old = everything(store, key);
  const guard = { revision: 0, confirmed: true, matches: (a, b) => a.close === b.close };
  assert.equal(store.write(key, [bar(200, 21)], 100, 300, { date: '2026-12-04', complete: true }, guard), 'incomplete');
  assert.deepEqual(everything(store, key), old);
  assert.deepEqual(store.generations(), []);
  store.close();
});
