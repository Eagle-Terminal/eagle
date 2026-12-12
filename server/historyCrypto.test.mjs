// Crypto pairs on the history service: Alpaca's crypto bars, the UTC day as the session (weekends included), their own
// series keys, and the session in progress rolling over at midnight UTC.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { CRYPTO_AVAILABLE_MINUTES, closedCryptoDay, createHistoryPilot, seriesKey } from './historyPilot.mjs';
import { historyLiveResponse, historyResponse, noticeResponse } from './historyRoute.mjs';
import { openHistoryStore } from './historyStore.mjs';
import { alpacaMarket } from '../test/alpacaMarket.mjs';

const MINUTE = 60_000;
const utc = text => Date.parse(text.replace(' ', 'T') + ':00Z');
const chart = text => utc(text) / 1000; // A crypto chart time is the UTC instant in seconds.
const dir = mkdtempSync(join(tmpdir(), 'eagle-crypto-'));
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold a file a moment longer. */ } });
let files = 0;

function pilotAt(at, { store = false, market = {} } = {}) {
  const clock = { t: at };
  const alpaca = alpacaMarket({ clock, zeroVolume: ['XTZ/USD'], ...market });
  const db = store ? openHistoryStore(join(dir, `crypto-${files++}.sqlite`)) : undefined;
  const pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, liveIntervalMs: 0, store: db });
  return { pilot, clock, alpaca, db };
}
const bars = entry => JSON.parse(entry.json).bars;

