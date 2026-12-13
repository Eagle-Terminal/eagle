import { isWeekday, validCalendarDate } from './calendarDates.ts';

export const analystActions = {
  Upgrade: 'Upgrades',
  Downgrade: 'Downgrades',
  Initiate: 'Initiations',
  Reiterate: 'Reiterations',
} as const;
export type AnalystAction = keyof typeof analystActions;
export const analystColumns = {
  symbol: 'Symbol', company: 'Company', action: 'Action', firm: 'Firm', ratingTo: 'Rating Change', targetTo: 'Price Target',
} as const;
export type AnalystColumn = keyof typeof analystColumns;

export type AnalystRating = {
  id: string;
  symbol: string;
  company: string;
  action: AnalystAction;
  firm: string;
  logoUrl?: string;
  ratingFrom?: string;
  ratingTo?: string;
  targetFrom?: number;
  targetTo?: number;
};
export type AnalystRatingDay = { date: string; brief?: string[]; rows: AnalystRating[] };
export type AnalystRatingsSettings = {
  action: AnalystAction | 'All';
  date?: string;
  sort?: { column: AnalystColumn; descending: boolean };
};

export const defaultAnalystRatings: AnalystRatingsSettings = { action: 'All' };
const isAction = (value: string): value is AnalystAction => Object.hasOwn(analystActions, value);
const isText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const isTarget = (value: number | undefined) => value === undefined || Number.isFinite(value) && value >= 0;

export function validAnalystRatingsSettings(settings: AnalystRatingsSettings) {
  return !!settings && (settings.action === 'All' || isAction(settings.action)) &&
    (settings.date === undefined || validCalendarDate(settings.date) && isWeekday(settings.date)) &&
    (settings.sort === undefined || !!settings.sort && Object.hasOwn(analystColumns, settings.sort.column) &&
      typeof settings.sort.descending === 'boolean');
}

export function validAnalystRatingDays(days: AnalystRatingDay[]) {
  return Array.isArray(days) && days.every(day => day && validCalendarDate(day.date) && isWeekday(day.date) &&
    (day.brief === undefined || Array.isArray(day.brief) && day.brief.every(isText)) &&
    Array.isArray(day.rows) && day.rows.every(row => row && isText(row.id) &&
      typeof row.symbol === 'string' && /^[A-Z0-9.-]{1,12}$/.test(row.symbol) &&
      isText(row.company) && isText(row.firm) && isAction(row.action) &&
      (row.logoUrl === undefined || typeof row.logoUrl === 'string' && /^https:\/\//i.test(row.logoUrl)) &&
      (row.ratingFrom === undefined || isText(row.ratingFrom)) && (row.ratingTo === undefined || isText(row.ratingTo)) &&
      isTarget(row.targetFrom) && isTarget(row.targetTo)) &&
    new Set(day.rows.map(row => row.id)).size === day.rows.length) &&
    new Set(days.map(day => day.date)).size === days.length;
}

export function analystRatingCounts(rows: readonly AnalystRating[]) {
  const counts = { Upgrade: 0, Downgrade: 0, Initiate: 0, Reiterate: 0 };
  for (const row of rows) counts[row.action] += 1;
  return counts;
}

export function analystRatingRows(rows: readonly AnalystRating[], settings: AnalystRatingsSettings) {
  const result = rows.filter(row => settings.action === 'All' || row.action === settings.action);
  const { sort } = settings;
  if (!sort) return result;
  return result.sort((a, b) => {
    const left = a[sort.column];
    const right = b[sort.column];
    if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined);
    const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
    return sort.descending ? -order : order;
  });
}

export function targetDirection({ targetFrom, targetTo }: AnalystRating) {
  if (targetFrom === undefined || targetTo === undefined || targetFrom === targetTo) return undefined;
  return targetTo > targetFrom ? 'up' : 'down';
}
