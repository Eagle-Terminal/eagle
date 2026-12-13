import assert from 'node:assert/strict';
import { it } from 'node:test';
import { alertExpiry, checkAssetAlerts, validAssetAlert } from './assetAlerts.ts';
import type { AssetAlert } from './assetAlerts.ts';

const alert: AssetAlert = { id: 'legacy', symbol: 'ORBX', direction: 'above', price: 100 };
const quote = (price: number, volume = 100) => ({ ORBX: { PRICE: price, VOLUME: volume } });
const now = Date.parse('2026-12-07T15:00:00Z');

it('accepts legacy alerts and triggers only on a fresh crossing with valid prices', () => {
  assert.equal(validAssetAlert(alert), true);
  assert.equal(checkAssetAlerts([alert], [], undefined, quote(103), now), undefined);
  assert.equal(checkAssetAlerts([alert], [], quote(98), quote(100), now), undefined);
  assert.equal(checkAssetAlerts([alert], [], quote(101), quote(104), now), undefined);
  const result = checkAssetAlerts([alert], [], quote(100), quote(104), now);
  assert.equal(result?.history[0].price, 104);
  assert.equal(result?.history[0].target, 100);
  assert.equal(checkAssetAlerts([alert], [], quote(104), quote(99), now), undefined);
  assert.equal(checkAssetAlerts([{ ...alert, direction: 'below' }], [], quote(104), quote(99), now)?.history.length, 1);
});

it('honors expiry, paused state and all AND conditions, and completes a one-time alert', () => {
  const special: AssetAlert = {
    ...alert, duration: 'once', conditions: [{ field: 'VOLUME', direction: 'above', value: 500 }], popUp: false, note: 'Breakout',
  };
  assert.equal(checkAssetAlerts([special], [], quote(99), quote(105, 499), now), undefined);
  assert.equal(checkAssetAlerts([{ ...special, enabled: false }], [], quote(99), quote(105, 700), now), undefined);
  assert.equal(checkAssetAlerts([{ ...special, expiresAt: now }], [], quote(99), quote(105, 700), now), undefined);
  const fired = checkAssetAlerts([special], [], quote(99), quote(105, 700), now);
  assert.equal(fired?.alerts[0].completed, true);
  assert.equal(fired?.history[0].popUp, false);
  assert.equal(fired?.history[0].note, 'Breakout');
  assert.equal(checkAssetAlerts(fired!.alerts, fired!.history, quote(99), quote(106, 700), now + 1), undefined);
});

it('clamps a monthly duration at the end of a shorter month', () => {
  assert.equal(alertExpiry('1m', Date.parse('2028-01-31T12:00Z')), Date.parse('2028-02-29T12:00Z'));
  assert.equal(alertExpiry('forever', now), undefined);
});