describe('crypto pairs on the history service', () => {
  it('closes a UTC day a few minutes after midnight, every day of the week', () => {
    assert.deepEqual(closedCryptoDay(utc('2026-12-13 10:30')), { date: '2026-12-12', nextChange: utc('2026-12-14 00:00') + CRYPTO_AVAILABLE_MINUTES * MINUTE });
    assert.equal(closedCryptoDay(utc('2026-12-14 00:04')).date, '2026-12-12', 'Sunday is not final yet');
    assert.equal(closedCryptoDay(utc('2026-12-14 00:05')).date, '2026-12-13');
  });

  it('asks Alpaca crypto bars under series keys of their own, with a daily bar for every UTC day', async () => {
    const { pilot, alpaca, db } = pilotAt(utc('2026-12-13 10:30'), { store: true });
    assert.equal(seriesKey('BTC/USD', '1D'), 'v1|crypto|us|BTC/USD|1D');
    assert.equal(seriesKey('BCH', '1D'), 'v1|sip|split|BCH|1D', 'Banco de Chile, a stock, apart from BCH/USD');
    const { entry } = await pilot.get('BTC/USD', '1D');
    const url = alpaca.calls[0];
    assert.equal(url.pathname, '/v1beta3/crypto/us/bars');
    assert.deepEqual([url.searchParams.get('symbols'), url.searchParams.get('timeframe'), url.searchParams.has('feed'), url.searchParams.has('adjustment')],
      ['BTC/USD', '1Day', false, false]);
    assert.equal(entry.session, '2026-12-12', 'Saturday is the closed day on Sunday');
    const days = bars(entry);
    assert.equal(days.at(-1).time, chart('2026-12-12 00:00'), 'the newest bar is Saturday, at midnight UTC');
    assert.ok(days.slice(1).every((bar, i) => bar.time - days[i].time === 86_400), 'one bar per calendar day, weekends included');
    assert.ok(days.some(bar => new Date(bar.time * 1000).getUTCDay() === 0) && days.some(bar => new Date(bar.time * 1000).getUTCDay() === 6));
    // The stock BCH and the pair BCH/USD keep separate series in SQLite.
    await pilot.get('BCH', '1D');
    await pilot.get('BCH/USD', '1D');
    assert.deepEqual(pilot.storedBars('BCH/USD', '1D').map(row => [row.symbol, row.last]), [['BCH/USD', '2026-12-12']]);
    assert.deepEqual(pilot.storedBars('BCH', '1D').map(row => [row.symbol, row.last]), [['BCH', '2026-12-11']]);
    assert.equal(alpaca.calls.filter(item => item.pathname === '/v1beta3/crypto/us/bars').length, 2);
    pilot.close();
    db.close();
  });

  it('keeps the minutes of a pair without trades: valid bars with zero volume', async () => {
    const { pilot } = pilotAt(utc('2026-12-13 10:30'));
    const minutes = bars((await pilot.get('XTZ/USD', '1m')).entry);
    assert.equal(minutes.at(-1).time, chart('2026-12-12 23:59'), 'up to the last minute of the closed day');
    assert.ok(minutes.slice(1).every((bar, i) => bar.time - minutes[i].time === 60), 'every minute, none left out');
    assert.ok(minutes.filter(bar => bar.volume === 0).length > 100, 'minutes with zero volume');
    pilot.close();
  });

  it('serves ranges from the store across a weekend, the UTC day being the session', async () => {
    const { pilot, alpaca, db } = pilotAt(utc('2026-12-14 12:00'), { store: true });
    const head = bars((await pilot.get('ETH/USD', '30m')).entry);
    assert.equal(head.at(-1).time, chart('2026-12-13 23:30'));
    const weekend = head.filter(bar => bar.time >= chart('2026-12-12 00:00'));
    assert.equal(weekend.length, 96, 'Saturday and Sunday, 48 bars each');
    const before = head[0].time;
    const asked = alpaca.calls.length;
    const older = bars((await pilot.range('ETH/USD', '30m', { before, bars: 200 })).entry);
    assert.equal(older.length, 200);
    assert.equal(older.at(-1).time, before - 1800, 'continues the head with no gap');
    assert.equal(alpaca.calls.length, asked + 1);
    const again = bars((await pilot.range('ETH/USD', '30m', { before, bars: 200 })).entry);
    assert.deepEqual(again, older, 'from SQLite');
    assert.equal(alpaca.calls.length, asked + 1);
    pilot.close();
    db.close();
  });

  it('runs the session in progress on weekends and rolls it over at midnight UTC without losing or repeating a minute', async () => {
    const { pilot, clock, alpaca } = pilotAt(utc('2026-12-12 23:58'));
    // Saturday: SPY has no session, BTC/USD has its UTC day.
    let answer = await pilot.live(['BTC/USD', 'SPY'], undefined);
    assert.equal(answer.session, null, 'no stock session on Saturday');
    assert.deepEqual(Object.keys(answer.symbols), ['BTC/USD']);
    let live = answer.symbols['BTC/USD'];
    assert.equal(live.session, '2026-12-12');
    assert.equal(live.bars.length, 1439, '00:00 to 23:58');
    assert.equal(live.bars[0].time, chart('2026-12-12 00:00'));
    const volume = list => list.reduce((sum, bar) => sum + bar.volume, 0);
    assert.equal(live.provisional.time, chart('2026-12-12 00:00'));
    assert.deepEqual([live.provisional.open, live.provisional.close, live.provisional.volume],
      [live.bars[0].open, live.bars.at(-1).close, volume(live.bars)], 'the provisional day takes every minute of the UTC day');
    assert.equal(live.provisional.high, Math.max(...live.bars.map(bar => bar.high)));
    // After midnight, until Saturday is final, the session stays Saturday: it gets its last minute and Sunday's first
    // ones, which the chart shows at once, while the provisional Saturday counts only Saturday.
    clock.t = utc('2026-12-13 00:02');
    await pilot.refreshLive();
    live = (await pilot.live(['BTC/USD'], undefined)).symbols['BTC/USD'];
    assert.equal(live.session, '2026-12-12');
    assert.deepEqual([live.bars.at(-1).time, live.bars.length], [chart('2026-12-13 00:02'), 1443]);
    const saturday = live.provisional;
    assert.equal(saturday.volume, volume(live.bars.filter(bar => bar.time < chart('2026-12-13 00:00'))));
    assert.equal(saturday.close, live.bars[1439].close, 'closed by 23:59');
    // Once Saturday is final it is stored history, and the session in progress is Sunday from midnight.
    clock.t = utc('2026-12-13 00:06');
    await pilot.refreshLive();
    live = (await pilot.live(['BTC/USD'], undefined)).symbols['BTC/USD'];
    assert.equal(live.session, '2026-12-13');
    assert.deepEqual([live.bars[0].time, live.bars.at(-1).time, live.bars.length], [chart('2026-12-13 00:00'), chart('2026-12-13 00:06'), 7]);
    assert.equal(live.provisional.time, chart('2026-12-13 00:00'));
    assert.equal(live.provisional.volume, volume(live.bars), 'Sunday counts only its own minutes');
    const days = bars((await pilot.get('BTC/USD', '1D')).entry);
    assert.equal(days.at(-1).time, chart('2026-12-12 00:00'), 'the official Saturday');
    assert.equal(days.at(-1).volume, saturday.volume, 'with the volume the provisional Saturday ended with');
    const minutes = bars((await pilot.get('BTC/USD', '1m')).entry);
    assert.equal(minutes.at(-1).time, chart('2026-12-12 23:59'), 'the stored minutes end where the session in progress starts');
    assert.ok(alpaca.calls.every(url => url.pathname === '/v1beta3/crypto/us/bars'), 'SPY asked nothing on Saturday');
    pilot.close();
  });

  it('validates crypto queries and notices on the routes', async () => {
    const { pilot } = pilotAt(utc('2026-12-13 10:30'));
    assert.equal((await historyResponse(pilot, new URLSearchParams('symbol=BTC/USD&interval=1D'))).status, 200);
    assert.equal((await historyResponse(pilot, new URLSearchParams('symbol=BTC/USD&interval=1h'))).status, 400, 'no hourly series');
    assert.equal((await historyResponse(pilot, new URLSearchParams('symbol=BTCUSD&interval=1D'))).status, 400, 'the service takes history symbols');
    assert.equal((await historyLiveResponse(pilot, new URLSearchParams('symbols=BTC/USD,ETH/USD'))).status, 200);
    const store = { note: () => ({ count: 1 }) };
    const notice = { kind: 'empty', ticker: 'AAVEUSD', symbol: 'AAVE/USD', timeframe: '4h', session: 'continuous', base: '30m', range: 'head', reason: 'no-bars' };
    assert.equal(noticeResponse(store, JSON.stringify(notice)).status, 202);
    assert.equal(noticeResponse(store, JSON.stringify({ ...notice, symbol: 'AVAX/USD' })).status, 400, 'another pair');
    pilot.close();
  });
});
