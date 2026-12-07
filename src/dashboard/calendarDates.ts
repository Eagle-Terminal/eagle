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
