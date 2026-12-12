import { calendarUTC, shiftCalendarDays, validCalendarDate } from './calendarDates.ts';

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

function previousReports(reports: readonly NaaimReport[], index: number, cutoff: string) {
  let start = index;
  while (start > 0 && reports[start - 1].date >= cutoff) start--;
  return reports.slice(start, index);
}

export function naaimReading(reports: readonly NaaimReport[], index: number) {
  const { date, exposure } = reports[index];
  const prior = previousReports(reports, index, sixMonthsBefore(date));
  const values = prior.map(report => report.exposure);
  const previous = reports[index - 1];

  return {
    date, exposure, change: previous ? exposure - previous.exposure : undefined,
    low: values.length ? Math.min(...values) : undefined, high: values.length ? Math.max(...values) : undefined,
  };
}

export function naaimContext(reports: readonly NaaimReport[], index: number) {
  const { date, exposure } = reports[index];
  const cutoff = sixMonthsBefore(date);
  const prior = previousReports(reports, index, cutoff);
  const values = prior.map(report => report.exposure);
  const low = values.length ? Math.min(...values) : undefined;
  const high = values.length ? Math.max(...values) : undefined;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
  const order = values.reduce((sum, value) => sum + (value < exposure ? 1 : value === exposure ? .5 : 0), 0);
  const priorDate = shiftCalendarDays(date, -28);
  const fourWeeksAgo = reports.slice(0, index).findLast(report => report.date <= priorDate);
  const complete = reports[0].date <= cutoff;
  const extreme: 'low' | 'high' | undefined = complete && low !== undefined && exposure < low ? 'low'
    : complete && high !== undefined && exposure > high ? 'high' : undefined;

  return {
    low, high, extreme,
    weeklyChange: index > 0 ? exposure - reports[index - 1].exposure : undefined,
    percentile: complete && values.length ? 100 * order / values.length : undefined,
    zScore: complete && deviation > 0 ? (exposure - mean) / deviation : undefined,
    fourWeekChange: fourWeeksAgo ? exposure - fourWeeksAgo.exposure : undefined,
  };
}

export const naaimBenchmarks = ['SPY', 'QQQ'] as const;
export type NaaimBenchmark = typeof naaimBenchmarks[number];
export type NaaimPrices = Partial<Record<NaaimBenchmark, Record<string, number>>>;
export const naaimHorizons = [5, 10, 15, 20, 30] as const;

export function naaimBenchmarkPoints(reports: readonly NaaimReport[], prices: Record<string, number>) {
  const dates = Object.keys(prices).sort();
  let cursor = 0;
  return reports.map(({ date }) => {
    while (cursor < dates.length && dates[cursor] <= date) cursor++;
    const closeDate = dates[cursor - 1];
    // Allow a holiday gap, but never project stale quotes across missing weeks.
    return closeDate && closeDate >= shiftCalendarDays(date, -7) ? prices[closeDate] : undefined;
  });
}

export function naaimBacktest(reports: readonly NaaimReport[], prices: NaaimPrices) {
  const events = reports.map((report, index) => ({ date: report.date, extreme: naaimContext(reports, index).extreme }));
  return naaimBenchmarks.flatMap(symbol => {
    const closes = prices[symbol] ?? {};
    const dates = Object.keys(closes).sort();
    return (['low', 'high'] as const).map(extreme => ({
      symbol, extreme,
      stats: naaimHorizons.map(horizon => {
        const returns = events.flatMap(event => {
          if (event.extreme !== extreme) return [];
          // Enter on the next available close to avoid assuming a same-day fill.
          const entry = dates.findIndex(date => date > event.date);
          if (entry < 0 || dates[entry] > shiftCalendarDays(event.date, 7) || entry + horizon >= dates.length) return [];
          return [(closes[dates[entry + horizon]] / closes[dates[entry]] - 1) * 100];
        });
        if (!returns.length) return undefined;
        return {
          samples: returns.length,
          average: returns.reduce((sum, result) => sum + result, 0) / returns.length,
          hitRate: 100 * returns.filter(result => extreme === 'low' ? result > 0 : result < 0).length / returns.length,
        };
      }),
    }));
  });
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
