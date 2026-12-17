import { calendarUTC as utc, calendarWeekStart as earningsMonday, shiftCalendarDays as shiftEarningsDate, validCalendarDate } from './calendarDates.ts';

export { earningsMonday, shiftEarningsDate };

export const earningsRanges = {
  marketCap: 'Market Cap $M', epsGrowth: 'EPS Growth %', salesGrowth: 'Sales Growth %',
  epsSurprise: 'EPS Surprise %', salesSurprise: 'Sales Surprise %',
} as const;

export const earningsDisplays = {
  'Reported Metrics': { epsGrowth: 'Earnings Growth', salesGrowth: 'Sales Growth', epsSurprise: 'EPS Surprise %', salesSurprise: 'Sales Surprise %' },
  'Upcoming Metrics': { expectedEpsGrowth: 'Expected EPS Growth', expectedSalesGrowth: 'Expected Sales Growth' },
  'Upcoming Stats': { sectors: 'Popular Sector' },
  'Reported Stats': { averageEpsGrowth: 'Average EPS Growth', averageSalesGrowth: 'Average Sales Growth', averageSurprise: 'Average Surprise' },
} as const;

export type EarningsRange = keyof typeof earningsRanges;
type Bounds = [number | null, number | null];
type Ranges = Partial<Record<EarningsRange, Bounds>>;
type DisplayGroup = typeof earningsDisplays[keyof typeof earningsDisplays];
export type EarningsDisplay = { [K in keyof typeof earningsDisplays]: keyof typeof earningsDisplays[K] }[keyof typeof earningsDisplays];
export type EarningsSettings = { view: 'calendar' | 'table'; week?: string; ranges: Ranges; hidden: EarningsDisplay[] };
type Figure = { eps?: number; sales?: number };

export type EarningsEvent = {
  date: string;
  symbol: string;
  company: string;
  sector?: string;
  timing: 'BMO' | 'AMC' | 'TBD';
  certainty: 'Confirmed' | 'Estimated';
  marketCap?: number;
  estimate?: Figure;
  priorYear?: Figure;
  actual?: Figure;
  bigSurprise?: boolean;
};

export const defaultEarningsSettings: EarningsSettings = { view: 'calendar', ranges: {}, hidden: [] };
export function validEarningsSettings(settings: EarningsSettings) {
  return !!settings && (settings.view === 'calendar' || settings.view === 'table') &&
    (settings.week === undefined || validCalendarDate(settings.week) && utc(settings.week).getUTCDay() === 1) &&
    !!settings.ranges && typeof settings.ranges === 'object' && !Array.isArray(settings.ranges) &&
    Object.entries(settings.ranges).every(([key, bounds]) => Object.hasOwn(earningsRanges, key) &&
      Array.isArray(bounds) && bounds.length === 2 &&
      bounds.every(value => value === null || typeof value === 'number' && Number.isFinite(value))) &&
    Array.isArray(settings.hidden) && settings.hidden.every(key =>
      Object.values(earningsDisplays).some((group: DisplayGroup) => Object.hasOwn(group, key))) &&
    new Set(settings.hidden).size === settings.hidden.length;
}

export function earningsPercent(actual: number | undefined, reference: number | undefined) {
  if (actual === undefined || reference === undefined || !Number.isFinite(actual) || !Number.isFinite(reference) || reference === 0) return undefined;
  return (actual - reference) / Math.abs(reference) * 100;
}

export function earningsMetrics(event: EarningsEvent) {
  const result = event.actual ?? event.estimate;
  return {
    marketCap: event.marketCap,
    epsGrowth: earningsPercent(result?.eps, event.priorYear?.eps),
    salesGrowth: earningsPercent(result?.sales, event.priorYear?.sales),
    epsSurprise: earningsPercent(event.actual?.eps, event.estimate?.eps),
    salesSurprise: earningsPercent(event.actual?.sales, event.estimate?.sales),
  };
}

export function earningsGrade(event: EarningsEvent) {
  if (!event.actual) return { text: event.certainty, tone: 'scheduled' };
  const actual = event.actual.eps;
  const estimate = event.estimate?.eps;
  if (actual === undefined || estimate === undefined || !Number.isFinite(actual) || !Number.isFinite(estimate)) {
    return { text: 'Reported', tone: 'flat' };
  }
  const surprise = earningsPercent(actual, estimate);
  if (actual === estimate || (surprise !== undefined && Math.abs(surprise) < .05)) return { text: 'In line', tone: 'flat' };
  const beat = actual > estimate;
  return { text: beat ? (event.bigSurprise ? 'Big beat' : 'Beat') : (event.bigSurprise ? 'Big miss' : 'Miss'), tone: beat ? 'up' : 'down' };
}

