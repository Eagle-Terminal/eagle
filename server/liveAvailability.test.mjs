// The live answer tells a failed load from a closed market, and how long the stocks stay closed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHistoryPilot, newYorkInstant } from './historyPilot.mjs';
import { historyLiveResponse } from './historyRoute.mjs';

function pilotAt(date, minutes) {
  const clock = { t: newYorkInstant(date, minutes) };
  const pilot = createHistoryPilot({ headers: {}, now: () => clock.t, liveIntervalMs: 0, log: () => {},
    fetch: async () => new Response('{}', { status: 500 }) });
  const ask = async symbols => JSON.parse((await historyLiveResponse(pilot, new URLSearchParams({ symbols }))).body);
  return { clock, ask };
}

describe('availability of the live sessions', () => {
  it('lists the symbols whose load failed, not those of a closed market', async () => {
    const open = await pilotAt('2026-12-24', 805).ask('AAPL,BTC/USD');
    assert.deepEqual(open.failedSymbols, ['AAPL', 'BTC/USD']);
    assert.equal(open.nextSessionInMs, undefined);
    const holiday = await pilotAt('2026-12-25', 720).ask('AAPL,BTC/USD');
    assert.deepEqual(holiday.failedSymbols, ['BTC/USD']);
  });

  it('gives the time to the next trading day only while the calendar covers it', async () => {
    const { clock, ask } = pilotAt('2026-12-25', 720);
    assert.equal((await ask('AAPL')).nextSessionInMs, newYorkInstant('2026-12-28', 0) - clock.t);
    clock.t = newYorkInstant('2026-12-28', 0);
    assert.equal((await ask('AAPL')).nextSessionInMs, undefined);
    assert.equal((await pilotAt('2027-12-31', 720).ask('AAPL')).nextSessionInMs, undefined);
  });
});
