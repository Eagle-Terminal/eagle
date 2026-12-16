import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createEagleEngine, dailyCalendar } from './index.mjs';
import { createDailySync } from './marketData/dailySync.mjs';
import { openHistoryStore } from '../historyStore.mjs';
import { seriesKey } from '../historyPilot.mjs';
import { dailyBatches } from '../../test/dailyBatches.mjs';
import { wallTime, et } from '../../test/dailyAlpaca.mjs';

const key = seriesKey('AAPL', '1D');
const initial = Date.parse('2026-12-15T02:00:00Z');
const DAY = 86400_000;
function setup(t, symbols = ['AAPL'], options = {}) {
  const store = openHistoryStore(':memory:');
  const provider = dailyBatches(options);
  const clock = { value: initial };
  const engine = createEagleEngine({ store, dailySync: true, symbols, fetch: provider.fetch, headers: {},
    now: () => clock.value, initialBars: { '1D': 10 } });
  t.after(async () => { await engine.stop(); store.close(); });
  return { ...engine.marketData, engine, clock, store, calls: provider.calls };
}

it('keeps interactive history opt-in compatible and requires a store when scheduling', async () => {
  const engine = createEagleEngine({ headers: {} });
  engine.start();
  assert.equal(engine.marketData.daily, undefined);
  await engine.stop();
  assert.throws(() => createEagleEngine({ dailySync: true }), /HISTORY_DB/);
  assert.throws(() => dailyCalendar(['unknown']), /Unsupported/);
});

it('uses the NYSE early close, holiday and UTC day independently', () => {
  const calendar = dailyCalendar(['AAPL', 'BTC/USD']);
  const before = calendar(et('2026-12-24', '17:29'));
  assert.equal(before[0].date, '2026-12-23');
  assert.equal(before[0].nextChange, et('2026-12-24', '17:30'));
  assert.equal(calendar(before[0].nextChange)[0].date, '2026-12-24');
  const weekend = calendar(Date.parse('2026-12-27T00:05:00Z'));
  assert.deepEqual(weekend.map(s => s.date), ['2026-12-24', '2026-12-26']);
  assert.equal(weekend[1].nextChange, Date.parse('2026-12-28T00:05:00Z'));
});

it('combines symbols, follows pagination, separates crypto and makes no redundant call', async t => {
  const { engine, daily, history, calls, store } = setup(t, ['AAPL','AAPL','MSFT','BTC/USD'], { pageSize: 200 });
  engine.start();
  const first = daily.run();
  assert.equal(daily.run(), first);
  const result = await first;
  assert.equal(result.pending, 0);
  assert.equal(result.updated, 3);
  assert.equal(result.pages, 5);
  assert.equal(calls[0].searchParams.get('symbols'), 'AAPL,MSFT');
  assert.equal(calls[0].searchParams.get('feed'), 'sip');
  assert.equal(calls[0].searchParams.get('adjustment'), 'split');
  assert.equal(calls[1].searchParams.get('page_token'), '200');
  assert.equal(calls.at(-1).searchParams.get('symbols'), 'BTC/USD');
  assert(!calls.at(-1).searchParams.has('feed'));
  assert.equal(history.stats().alpaca.pagesByPriority.background.pages, 5);
  assert.equal(store.info(key).session, '2026-12-14');
  assert.equal(history.storedBars('BTC/USD')[0].bars, 365);
  const chart = await history.get('AAPL', '1D');
  assert.equal(chart.entry.pages, 0);
  const again = await daily.run();
  assert.equal(again.current, 3);
  assert.equal(again.pages, 0);
  assert.equal(calls.length, 5);
});

it('keeps existing charts, appends the new day once and corrects volume in the overlap', async t => {
  const options = {};
  const { daily, history, calls, store, clock } = setup(t, ['AAPL'], options);
  await daily.run();
  const n = history.storedBars('AAPL')[0].bars;
  await history.get('AAPL','1D');
  options.include = (_, date, bar) => { if (date === '2026-12-14') bar.v = 8; };
  clock.value += DAY;
  const result = await daily.run();
  assert.equal(result.rows, 6);
  assert.equal(calls[1].searchParams.get('start'), '2026-12-08T05:00:00.000Z');
  assert.equal(store.revision(key), 0);
  assert.equal(history.storedBars('AAPL')[0].bars, n + 1);
  assert.equal(store.head(key, 2).bars[0].volume, 8);
  assert.equal((await history.get('AAPL','1D')).entry.session, '2026-12-15');
  assert.equal(calls.length, 2);
});

it('keeps the previous history on a failed second page and retries only missing symbols', async t => {
  const options = {};
  const { daily, clock, calls, store } = setup(t, ['AAPL','MSFT'], options);
  await daily.run();
  const old = store.head(key, 5);
  clock.value += DAY;
  options.pageSize = 7;
  options.before = ({ offset }) => offset ? { ok: false, status: 503 } : undefined;
  assert.equal((await daily.run()).pending, 2);
  assert.deepEqual(store.head(key, 5), old);
  options.before = undefined;
  options.include = (symbol, date) => symbol !== 'AAPL' || date !== '2026-12-15';
  const result = await daily.run();
  assert.equal(result.pending, 1);
  assert.equal(result.updated, 1);
  assert.deepEqual(store.head(key, 5), old);
  options.include = undefined;
  assert.equal((await daily.run()).updated, 1);
  assert.equal(calls.at(-1).searchParams.get('symbols'), 'AAPL');
});

