export const calendarUTC = (date: string) => new Date(date + 'T00:00:00Z');

export function validCalendarDate(date: unknown): date is string {
  return typeof date === 'string' && calendarUTC(date).toJSON()?.slice(0, 10) === date;
}

export function shiftCalendarDays(date: string, days: number) {
  const next = calendarUTC(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function calendarWeekStart(date: string) {
  return shiftCalendarDays(date, -((calendarUTC(date).getUTCDay() + 6) % 7));
}

export function isWeekday(date: string) {
  const day = calendarUTC(date).getUTCDay();
  return day >= 1 && day <= 5;
}

const easternCalendar = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function easternCalendarDate(now = new Date()) {
  const values = easternCalendar.formatToParts(now);
  const read = (part: 'year' | 'month' | 'day') => values.find(item => item.type === part)?.value ?? '';
  return [read('year'), read('month'), read('day')].join('-');
}

export function nearestReportIndex(timestamps: readonly number[], timestamp: number) {
  return timestamps.reduce((nearest, current, index) =>
    Math.abs(current - timestamp) < Math.abs(timestamps[nearest] - timestamp) ? index : nearest, 0);
}

const DAY_MS = 86_400_000;
const days = new Map<number, string>();
/** The UTC date (YYYY-MM-DD) of an instant in ms. The same few thousand days are asked for by every bar of every asset. */
export function utcDate(ms: number) {
  const day = Math.floor(ms / DAY_MS);
  let date = days.get(day);
  if (date === undefined) {
    date = new Date(ms).toISOString().slice(0, 10);
    if (days.size >= 20_000) days.clear();
    days.set(day, date);
  }
  return date;
}
