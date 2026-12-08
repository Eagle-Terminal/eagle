import { calendarUTC, validCalendarDate } from './calendarDates.ts';

export type NaaimReport = { date: string; exposure: number };

const validExposure = (value: number) => Number.isFinite(value) && value >= -200 && value <= 200;

export function averageExposure(responses: readonly number[]) {
  if (!responses.length || !responses.every(validExposure)) return undefined;
  return responses.reduce((sum, exposure) => sum + exposure, 0) / responses.length;
}

export function validNaaimReports(reports: NaaimReport[]) {
  return Array.isArray(reports) && reports.every((report, index) =>
    report && validCalendarDate(report.date) && validExposure(report.exposure) &&
    (index === 0 || reports[index - 1].date < report.date));
}

function sixMonthsBefore(date: string) {
  const cutoff = calendarUTC(date);
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 6);
  const monthEnd = new Date(cutoff);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
  cutoff.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
  return cutoff.toISOString().slice(0, 10);
}

export function naaimReading(reports: readonly NaaimReport[], index: number) {
  const { date, exposure } = reports[index];
  const cutoff = sixMonthsBefore(date);
  const previous = reports[index - 1];

  let low: number | undefined;
  let high: number | undefined;
  for (let cursor = index - 1; cursor >= 0 && reports[cursor].date >= cutoff; cursor--) {
    const { exposure: value } = reports[cursor];
    low = low === undefined ? value : Math.min(low, value);
    high = high === undefined ? value : Math.max(high, value);
  }

  return { date, exposure, change: previous ? exposure - previous.exposure : undefined, low, high };
}

export function naaimScale(reports: readonly NaaimReport[]) {
  const low = reports.reduce((min, report) => Math.min(min, report.exposure), 0);
  const high = reports.reduce((max, report) => Math.max(max, report.exposure), 100);
  const step = high - low <= 150 ? 25 : high - low <= 300 ? 50 : 100;
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  const ticks = Array.from({ length: 1 + (max - min) / step }, (_, i) => max - i * step);
  return { min, max, ticks };
}
