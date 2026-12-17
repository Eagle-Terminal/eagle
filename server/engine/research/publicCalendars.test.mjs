import assert from 'node:assert/strict';
import test from 'node:test';
import { delayedExposure, nasdaqDay, publicRatings, weeklyEconomics } from './publicCalendars.mjs';
import { earningsWeek, mergeEarnings } from '../../../src/dashboard/earningsCalendar.ts';
import { validAnalystRatingDays } from '../../../src/dashboard/analystRatings.ts';
import { validEconomicEvents } from '../../../src/dashboard/economicCalendar.ts';

test('public NAAIM table identifies the delayed column, orders dates and rejects missing values', () => {
  const table = '<table><tr><th>Date</th><th>NAAIM Number</th><th>Bearish</th></tr>' +
    '<tr><td>09/16/2026</td><td>71.92</td><td>-50</td></tr>' +
    '<tr><td>09/09/2026</td><td>89.57</td><td>0</td></tr></table>';
  const { reports, delayed } = delayedExposure(table);
  assert.equal(delayed, true);
  assert.deepEqual(reports.at(-1), { date: '2026-09-16', exposure: 71.92 });
  assert.throws(() => delayedExposure(table.replace('71.92', '')));
  assert.throws(() => delayedExposure(table.replace('NAAIM Number', 'Median')));
});

test('Nasdaq enriches the calendar without replacing FMP results, date or units', () => {
  const data = { asOf: 'Wed, Dec 16, 2026', rows: [
    { symbol: 'JBL', name: 'Jabil Inc.', time: 'time-pre-market', marketCap: '$24,383,576,100', epsForecast: '$3.54', lastYearEPS: '$2.30' },
    { symbol: 'LEN', time: 'time-after-hours', epsForecast: '($0.50)', lastYearEPS: 'N/A' },
  ] };
  const schedule = nasdaqDay({ data, status: { rCode: 200 } }, '2026-12-16');
  assert.throws(() => nasdaqDay({ data, status: { rCode: 200 } }, '2026-12-17'));
  const events = mergeEarnings([{ date: '2026-12-16', symbol: 'JBL', timing: 'TBD', actual: { eps: 3.55 } }], schedule);
  assert.equal(events.length, 2);
  assert.equal(events[0].timing, 'BMO');
  assert.equal(events[0].actual.eps, 3.55);
  assert.equal(events[0].marketCap, 24383.5761);
  assert.equal(events[1].estimate.eps, -.5);
  assert.equal(events[1].priorYear, undefined);
  assert.equal(earningsWeek(events, '2026-12-14', { marketCap: [24000, 25000] })[2].events.length, 1);
});

test('analyst backup deduplicates listings and keeps USD targets distinct from grades', async () => {
  const blocks = { ratings: { GM: [{ date: '12/16/2026', action: 'Upgrade', firm: 'HSBC Securities',
    fromRating: 'Hold → Buy', toRating: '$75 → $105' }] } };
  const { data } = await publicRatings(async () => '<script type="application/json">' + JSON.stringify({ blocks }) + '</script>');
  assert.ok(validAnalystRatingDays(data));
  assert.equal(data[0].rows.length, 1);
  assert.equal(data[0].rows[0].targetTo, 105);
  assert.equal(data[0].rows[0].ratingFrom, 'Hold');
});

test('economic events keep provider offsets, units and missing actuals', () => {
  const rows = weeklyEconomics([{ title: 'Core PPI m/m', country: 'USD', date: '2026-12-15T08:30:00-05:00',
    impact: 'High', forecast: '0.2%', previous: '0.3%' }]);
  assert.ok(validEconomicEvents(rows));
  assert.equal(rows[0].time, Date.parse('2026-12-15T13:30:00Z'));
  assert.equal(rows[0].country, 'US');
  assert.equal(rows[0].forecast, .2);
  assert.equal(rows[0].unit, '%');
  assert.equal(rows[0].actual, undefined);
});
