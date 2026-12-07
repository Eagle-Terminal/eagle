import { calendarWeekStart, shiftCalendarDays } from './calendarDates.ts';
import { stepEconomicDate } from './economicCalendar.ts';
import type { EconomicEvent } from './economicCalendar.ts';

type Release = Omit<EconomicEvent, 'id' | 'time'> & { offset: number; utc: string };

// Event dates, times and readings below are for the Eagle preview only.
const monthly: Release[] = [
  { offset: 0, utc: '08:30', country: 'GB', impact: 'Medium', name: 'Manufacturing PMI', actual: 49.4, forecast: 49.8, previous: 50.1, betterWhen: 'higher' },
  { offset: 0, utc: '15:00', country: 'US', impact: 'High', name: 'ISM Manufacturing PMI', actual: 51.2, forecast: 50.5, previous: 50.1, betterWhen: 'higher' },
  { offset: 2, utc: '10:00', country: 'EU', impact: 'Medium', name: 'Retail Sales (MoM)', actual: .2, forecast: .3, previous: .1, unit: '%', betterWhen: 'higher' },
  { offset: 4, utc: '13:30', country: 'US', impact: 'High', name: 'Nonfarm Payrolls', actual: 177, forecast: 155, previous: 162, unit: 'K', betterWhen: 'higher' },
  { offset: 4, utc: '13:30', country: 'US', impact: 'High', name: 'Unemployment Rate', actual: 4.2, forecast: 4.1, previous: 4.1, unit: '%', betterWhen: 'lower' },
  { offset: 4, utc: '13:30', country: 'CA', impact: 'High', name: 'Employment Change', actual: 20.1, forecast: 16.3, previous: 18.5, unit: 'K', betterWhen: 'higher' },
  { offset: 8, utc: '12:00', country: 'BR', impact: 'High', name: 'Consumer Price Index (MoM)', actual: .38, forecast: .42, previous: .45, unit: '%', betterWhen: 'lower' },
  { offset: 9, utc: '13:30', country: 'US', impact: 'High', name: 'Core CPI (MoM)', actual: .2, forecast: .3, previous: .3, unit: '%', betterWhen: 'lower' },
  { offset: 9, utc: '19:00', country: 'US', impact: 'High', name: 'Fed Interest Rate Decision', actual: 4.25, forecast: 4.25, previous: 4.5, unit: '%' },
  { offset: 9, utc: '19:30', country: 'US', impact: 'High', name: 'Fed Press Conference' },
  { offset: 10, utc: '00:30', country: 'AU', impact: 'Medium', name: 'Employment Change', actual: 18.5, forecast: 20, previous: 16.2, unit: 'K', betterWhen: 'higher' },
  { offset: 14, utc: '00:00', country: 'JP', impact: 'High', name: 'BoJ Interest Rate Decision', actual: .5, forecast: .5, previous: .25, unit: '%' },
  { offset: 16, utc: '07:00', country: 'GB', impact: 'High', name: 'CPI (YoY)', actual: 2.8, forecast: 2.7, previous: 2.9, unit: '%', betterWhen: 'lower' },
  { offset: 17, utc: '13:15', country: 'EU', impact: 'High', name: 'ECB Deposit Facility Rate', actual: 2.25, forecast: 2.25, previous: 2.5, unit: '%' },
  { offset: 18, utc: '13:30', country: 'US', impact: 'High', name: 'GDP (QoQ)', actual: 2.3, forecast: 2.5, previous: 2.6, unit: '%', betterWhen: 'higher' },
];

const weekly: Release[] = [
  { offset: 0, utc: '16:30', country: 'US', impact: 'Low', name: '3-Month Treasury Bill Auction', actual: 4.16, previous: 4.18, unit: '%' },
  { offset: 1, utc: '21:30', country: 'US', impact: 'Medium', name: 'API Crude Oil Inventories', actual: -1.3, forecast: -.6, previous: .2, unit: 'M' },
  { offset: 2, utc: '12:00', country: 'US', impact: 'Low', name: 'MBA Mortgage Applications', actual: 2.1, previous: 1.8, unit: '%' },
  { offset: 3, utc: '13:30', country: 'US', impact: 'Medium', name: 'Initial Jobless Claims', actual: 214, forecast: 225, previous: 221, unit: 'K', betterWhen: 'lower' },
];

export function previewEconomicEvents(today: string, now = Date.now()): EconomicEvent[] {
  const monthStart = today.slice(0, 7) + '-01';
  const weeks = new Set<string>();
  const records = [-1, 0, 1].flatMap(step => {
    const start = stepEconomicDate(monthStart, 'Month', step);
    const week = calendarWeekStart(start);
    for (let day = 0; day < 31; day += 7) weeks.add(shiftCalendarDays(week, day));
    return monthly.map(release => ({ release, date: shiftCalendarDays(week, release.offset + (week === start ? 0 : 7)) }));
  });
  for (const week of weeks) {
    for (const release of weekly) records.push({ release, date: shiftCalendarDays(week, release.offset) });
  }

  return records.map(({ release: { offset, utc, actual, ...values }, date }) => {
    const time = Date.parse(date + 'T' + utc + ':00Z');
    return { ...values, time, id: date + '-' + offset + '-' + values.country + '-' + values.name, actual: time <= now ? actual : undefined };
  });
}
