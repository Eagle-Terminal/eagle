import { validCalendarDate } from '../dashboard/calendarDates.ts';

type Source = 'fmp' | 'short' | 'sec';
type Evidence = { source: Source; state: 'ok' | 'stale'; dated: boolean; dataAt?: number };
const DAY = 86_400_000;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const numeric = (row: Record<string, unknown>, fields: string[]) => fields.some(key => Number.isFinite(row[key]));

// Same evidence at the HTTP boundary and in the consuming panel. A snapshot
// identifies delivered data, never a successful live request to a provider.
export function metricSources(input: unknown, header: unknown, now = Date.now()): Evidence[] {
  if (!object(input)) return [];
  const stamps = new Map<string, number>();
  if (typeof header === 'string' && /^(?:fmp|sec|short):\d{13}(?:,(?:fmp|sec|short):\d{13}){0,2}$/.test(header)) {
    for (const entry of header.split(',')) {
      const [source, value] = entry.split(':');
      const time = Number(value);
      if (time <= now + 60_000) stamps.set(source, Math.min(time, stamps.get(source) ?? Infinity));
    }
  }
  function dates(rows: unknown, fields: string[]) {
    if (!Array.isArray(rows)) return [];
    return rows.flatMap(row => object(row) && validCalendarDate(row.date) && numeric(row, fields)
      ? [Date.parse(row.date)] : []);
  }
  const statements = ['revenue', 'eps', 'netIncome', 'assets', 'equity', 'grossProfit', 'operatingCashFlow'];
  const periods = [...dates(input.quarter, statements), ...dates(input.annual, statements)];
  // Total debt, estimates, earnings, dividends and ownership are FMP-only.
  // Never infer SEC from a shared statement or a company name / CIK.
  const fmp = [
    ...dates(input.quarter, ['totalDebt']), ...dates(input.annual, ['totalDebt']),
    ...dates(input.earnings, ['eps', 'revenue']), ...dates(input.dividends, ['amount', 'adjustedAmount']),
    ...dates(input.ownership, ['fundCount', 'fundPct']),
  ];
  const forecast = dates(input.estimates, ['eps', 'revenue']).length || dates(input.earnings, ['epsEstimate', 'revenueEstimate']).length;
  const profile = object(input.profile) && numeric(input.profile, ['marketCap', 'price', 'sharesOutstanding', 'floatShares']);
  const short = dates(input.shortInterest, ['sharesShort', 'daysToCover']);
  const latest = (times: number[]) => times.reduce((last, t) => t > last && t <= now ? t : last, 0);
  const result: Evidence[] = [];
  function record(source: Source, date: number) {
    const at = stamps.get(source);
    const stale = (at !== undefined && now - at > DAY) || (source === 'short' && now - date > 45 * DAY);
    result.push({ source, state: stale ? 'stale' : 'ok', dated: at !== undefined, ...(date ? { dataAt: date } : {}) });
  }
  const statementDate = latest(periods);
  const fmpStatements = stamps.has('fmp') && !stamps.has('sec') ? statementDate : 0;
  if (fmp.length || forecast || profile || fmpStatements) record('fmp', Math.max(latest(fmp), fmpStatements));
  const shortDate = latest(short);
  if (shortDate) record('short', shortDate);
  if (stamps.has('sec') && statementDate) record('sec', statementDate);
  return result;
}
