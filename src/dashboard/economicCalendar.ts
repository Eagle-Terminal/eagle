import { calendarUTC, calendarWeekStart, shiftCalendarDays, validCalendarDate } from './calendarDates.ts';

export const economicViews = ['Day', 'Week', 'Month'] as const;
export const economicImpacts = ['High', 'Medium', 'Low'] as const;
type EconomicView = typeof economicViews[number];
type EconomicImpact = typeof economicImpacts[number];
export type EconomicSettings = { view: EconomicView; date?: string; impacts: EconomicImpact[]; country?: string };

export type EconomicEvent = {
  id: string;
  time: number;
  name: string;
  country: string;
  impact?: EconomicImpact;
  unit?: string;
  actual?: number;
  forecast?: number;
  previous?: number;
  betterWhen?: 'higher' | 'lower';
};

export const defaultEconomicSettings: EconomicSettings = { view: 'Week', impacts: [...economicImpacts] };

export function validEconomicSettings(settings: EconomicSettings) {
  return !!settings && economicViews.includes(settings.view) &&
    (settings.date === undefined || validCalendarDate(settings.date)) &&
    (settings.country === undefined || typeof settings.country === 'string' && /^[A-Z]{2}$/.test(settings.country)) &&
    Array.isArray(settings.impacts) && settings.impacts.length > 0 &&
    settings.impacts.every(impact => economicImpacts.includes(impact)) &&
    new Set(settings.impacts).size === settings.impacts.length;
}

export function toggleEconomicImpact(selected: EconomicSettings['impacts'], impact: EconomicImpact) {
  if (selected.length === economicImpacts.length) return [impact];
  const next = economicImpacts.filter(value => value === impact ? !selected.includes(value) : selected.includes(value));
  return next.length ? next : [...economicImpacts];
}

export function stepEconomicDate(date: string, view: EconomicView, step: number) {
  if (view !== 'Month') return shiftCalendarDays(date, step * (view === 'Week' ? 7 : 1));
  const next = calendarUTC(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + step + 1, 0);
  next.setUTCDate(Math.min(next.getUTCDate(), calendarUTC(date).getUTCDate()));
  return next.toISOString().slice(0, 10);
}

export function economicRange(date: string, view: EconomicView) {
  if (view === 'Day') return { start: date, end: date };
  const start = view === 'Week' ? calendarWeekStart(date) : date.slice(0, 7) + '-01';
  const end = view === 'Week' ? shiftCalendarDays(start, 6) : shiftCalendarDays(stepEconomicDate(start, 'Month', 1), -1);
  return { start, end };
}

export function economicEventGroups(events: readonly EconomicEvent[], date: string, settings: EconomicSettings, timeZone?: string) {
  const { start, end } = economicRange(date, settings.view);
  const localDate = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone });
  const groups = new Map<string, EconomicEvent[]>();
  const ordered = [...events].sort((a, b) => a.time - b.time);
  for (const event of ordered) {
    if (!Number.isFinite(event.time) ||
      (event.impact ? !settings.impacts.includes(event.impact) : settings.impacts.length < economicImpacts.length) ||
      settings.country && event.country !== settings.country) continue;
    const parts = localDate.formatToParts(event.time);
    const day = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
    if (day < start || day > end) continue;
    const group = groups.get(day);
    if (group) group.push(event);
    else groups.set(day, [event]);
  }
  return Array.from(groups, ([day, records]) => ({ date: day, records }));
}

export function economicActualTone({ actual, forecast, betterWhen }: Pick<EconomicEvent, 'actual' | 'forecast' | 'betterWhen'>) {
  if (actual === undefined || forecast === undefined || !betterWhen ||
      !Number.isFinite(actual) || !Number.isFinite(forecast) || actual === forecast) return 'flat';
  return (actual > forecast) === (betterWhen === 'higher') ? 'up' : 'down';
}

export function validEconomicEvents(events: EconomicEvent[]) {
  return Array.isArray(events) && events.every(event => event && typeof event.id === 'string' && !!event.id &&
    Number.isSafeInteger(event.time) && Math.abs(event.time) <= 8.64e15 && typeof event.name === 'string' &&
    typeof event.country === 'string' && /^[A-Z]{2}$/.test(event.country) &&
    (event.impact === undefined || economicImpacts.includes(event.impact)) &&
    (event.unit === undefined || typeof event.unit === 'string') &&
    (event.betterWhen === undefined || event.betterWhen === 'higher' || event.betterWhen === 'lower') &&
    [event.actual, event.forecast, event.previous].every(value => value === undefined || Number.isFinite(value)));
}
