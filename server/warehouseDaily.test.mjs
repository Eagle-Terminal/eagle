import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { addDays, createHistoryPilot, newYork, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-warehouse-daily-'));
const stores = [];
after(() => {
  for (const db of stores) db.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a WAL file. */ }
});

const SYMBOLS = ['AAPL', 'MSFT', 'NVDA'];
const STORED = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30']; // 11-26 is a holiday.
const SESSION = '2026-12-02';
const wallTime = date => Date.parse(date + 'T00:00:00Z') / 1000;
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const price = { open: 10, high: 11, low: 9, close: 10, volume: 1 };

/** Daily bars of every session in the asked window, `pageSize` rows per page. `edit` changes or drops (null) a bar. */
function batchFetch({ pageSize = Infinity, edit = (symbol, date, bar) => bar, token } = {}) {
  const calls = [];
  let gate;
  async function fetch(url, { signal }) {
    const p = new URL(url).searchParams;
    calls.push(p);
    if (gate) {
      await new Promise((resolve, reject) => {
        gate.then(resolve);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
    const rows = [];
    for (const symbol of p.get('symbols').split(',')) {
      for (let date = newYork(start).date; newYorkInstant(date, 0) <= end; date = addDays(date, 1)) {
        const instant = newYorkInstant(date, 0);
        if (instant < start || date === '2026-11-26' || !(new Date(date + 'T12:00:00Z').getUTCDay() % 6)) continue;
        const bar = edit(symbol, date, { o: 10, h: 11, l: 9, c: 10, v: 1 });
        if (bar) rows.push({ symbol, bar: { t: new Date(instant).toISOString(), ...bar } });
      }
    }
    if (p.get('sort') === 'desc') rows.reverse();
    const offset = Number(p.get('page_token') ?? 0);
    const size = Math.min(Number(p.get('limit')), pageSize);
    const bars = {};
    for (const { symbol, bar } of rows.slice(offset, offset + size)) (bars[symbol] ??= []).push(bar);
    const next = token ?? (offset + size < rows.length ? String(offset + size) : null);
    return { ok: true, status: 200, json: async () => ({ bars, next_page_token: next }) };
  }
  const hold = () => {
    let release;
    gate = new Promise(resolve => { release = resolve; });
    return () => { gate = undefined; release(); };
  };
  return { fetch, calls, hold };
}

function setup({ seed = SYMBOLS, pageSize, edit, token, ...options } = {}) {
  const clock = { t: newYorkInstant('2026-12-03', 17 * 60) };
  const alpaca = batchFetch({ pageSize, edit, token });
  const db = openHistoryStore(join(dir, `d${stores.length}.sqlite`));
  stores.push(db);
  for (const symbol of seed) {
    db.write(seriesKey(symbol, '1D'), STORED.map(date => ({ time: wallTime(date), ...price })), wallTime(STORED[0]),
      wallTime('2026-12-01'), { date: '2026-11-30', complete: true });
  }
  const pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, store: db, liveIntervalMs: 0, ...options });
  const bars = symbol => db.head(seriesKey(symbol, '1D'), 100).bars;
  const untouched = symbol => {
    assert.equal(bars(symbol).length, STORED.length);
    assert.equal(db.info(seriesKey(symbol, '1D')).session, '2026-11-30');
    assert.equal(db.revision(seriesKey(symbol, '1D')), 0);
  };
  return { pilot, clock, alpaca, db, bars, untouched };
}

const successful = { status: 'successful' };
const fallback = reason => ({ status: 'pending', reason, fallback: true });

describe('warehouse daily batches', () => {
  it('renews several stale symbols with one page and skips them afterwards', async () => {
    const { pilot, alpaca, bars } = setup();
    assert.deepEqual(await pilot.warehouseDaily(SYMBOLS, { session: SESSION }),
      { session: SESSION, pages: 1, symbols: { AAPL: successful, MSFT: successful, NVDA: successful } });
    for (const symbol of SYMBOLS) {
      assert.equal(bars(symbol).length, 7);
      assert.equal(bars(symbol).at(-1).time, wallTime(SESSION));
    }
    const again = await pilot.warehouseDaily(SYMBOLS);
    assert.equal(again.pages, 0);
    assert.deepEqual(Object.values(again.symbols), SYMBOLS.map(() => ({ status: 'current' })));
    assert.equal(alpaca.calls.length, 1);
    assert.equal(pilot.stats().alpaca.warehouse.pagesLastMinute, 1);
  });

  it('applies a corrected volume and advances the revision', async () => {
    const { pilot, db, bars } = setup({
      edit: (symbol, date, bar) => symbol === 'AAPL' && date === '2026-11-30' ? { ...bar, v: 2 } : bar,
    });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.deepEqual(result.symbols.AAPL, successful);
    assert.equal(bars('AAPL').find(bar => bar.time === wallTime('2026-11-30')).volume, 2);
    assert.equal(db.revision(seriesKey('AAPL', '1D')), 1);
    assert.equal(db.revision(seriesKey('MSFT', '1D')), 0);
  });

  it('follows tiny pages to the end', async () => {
    const { pilot, bars } = setup({ pageSize: 2 });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.equal(result.pages, 11);
    assert.deepEqual(Object.values(result.symbols), SYMBOLS.map(() => successful));
    assert.equal(bars('NVDA').length, 7);
  });

  it('writes nothing when the page budget runs out', async () => {
    const { pilot, untouched } = setup({ pageSize: 2, maxWarehousePagesPerMinute: 2 });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.equal(result.pages, 2);
    assert.ok(result.retryAfterMs > 0);
    assert.deepEqual(Object.values(result.symbols), SYMBOLS.map(() => ({ status: 'pending', reason: 'deferred' })));
    SYMBOLS.forEach(untouched);
  });

  it('reports a rate limit without fallback, writes or credentials', async () => {
    let calls = 0;
    const { pilot, untouched } = setup({
      headers: { 'APCA-API-SECRET-KEY': 'test-secret' },
      fetch: async () => { calls++; return { ok: false, status: 429 }; },
      log: () => {},
    });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.equal(calls, 1);
    assert.ok(result.retryAfterMs >= 60_000);
    assert.deepEqual(Object.values(result.symbols), SYMBOLS.map(() => ({ status: 'pending', reason: 'rate-limited' })));
    assert.doesNotMatch(JSON.stringify(result), /test-secret/);
    SYMBOLS.forEach(untouched);
  });

  it('honors an HTTP date on a batch rate limit', async () => {
    const until = new Date(Date.now() + 240_000).toUTCString();
    const { pilot } = setup({ fetch: async () => ({ ok: false, status: 429, headers: new Headers({ 'Retry-After': until }) }) });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.ok(result.retryAfterMs >= Date.parse(until) - Date.now() && result.retryAfterMs <= 240_000);
    assert.equal(result.symbols.AAPL.reason, 'rate-limited');
  });

  it('keeps a series whose prices changed for an individual load', async () => {
    const { pilot, untouched } = setup({
      edit: (symbol, date, bar) => symbol === 'AAPL' ? { o: 5, h: 5.5, l: 4.5, c: 5, v: 2 } : bar,
    });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.deepEqual(result.symbols, { AAPL: fallback('conflict'), MSFT: successful, NVDA: successful });
    untouched('AAPL');
  });

  it('does not advance a symbol without the session bar', async () => {
    const { pilot, untouched } = setup({ edit: (symbol, date, bar) => symbol === 'MSFT' && date === SESSION ? null : bar });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.deepEqual(result.symbols, { AAPL: successful, MSFT: fallback('incomplete'), NVDA: successful });
    untouched('MSFT');
  });

  it('does not renew any series from a malformed terminal token', async () => {
    for (const token of [false, '', '  ']) {
      const { pilot, untouched } = setup({ token });
      const result = await pilot.warehouseDaily(SYMBOLS);
      for (const symbol of SYMBOLS) {
        assert.equal(result.symbols[symbol].status, 'pending');
        untouched(symbol);
      }
    }
  });

  it('writes nothing from a batch whose pages do not end', async () => {
    const { pilot, untouched } = setup({ token: 'again', log: () => {} });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.ok(result.pages > 0);
    for (const symbol of SYMBOLS) {
      assert.equal(result.symbols[symbol].status, 'pending');
      assert.equal(result.symbols[symbol].fallback, true);
      untouched(symbol);
    }
  });

  it('rejects and writes nothing when cancelled', async () => {
    const { pilot, alpaca, untouched } = setup();
    alpaca.hold();
    const cancel = new AbortController();
    const job = assert.rejects(pilot.warehouseDaily(SYMBOLS, { signal: cancel.signal }), /stop/);
    await tick();
    cancel.abort(new Error('stop'));
    await job;
    SYMBOLS.forEach(untouched);
    assert.equal(pilot.stats().alpaca.running, 0);
  });

  it('leaves a series with a chart load in flight', async () => {
    const { pilot, alpaca } = setup();
    const release = alpaca.hold();
    const chart = pilot.range('AAPL', '1D', { before: wallTime('2027-01-01'), bars: 6 });
    await tick();
    const result = await pilot.warehouseDaily(['AAPL']);
    assert.deepEqual(result, { session: SESSION, pages: 0, symbols: { AAPL: { status: 'pending', reason: 'busy' } } });
    release();
    await chart;
  });

  it('writes nothing when a new session closes during the fetch', async () => {
    const { pilot, alpaca, clock, untouched } = setup();
    const release = alpaca.hold();
    const job = pilot.warehouseDaily(SYMBOLS);
    await tick();
    clock.t = newYorkInstant('2026-12-03', 21 * 60);
    release();
    assert.deepEqual(Object.values((await job).symbols), SYMBOLS.map(() => ({ status: 'pending', reason: 'session-changed' })));
    SYMBOLS.forEach(untouched);
  });

  it('sends new series to individual loads and refuses mixed or outdated requests', async () => {
    const { pilot, alpaca } = setup({ seed: [] });
    const result = await pilot.warehouseDaily(SYMBOLS);
    assert.deepEqual(result, { session: SESSION, pages: 0, symbols: Object.fromEntries(SYMBOLS.map(s => [s, fallback('unanchored')])) });
    await assert.rejects(pilot.warehouseDaily(['AAPL', 'BTC/USD']), /one market/);
    await assert.rejects(pilot.warehouseDaily(['AAPL'], { session: '2026-12-01' }), /latest closed/);
    await assert.rejects(pilot.warehouseDaily([]), /batch size/);
    assert.equal(alpaca.calls.length, 0);
  });
});
