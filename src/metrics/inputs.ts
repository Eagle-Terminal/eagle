import { utcDate } from '../dashboard/calendarDates.ts';
import type { Bar } from '../chart/barAggregation.ts';

export type MetricValue = number | string | boolean;
export type MetricValues = Record<string, MetricValue>;
export type MetricRecord = Record<string, MetricValue | null | undefined>;
export type FinancialPeriod = MetricRecord & {
  date: string;
  published?: string;
  fiscalYear?: number;
  quarter?: number;
  currency?: string;
};
export type MetricInputs = {
  symbol: string;
  asOf?: string;
  bars?: readonly Bar[];
  benchmark?: readonly Bar[];
  intraday?: readonly Bar[];
  historyFromListing?: boolean;
  profile?: MetricRecord;
  quarter?: readonly FinancialPeriod[];
  annual?: readonly FinancialPeriod[];
  estimates?: readonly FinancialPeriod[];
  guidance?: readonly FinancialPeriod[];
  earnings?: readonly FinancialPeriod[];
  dividends?: readonly FinancialPeriod[];
  ownership?: readonly FinancialPeriod[];
  shortInterest?: readonly FinancialPeriod[];
  supplied?: MetricValues;
  universe?: readonly MetricInputs[];
  optionMoves?: { weekly?: number; monthly?: number };
};

export const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const number = (record: MetricRecord | undefined, key: string): number | undefined =>
  finite(record?.[key]) ? record[key] as number : undefined;
export const ratio = (a: unknown, b: unknown, scale = 1): number | undefined =>
  finite(a) && finite(b) && b > 0 ? scale * a / b : undefined;
export const delta = (a: unknown, b: unknown): number | undefined => finite(a) && finite(b) ? a - b : undefined;
export const change = (a: unknown, b: unknown): number | undefined =>
  finite(a) && finite(b) && b !== 0 ? 100 * (a - b) / Math.abs(b) : undefined;
export const sum = (values: readonly (number | undefined)[]): number | undefined =>
  values.length > 0 && values.every(finite) ? values.reduce<number>((total, value) => total + value!, 0) : undefined;
export const mean = (values: readonly (number | undefined)[]): number | undefined => ratio(sum(values), values.length);
export const numeric = (values: readonly (number | undefined)[]): values is readonly number[] =>
  values.length > 0 && values.every(finite);
export const day = (timestamp: number) => utcDate(timestamp * 1000);
export const isoDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date);

export function knownPeriods(periods: readonly FinancialPeriod[] = [], cutoff?: string, requirePublication = false) {
  return periods.filter(period => isoDate(period.date) &&
    (!cutoff || (!requirePublication || !!period.published) && (!period.published || period.published.slice(0, 10) <= cutoff)))
    .sort((a, b) => b.date.localeCompare(a.date) || (a.quarter ?? -1) - (b.quarter ?? -1) ||
      (b.published ?? '').localeCompare(a.published ?? ''))
    .filter((period, index, entries) => index === 0 ||
      entries[index - 1].date !== period.date || entries[index - 1].quarter !== period.quarter);
}
