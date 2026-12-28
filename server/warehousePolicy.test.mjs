import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistoryPilot, newYorkInstant, seriesKey } from './historyPilot.mjs';
import { openHistoryStore } from './historyStore.mjs';
import policy, {
  estimatePlan, evaluateTask, floorStart, latestSession, missingRanges, nyClose, planTasks, resolveInstrument,
} from './warehousePolicy.mjs';

const DAY = 86_400;
const at = date => Date.parse(date + 'T00:00:00Z') / 1000;
// Monday before the New York post-market ends: the latest stock session is Friday 2026-11-27 (early close).
const now = Date.parse('2026-11-30T12:00:00Z');
const bars = (count, end) => Array.from({ length: count }, (_, i) =>
  ({ time: end - (count - i) * DAY, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
const withStore = async work => {
  const store = openHistoryStore(':memory:');
  try { await work(store); } finally { store.close(); }
};
const taskOf = (phase, symbol = 'AAPL', interval = '1D', mode = 'initial') =>
  [...planTasks({ now, mode, symbols: [symbol] })].find(task => task.phase === phase && task.interval === interval);
// Only the read methods exist, so any write by the planner fails.
const readOnly = store => ({ spans: store.spans, head: store.head, info: store.info, edge: store.edge });

test('priority groups and lazy tasks follow the policy', () => {
  assert.deepEqual(['A', 'B', 'C'].map(group => new Set(policy.groups[group]).size), [48, 15, 3]);
  const symbols = ['A', 'BTCUSD', 'BTC/USD', 'AAPL'];
  const initial = [...planTasks({ now, symbols })];
  assert.equal(initial.length, 24);
  assert.equal(new Set(initial.map(task => task.id)).size, initial.length);
  assert.deepEqual([...new Set(initial.map(task => task.phase))], ['daily-close', 'daily-depth', 'intraday', 'daily-full', 'validate']);
  assert.deepEqual(initial.slice(0, 3).map(task => task.symbol), ['AAPL', 'BTC/USD', 'A']);
  assert.ok(initial.every(task => task.symbol !== 'A' || task.interval === '1D'));
  const recurring = [...planTasks({ now, symbols, mode: 'recurring' })];
  assert.equal(recurring.length, 18);
  assert.deepEqual([...new Set(recurring.map(task => task.phase))], ['daily-close', 'intraday', 'validate-recent']);
  assert.deepEqual([...planTasks({ now, symbols })], initial);
  assert.ok([...planTasks({ now, symbols, markets: ['crypto'] })].every(task => task.symbol === 'BTC/USD'));
  assert.equal(planTasks({ now }).next().value.group, 'A');
});

test('instruments resolve to one price key or are rejected', () => {
  assert.equal(resolveInstrument('BTCUSD').key('1D'), seriesKey('BTC/USD', '1D'));
  assert.equal(resolveInstrument('BF-B').symbol, 'BF.B');
  for (const [symbol, name, expected] of [['AVAUSD', 'Avalanche', 'AVAX/USD'], ['AAVUSD', 'AAVE', 'AAVE/USD'], ['LNKUSD', 'CHAINLINK', 'LINK/USD']]) {
    assert.equal(resolveInstrument({ symbol, name, assetClass: 'crypto' }).symbol, expected);
    assert.throws(() => resolveInstrument(symbol));
    assert.throws(() => resolveInstrument({ symbol, name: 'Other', assetClass: 'crypto' }));
    assert.throws(() => resolveInstrument({ symbol, name, assetClass: 'equity' }));
  }
  for (const symbol of ['ZS', 'HG', 'CL']) {
    for (const source of ['SCREENER', 'sectors', 'spreadsheet']) assert.throws(() => resolveInstrument({ symbol, source }), /future/);
    assert.throws(() => resolveInstrument({ symbol, assetClass: 'future' }));
    assert.equal(resolveInstrument(symbol).market, 'stock');
  }
  for (const [symbol, name] of [['ZS', 'Soybeans'], ['HG', 'Copper'], ['CL', 'WTI'], ['CL', 'Crude Oil']]) {
    assert.throws(() => resolveInstrument({ symbol, name }), /future/);
  }
  assert.equal(resolveInstrument({ symbol: 'CL', name: 'Colgate-Palmolive', provider: 'Alpaca', exchange: 'US' }).symbol, 'CL');
  for (const symbol of ['SPY', 'QQQ', 'IBIT']) {
    assert.equal(resolveInstrument({ symbol, assetClass: 'ETF' }).group, 'C');
    assert.throws(() => resolveInstrument({ symbol, assetClass: 'stock' }), /asset class/);
  }
  assert.throws(() => resolveInstrument({ symbol: 'AAPL', assetClass: 'etf' }), /asset class/);
  assert.equal(resolveInstrument({ symbol: 'BTCUSD', market: 'crypto', provider: 'alpaca' }).symbol, 'BTC/USD');
  for (const wrong of [{ market: 'us' }, { provider: 'massive' }, { exchange: 'coinbase' }]) {
    assert.throws(() => resolveInstrument({ symbol: 'BTCUSD', ...wrong }), /Unsupported/);
  }
  for (const wrong of [{ provider: 'massive' }, { exchange: 'NYSE' }]) {
    assert.throws(() => resolveInstrument({ symbol: 'AAPL', ...wrong }), /Unsupported/);
  }
  for (const wrong of [{ market: 'brazil' }, { currency: 'EUR' }, { exchange: 'CME' }, { contract: 'F27' }, { expiry: '2027-01' },
    { adjustment: 'raw' }, { feed: 'iex' }, { source: 'unknown' }, { assetClass: 'crypto' }]) {
    assert.throws(() => resolveInstrument({ symbol: 'AAPL', ...wrong }), /Unsupported/);
  }
});

test('the calendar knows holidays, early closes and UTC weekends, and rejects unknown dates', () => {
  assert.equal(nyClose('2025-01-09'), null);
  assert.equal(nyClose('2025-07-03'), 780);
  assert.equal(nyClose('2025-07-07'), 960);
  assert.equal(nyClose('2026-12-25'), null);
  assert.equal(nyClose('2026-12-24'), 780);
  assert.throws(() => nyClose('2024-12-31'), /does not cover/);
  assert.throws(() => nyClose('2028-01-03'), /does not cover/);
  assert.deepEqual(latestSession(false, now), { date: '2026-11-27', start: at('2026-11-27'), end: at('2026-11-27') + 17 * 3600, top: at('2026-11-28') });
  assert.equal(latestSession(true, now).date, '2026-11-29'); // Sunday.
  assert.equal(floorStart(false, '2026-11-27', 2), at('2026-11-25')); // Thanksgiving is skipped.
  assert.equal(floorStart(true, '2026-11-29', 2), at('2026-11-28'));
});

test('missing ranges subtract half-open spans', () => {
  const target = { start: 10, end: 50 };
  assert.deepEqual(missingRanges(target, []), [target]);
  assert.deepEqual(missingRanges(target, [{ start: 0, end: 15 }, { start: 20, end: 30 }, { start: 45, end: 90 }]),
    [{ start: 15, end: 20 }, { start: 30, end: 45 }]);
  assert.deepEqual(missingRanges(target, [{ start: 0, end: 50 }]), []);
});

test('an empty store asks for the latest bar, the depth and the intraday floor', () => withStore(store => {
  const top = at('2026-11-28');
  assert.deepEqual(evaluateTask(taskOf('daily-close'), store).block.options, { before: top, bars: 1, background: true });
  // The depth task ends at 1,600 bars but asks for a full block, which costs the same page.
  assert.deepEqual(evaluateTask(taskOf('daily-depth'), store).block.options, { before: top, bars: 5000, background: true });
  assert.equal(evaluateTask(taskOf('daily-depth'), store).estimatedBars, 1600);
  assert.deepEqual(evaluateTask(taskOf('intraday', 'AAPL', '1m'), store).block.options,
    { before: top, after: at('2026-11-25') + 4 * 3600 - 1, bars: 1920, background: true });
  const full = evaluateTask(taskOf('daily-full'), store);
  assert.ok(full.block.options.bars <= 5000 && full.block.options.after === undefined);
  assert.equal(evaluateTask(taskOf('validate'), store).done, false);
  assert.ok(evaluateTask(taskOf('intraday', 'AAPL', '30m'), store).block.options.bars <= 5000);
}));

test('a partially current store asks only for its gaps', () => withStore(store => {
  const key = seriesKey('AAPL', '1D'), start = at('2026-01-05'), end = at('2026-11-25');
  store.write(key, bars(10, end), start, end, { date: '2026-11-24', complete: true });
  const close = taskOf('daily-close');
  assert.deepEqual(evaluateTask(close, store).block.options, { before: at('2026-11-28'), after: start - 1, bars: 3, background: true });
  assert.deepEqual(evaluateTask(taskOf('daily-depth'), store).block.options, { before: start, bars: 5000, background: true });
  assert.equal(evaluateTask(taskOf('daily-depth'), store).estimatedBars, 1590);
  store.write(key, [], end, at('2026-11-28'), { date: '2026-11-27', complete: true });
  assert.equal(evaluateTask(close, store).done, true);
  const validate = taskOf('validate-recent', 'AAPL', '1D', 'recurring');
  assert.equal(evaluateTask(validate, store).done, false); // Covered, but without the session's close.
  store.write(key, bars(1, at('2026-11-28')), end, at('2026-11-28'), { date: '2026-11-27', complete: false });
  assert.equal(evaluateTask(validate, store).done, false);
  store.write(key, [], end, at('2026-11-28'), { date: '2026-11-27', complete: true });
  assert.equal(evaluateTask(validate, store).done, true);
  assert.equal(evaluateTask(taskOf('daily-full'), store).block.options.before, start);
}));

test('enough stored bars meet the daily depth above the history floor', () => withStore(store => {
  const end = at('2026-11-28');
  store.write(seriesKey('AAPL', '1D'), bars(1600, end), 1, end);
  assert.equal(evaluateTask(taskOf('daily-depth'), store).done, true);
  assert.equal(evaluateTask(taskOf('daily-full'), store).done, false);
}));

test('only a valid terminal page certifies a short listing through all four daily phases', () => withStore(async store => {
  const key = seriesKey('AAPL', '1D');
  const last = { t: '2026-11-27T05:00:00Z', o: 10, h: 11, l: 9, c: 10, v: 1 };
  const bars = { AAPL: [last] };
  let page;
  const pilot = createHistoryPilot({ headers: {}, store, now: () => now, fetch: async () => Response.json(page) });
  const load = () => pilot.range('AAPL', '1D', { before: at('2026-11-28'), bars: 1600, warehouse: true });
  const done = () => ['daily-close', 'daily-depth', 'daily-full', 'validate'].map(phase => evaluateTask(taskOf(phase), store).done);
  for (page of [false, true, 0, '', '  ', [], {}, undefined].map(next_page_token => ({ bars, next_page_token })).concat([
    { bars: { MSFT: [last] }, next_page_token: null }, { bars: { AAPL: null }, next_page_token: null },
    { bars: { AAPL: [{ ...last, t: '2026-11-27T15:00:00Z' }] }, next_page_token: null },
  ])) {
    await assert.rejects(load(), /Invalid chart history/);
    assert.deepEqual(store.spans(key), []);
    assert.deepEqual(done(), [false, false, false, false]);
  }
  page = { bars, next_page_token: null };
  await load();
  assert.deepEqual(done(), [true, true, true, true]);
  pilot.close();
}));

test('cyclic pagination cannot certify a partial daily history', () => withStore(async store => {
  let count = 0;
  const pilot = createHistoryPilot({ headers: {}, store, now: () => now, fetch: async () => {
    const day = [27, 25, 24, 23][count];
    return Response.json({ bars: { AAPL: [{ t: '2026-11-' + day + 'T05:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 1 }] },
      next_page_token: ['a', 'b', 'a', null][count++] });
  } });
  await assert.rejects(pilot.range('AAPL', '1D', { before: at('2026-11-28'), bars: 1600, warehouse: true }), /page limit/);
  assert.equal(count, 3);
  assert.deepEqual(store.spans(seriesKey('AAPL', '1D')), []);
  pilot.close();
}));

test('a short history that reached the floor is deep enough', () => withStore(store => {
  const end = at('2026-11-28');
  store.write(seriesKey('AAPL', '1D'), bars(3, end), 0, end);
  assert.equal(evaluateTask(taskOf('daily-depth'), store).done, true);
  assert.equal(evaluateTask(taskOf('daily-full'), store).done, true);
}));

test('an empty stretch ending at the intraday floor is requested from just under it', () => withStore(store => {
  const floor = at('2026-11-25') + 4 * 3600;
  store.write(seriesKey('AAPL', '1m'), [], floor - DAY, floor);
  assert.equal(evaluateTask(taskOf('intraday', 'AAPL', '1m'), store).block.options.after, floor - 2);
}));

test('the overlap below the floor asks for the newest stored bars, and closed holes need no request', () => withStore(store => {
  const key = seriesKey('AAPL', '1m'), end = at('2026-11-25'), top = at('2026-11-28');
  const task = taskOf('intraday', 'AAPL', '1m');
  const minutes = Array.from({ length: 8 }, (_, i) => ({ time: end - 4 * 3600 - (8 - i) * 60, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
  store.write(key, minutes, end - DAY, end);
  assert.equal(evaluateTask(task, store).block.options.after, minutes[3].time - 1);
  // Wednesday to midnight, the holiday and Friday's pre-dawn are closed.
  store.write(key, [], end, end + DAY);
  store.write(key, [], at('2026-11-27') + 4 * 3600, top);
  assert.equal(evaluateTask(task, store).done, true);
}));

test('an intraday window starts at the open of its oldest session, overnight included', () => withStore(store => {
  const start = (instant, base, sessions, symbol = 'AAPL', using = store) => {
    const market = symbol.includes('/') ? 'crypto' : 'stock';
    const reduced = { ...policy, intraday: { ...policy.intraday, [market]: { ...policy.intraday[market], [base]: sessions } } };
    const task = [...planTasks({ now: newYorkInstant(instant, 21 * 60), symbols: [symbol], policy: reduced, availableAfterMinutes: 30 })]
      .find(item => item.phase === 'intraday' && item.interval === base);
    const need = evaluateTask(task, using, reduced);
    assert.equal(need.block.options.after, need.missing[0].start - 1);
    assert.deepEqual(evaluateTask({ ...task, phase: 'validate' }, using, reduced).missing, need.missing, 'the validation wants the same');
    return [new Date(need.missing[0].start * 1000).toISOString().slice(0, 16), need.estimatedBars * parseInt(base, 10)];
  };
  for (const base of ['1m', '5m', '30m']) {
    assert.deepEqual(start('2026-12-29', base, 2), ['2026-12-27T21:00', 2760], 'Sunday night');
    assert.deepEqual(start('2026-12-28', base, 2), ['2026-12-23T21:00', 2760], 'an early close, the holiday and the weekend between');
    assert.deepEqual(start('2026-12-28', base, 1), ['2026-12-27T21:00', 1380]);
    assert.deepEqual(start('2026-12-08', base, 2), ['2026-12-06T21:00', 2760], 'the first overnight session');
    assert.deepEqual(start('2026-12-08', base, 3), ['2026-12-04T04:00', 3720], 'a window that starts before them');
    assert.deepEqual(start('2026-12-04', base, 2), ['2026-12-03T04:00', 1920]);
    assert.deepEqual(start('2026-12-28', base, 2, 'BTC/USD'), ['2026-12-27T00:00', 2880], 'UTC days');
  }
  // A listing inside the window: nothing before it is stored, so nothing before it is wanted.
  const listed = date => ({ ...store, floor: () => at(date) });
  assert.equal(start('2026-12-29', '5m', 5, 'AAPL', listed('2026-12-28'))[0], '2026-12-28T00:00');
  assert.equal(start('2026-12-08', '5m', 5, 'AAPL', listed('2026-12-04'))[0], '2026-12-04T04:00');
}));

test('a dense two-session gap takes one pilot request and none afterwards', () => withStore(async store => {
  const instant = Date.parse('2026-12-23T02:00:00Z'); // December 22, 21:00 in New York.
  const minutes = ['2026-12-21', '2026-12-22'].flatMap(date =>
    Array.from({ length: 960 }, (_, i) => newYorkInstant(date, 240 + i)));
  let calls = 0;
  const fetch = async url => {
    calls++;
    const p = url.searchParams;
    const found = minutes.filter(t => t >= Date.parse(p.get('start')) && t <= Date.parse(p.get('end'))).reverse();
    const limit = Number(p.get('limit'));
    const page = found.slice(0, limit).map(t => ({ t: new Date(t).toISOString(), o: 1, h: 1, l: 1, c: 1, v: 1 }));
    return { ok: true, json: async () => ({ bars: { CVX: page }, next_page_token: found.length > limit ? 'more' : null }) };
  };
  const pilot = createHistoryPilot({ headers: {}, fetch, now: () => instant, store });
  const task = [...planTasks({ now: instant, symbols: ['CVX'] })].find(item => item.phase === 'intraday' && item.interval === '1m');
  const { block } = evaluateTask(task, store);
  await pilot.range(block.symbol, block.interval, block.options);
  assert.equal(evaluateTask(task, store).done, true);
  await pilot.range(block.symbol, block.interval, block.options);
  assert.equal(calls, 1);
  assert.equal(evaluateTask({ ...task, phase: 'validate' }, store).done, true);
  pilot.close();
}));

test('invalid dates, counts, markets, policies and tasks are rejected', () => withStore(async store => {
  assert.throws(() => nyClose('2026-02-30'), /Invalid date/);
  assert.throws(() => floorStart(true, '2026-13-01', 1), /Invalid date/);
  for (const count of [0, -1, 1.5, Infinity]) assert.throws(() => floorStart(true, '2026-11-29', count), /Invalid session count/);
  assert.throws(() => planTasks({ now, markets: ['brazil'] }).next(), /Unknown market/);
  for (const wrong of [{ version: 'a|b' }, { dailyDepth: Infinity }, { intraday: { stock: { '2m': 1 }, crypto: {} } },
    { intraday: { stock: {} } }, { groups: { A: ['AAPL'], B: ['AAPL'] } }]) {
    assert.throws(() => planTasks({ now, policy: { ...policy, ...wrong } }).next(), /Invalid warehouse policy/);
  }
  assert.throws(() => evaluateTask({ ...taskOf('daily-close'), market: 'crypto' }, store), /Invalid warehouse task/);
  await assert.rejects(estimatePlan(store, { now, maxTasks: 0 }), /Invalid estimate limits/);
}));

test('the pilot availability margin moves the planned session', () => {
  const evening = Date.parse('2026-12-23T01:45:00Z'); // December 22, 20:45 in New York.
  const session = availableAfterMinutes => planTasks({ now: evening, symbols: ['AAPL'], availableAfterMinutes }).next().value.session;
  assert.equal(session(), '2026-12-22');
  assert.equal(session(60), '2026-12-21');
  assert.equal(latestSession(false, evening, 60).date, '2026-12-21');
});

test('a dry run only reads, pages its tasks and repeats identically', () => withStore(async store => {
  const options = { now, symbols: ['AAPL', 'BTCUSD', 'A'], maxTasks: 10, yieldEvery: 3 };
  const first = await estimatePlan(readOnly(store), options);
  assert.deepEqual(await estimatePlan(readOnly(store), options), first);
  assert.equal(first.tasks, 10);
  assert.equal(first.truncated, true);
  assert.equal(first.nextOffset, 10);
  assert.ok(first.blocks > 0 && first.maxPages >= first.minPages);
  const rest = await estimatePlan(readOnly(store), { ...options, offset: 10, maxTasks: 100 });
  assert.equal(rest.tasks, 14);
  assert.equal(rest.truncated, false);
  assert.equal(store.stats().writes, 0);
}));