it('revalidates splits and replaces bar data only once the full previous span can be recovered', async t => {
  const options = {};
  const { daily, clock, store, history } = setup(t, ['AAPL'], options);
  await daily.run();
  await history.range('AAPL', '1D', { before: wallTime('2026-12-15'), bars: 320 });
  const old = store.head(key, 320);
  assert.equal(old.bars.length, 320);
  clock.value += DAY;
  options.include = (_, date, bar) => {
    if (date === '2025-11-07') return false;
    bar.c = 10;
  };
  assert.equal((await daily.run()).pending, 1);
  assert.deepEqual(store.head(key, 320), old);
  assert.equal(store.revision(key), 0);
  options.include = (_, date, bar) => { bar.c = 10; };
  const result = await daily.run();
  assert.equal(result.replaced, 1);
  assert.equal(store.revision(key), 1);
  const full = store.head(key, 500);
  assert.equal(full.bars.length, 321);
  assert(full.bars.every(b => b.close === 10));
});

it('rejects invalid bars and keeps a chart update that won the race', async t => {
  const options = { include: (_, date, bar) => { bar.h = 1; } };
  const { store, daily } = setup(t, ['AAPL'], options);
  assert.equal((await daily.run()).pending, 1);
  assert.equal(store.head(key, 1), undefined);
  options.include = undefined;
  options.before = () => {
    const time = wallTime('2026-12-14');
    store.write(key, [{ time, open: 1, high: 1, low: 1, close: 1, volume: 1 }], time, time + 86400,
      { date: '2026-12-14', complete: true });
  };
  const result = await daily.run();
  assert.equal(result.issues[0].reason, 'busy');
  assert.equal(store.head(key, 1).bars[0].close, 1);
});

it('stops on provider denial and honors rate limits without busy polling', async t => {
  for (const status of [402, 429]) {
    const { daily, calls } = setup(t, ['AAPL', 'BTC/USD'], {
      before: () => ({ ok: false, status, headers: new Headers(status === 429 ? { 'retry-after': '1800' } : {}) }),
    });
    const result = await daily.run();
    assert.equal(result.pending, 2);
    assert.equal(calls.length, 1);
    assert.equal(daily.stats().nextRun, status === 429 ? '2026-12-15T02:30:00.000Z' : '2026-12-16T00:05:00.000Z');
  }
});

it('schedules exactly one timer and stops cleanly during a page request', async () => {
  let timer, time = initial;
  const waiting = Promise.withResolvers();
  let block = false;
  const sync = createDailySync({
    now: () => time, calendar: dailyCalendar(['AAPL']),
    repository: { plan: symbol => ({ symbol, from: 0 }), commit: () => ({ state: 'updated', rows: 1 }) },
    source: async ({ signal }) => {
      if (!block) return new Map();
      waiting.resolve();
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    },
    schedule: (fn, delay) => { assert(!timer); timer = { fn, delay }; return timer; },
    unschedule: value => { if (value === timer) timer = undefined; },
  });
  sync.start();
  sync.start();
  await sync.run();
  assert.equal(time + timer.delay, et('2026-12-15', '20:30'));
  time += timer.delay;
  block = true;
  const fn = timer.fn;
  timer = undefined;
  fn();
  await waiting.promise;
  await sync.stop();
  assert.equal(sync.stats().running, false);
  assert.equal(timer, undefined);
});

it('distinguishes a short IPO from invalid bars without poisoning the rest of the batch', async t => {
  const { daily, history } = setup(t, ['SPCX','MSFT','AAPL'], {
    include(symbol, date, bar) {
      if (symbol === 'SPCX') return date >= '2026-06-12';
      if (symbol === 'MSFT') bar.v = -1;
    },
  });
  const result = await daily.run();
  assert.equal(result.markets.us.short, 1);
  assert.equal(result.updated, 2);
  assert.deepEqual(result.issues, [{ symbol: 'MSFT', reason: 'invalid' }]);
  assert.equal(history.storedBars('MSFT').length, 0);
  const retry = await daily.run();
  assert.equal(retry.markets.us.short, 1);
  assert.equal(retry.current, 2);
});

it('bounds retries for an unavailable symbol and does not mark its session complete', async t => {
  const { daily, clock, store } = setup(t, ['AAPL'], { include: () => false });
  for (const delay of [15, 30]) {
    assert.equal((await daily.run()).pending, 1);
    clock.value += delay * 60000;
    assert.equal(Date.parse(daily.stats().nextRun), clock.value);
  }
  assert.equal((await daily.run()).pending, 1);
  assert.equal(Date.parse(daily.stats().nextRun), et('2026-12-15', '20:30'));
  assert.equal(store.head(key, 1), undefined);
});

it('does not silently replace unverified prices or lose an existing series on a SQLite rollback', t => {
  const { store } = setup(t);
  const time = wallTime('2026-12-14');
  const bar = { time, open: 1, high: 1, low: 1, close: 1, volume: 1 };
  const session = { date: '2026-12-14', complete: true };
  store.write(key, [bar], time, time + 86400, session);
  assert.throws(() => store.write(key, [{ ...bar, close: null }], time, time + 86400, session, { replace: true }));
  assert.equal(store.revision(key), 0);
  assert.deepEqual({ ...store.head(key, 1).bars[0] }, bar);
});

it('remembers the queried window of an IPO after an adjustment, even if its first bar is newer', async t => {
  const options = { include: (_, date) => date >= '2026-07-01' };
  const { daily, clock } = setup(t, ['SPCX'], options);
  assert.equal((await daily.run()).markets.us.short, 1);
  clock.value += DAY;
  options.include = (_, date, bar) => { bar.c = 9; return date >= '2026-07-01'; };
  assert.equal((await daily.run()).replaced, 1);
  const same = await daily.run();
  assert.equal(same.pages, 0);
  assert.equal(same.markets.us.short, 1);
});
