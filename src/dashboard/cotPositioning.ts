import { validCalendarDate } from './calendarDates.ts';

export const cotGroups = ['commercial', 'noncommercial', 'nonreportable'] as const;
export type CotGroup = typeof cotGroups[number];
export const cotGroupLabels: Record<CotGroup, string> = {
  commercial: 'Commercial',
  noncommercial: 'Non-Commercial',
  nonreportable: 'Non-Reportable',
};

type CotPosition = { long: number; short: number };
export type CotReport = { date: string; positions: Record<CotGroup, CotPosition> };
export type CotMarket = { id: string; name: string; reports: CotReport[] };

export const validCotMarketId = (id: unknown) => typeof id === 'string' && /^[A-Z0-9+.-]{1,20}$/.test(id);
const validContracts = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function validCotMarkets(markets: CotMarket[]) {
  return Array.isArray(markets) && markets.every(market => market && validCotMarketId(market.id) &&
    typeof market.name === 'string' && market.name.trim().length > 0 && market.name.length <= 120 &&
    Array.isArray(market.reports) && market.reports.every((report, index) => report && validCalendarDate(report.date) &&
      (index === 0 || market.reports[index - 1].date < report.date) &&
      cotGroups.every(group => {
        const values = report.positions?.[group];
        return values && validContracts(values.long) && validContracts(values.short);
      }))) && new Set(markets.map(market => market.id)).size === markets.length;
}

export function cotNet({ long, short }: CotPosition) {
  return long - short;
}

export function cotReportRows(report: CotReport, previous?: CotReport) {
  return cotGroups.map(group => {
    const position = report.positions[group];
    const net = cotNet(position);
    return { group, ...position, net, change: previous ? net - cotNet(previous.positions[group]) : undefined };
  });
}

export function cotScale(reports: readonly CotReport[]) {
  const peak = reports.reduce((max, report) =>
    Math.max(max, ...cotGroups.map(group => Math.abs(cotNet(report.positions[group])))), 0);
  const target = Math.max(1, peak / 2);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 5, 10].find(value => value * magnitude >= target) ?? 10;
  return 2 * magnitude * step;
}

export function nearestCotWeek(timestamps: readonly number[], timestamp: number) {
  return timestamps.reduce((nearest, current, index) =>
    Math.abs(current - timestamp) < Math.abs(timestamps[nearest] - timestamp) ? index : nearest, 0);
}