export const earningsTiming = { BMO: 'Before Open', AMC: 'After Close', TBD: 'Time Unconfirmed' } as const;

// Match by reporting day and symbol. An estimate must never replace a reported figure.
export function mergeEarnings(primary: readonly EarningsEvent[], schedule: readonly EarningsEvent[]) {
  const key = (event: EarningsEvent) => event.date + '|' + event.symbol;
  const events = new Map(schedule.map(event => [key(event), event]));
  for (const event of primary) {
    const extra = events.get(key(event));
    events.set(key(event), !extra ? event : {
      ...event,
      company: event.company === event.symbol ? extra.company : event.company,
      timing: event.timing === 'TBD' ? extra.timing : event.timing,
      marketCap: event.marketCap ?? extra.marketCap,
      estimate: event.estimate?.eps === undefined && extra.estimate?.eps !== undefined
        ? { ...event.estimate, eps: extra.estimate.eps } : event.estimate,
      priorYear: event.priorYear ?? extra.priorYear,
    });
  }
  return [...events.values()];
}

export function earningsWeek(events: readonly EarningsEvent[], monday: string, ranges: Ranges) {
  const end = shiftEarningsDate(monday, 6);
  const filters = Object.entries(ranges) as [EarningsRange, Bounds][];
  const byDay = new Map<string, EarningsEvent[]>();
  for (const event of events) {
    if (event.date < monday || event.date > end) continue;
    const metrics = earningsMetrics(event);
    if (!filters.every(([field, [min, max]]) => {
      if (min === null && max === null) return true;
      const value = metrics[field];
      return value !== undefined && (min === null || value >= min) && (max === null || value <= max);
    })) continue;
    const entries = byDay.get(event.date);
    if (entries) entries.push(event);
    else byDay.set(event.date, [event]);
  }
  return Array.from({ length: 7 }, (_, index) => {
    const date = shiftEarningsDate(monday, index);
    return { date, events: byDay.get(date) ?? [] };
  });
}

function average(values: (number | undefined)[]) {
  const known = values.filter((value): value is number => value !== undefined);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : undefined;
}

export function earningsDayStats(events: readonly EarningsEvent[]) {
  const reported = events.filter(event => event.actual).map(earningsMetrics);
  const sectors = new Map<string, number>();
  for (const { actual, sector } of events) if (!actual && sector) sectors.set(sector, (sectors.get(sector) ?? 0) + 1);
  return {
    epsGrowth: average(reported.map(event => event.epsGrowth)),
    salesGrowth: average(reported.map(event => event.salesGrowth)),
    surprise: average(reported.map(event => event.epsSurprise)),
    sectors: [...sectors].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  };
}

export function earningsWatchlistGroups(week: ReturnType<typeof earningsWeek>) {
  return week.flatMap(({ date, events }) => (['BMO', 'AMC', 'TBD'] as const).flatMap(timing => {
    const symbols = [...new Set(events.filter(event => event.timing === timing).map(event => event.symbol))];
    return symbols.length ? [{ date, timing, symbols }] : [];
  }));
}

export function validEarningsEvents(events: EarningsEvent[]) {
  return Array.isArray(events) && events.every(event => event && typeof event.date === 'string' && validCalendarDate(event.date) &&
    typeof event.symbol === 'string' && /^[A-Z0-9.-]{1,12}$/.test(event.symbol) && typeof event.company === 'string' &&
    (event.sector === undefined || typeof event.sector === 'string') && ['BMO', 'AMC', 'TBD'].includes(event.timing) &&
    ['Confirmed', 'Estimated'].includes(event.certainty) && (event.marketCap === undefined || Number.isFinite(event.marketCap)) &&
    [event.estimate, event.priorYear, event.actual].every(figure => figure === undefined || figure &&
      [figure.eps, figure.sales].every(value => value === undefined || Number.isFinite(value))) &&
    (event.bigSurprise === undefined || typeof event.bigSurprise === 'boolean'));
}
