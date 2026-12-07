import assert from 'node:assert/strict';
import { it } from 'node:test';
import { defaultEconomicSettings, economicActualTone, economicEventGroups, economicRange, stepEconomicDate, toggleEconomicImpact, validEconomicSettings } from './economicCalendar.ts';
import type { EconomicEvent } from './economicCalendar.ts';

it('steps through months without spilling past short months and groups weeks from Monday', () => {
  assert.equal(stepEconomicDate('2028-01-31', 'Month', 1), '2028-02-29');
  assert.equal(stepEconomicDate('2026-03-31', 'Month', -1), '2026-02-28');
  assert.equal(stepEconomicDate('2026-12-29', 'Week', 1), '2027-01-05');
  assert.deepEqual(economicRange('2027-01-01', 'Week'), { start: '2026-12-28', end: '2027-01-03' });
  assert.equal(validEconomicSettings({ ...defaultEconomicSettings, date: '2026-02-29' }), false);
  assert.equal(validEconomicSettings({ ...defaultEconomicSettings, impacts: ['High', 'High'] }), false);
});

it('filters by local calendar day, country and combined tiers with chronological event order', () => {
  const first: EconomicEvent = { id: 'a', time: Date.parse('2026-12-08T01:00Z'), impact: 'High', country: 'US', name: 'Release A' };
  const second: EconomicEvent = { ...first, id: 'b', time: Date.parse('2026-12-08T03:00Z'), impact: 'Medium' };
  const events = [second, { ...first, country: 'GB' }, { ...first, impact: 'Low' }, first];
  const settings = { ...defaultEconomicSettings, view: 'Day', country: 'US', impacts: ['High', 'Medium'] } as const;
  const filter = { ...settings, impacts: [...settings.impacts] };
  assert.deepEqual(economicEventGroups(events, '2026-12-07', filter, 'America/New_York'), [{ date: '2026-12-07', records: [first, second] }]);
  assert.deepEqual(economicEventGroups(events, '2026-12-07', filter, 'Europe/London'), []);
});

it('compares released values with consensus and supports lower-is-better and ungraded releases', () => {
  assert.equal(economicActualTone({ actual: 3, forecast: 2, betterWhen: 'higher' }), 'up');
  assert.equal(economicActualTone({ actual: 3, forecast: 2, betterWhen: 'lower' }), 'down');
  assert.equal(economicActualTone({ actual: 0, forecast: 2, betterWhen: 'lower' }), 'up');
  assert.equal(economicActualTone({ actual: 3, forecast: 2 }), 'flat');
  assert.equal(economicActualTone({ forecast: 2, betterWhen: 'higher' }), 'flat');
  assert.equal(economicActualTone({ actual: 2, forecast: 2, betterWhen: 'higher' }), 'flat');
});

it('selects one tier from All Impact, then combines tiers without leaving an empty filter', () => {
  const high = toggleEconomicImpact(defaultEconomicSettings.impacts, 'High');
  assert.deepEqual(high, ['High']);
  assert.deepEqual(toggleEconomicImpact(high, 'Medium'), ['High', 'Medium']);
  assert.deepEqual(toggleEconomicImpact(['High', 'Medium'], 'High'), ['Medium']);
  assert.deepEqual(toggleEconomicImpact(high, 'High'), defaultEconomicSettings.impacts);
});
