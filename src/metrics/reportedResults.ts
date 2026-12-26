import type { FinancialResult } from '../dashboard/marketHistory.ts';
import { change, finite, knownPeriods } from './inputs.ts';
import type { FinancialPeriod, MetricInputs } from './inputs.ts';

function reportedResults(periods: readonly FinancialPeriod[] | undefined, annual: boolean, cutoff: string): FinancialResult[] {
  const rows = knownPeriods(periods, cutoff).filter(row => row.date <= cutoff && (finite(row.eps) || finite(row.revenue)));
  const fiscalPeriods = new Map<string, FinancialPeriod>();
  const fiscalKey = (year: number, quarter: number) => `${year}/${quarter}`;
  for (const row of rows) {
    if (row.fiscalYear === undefined || !annual && !row.quarter) continue;
    const key = fiscalKey(row.fiscalYear, annual ? 0 : row.quarter!);
    if (!fiscalPeriods.has(key)) fiscalPeriods.set(key, row);
  }
  return rows.map(row => {
    const previous = row.fiscalYear !== undefined && (annual || row.quarter)
      ? fiscalPeriods.get(fiscalKey(row.fiscalYear - 1, annual ? 0 : row.quarter!)) : undefined;
    const comparable = previous?.currency === row.currency ? previous : undefined;
    const period = row.fiscalYear === undefined || !annual && !row.quarter
      ? row.date : annual ? String(row.fiscalYear) : `Q${row.quarter} ${row.fiscalYear}`;
    return {
      period, eps: finite(row.eps) ? row.eps : undefined, sales: finite(row.revenue) ? row.revenue / 1e9 : undefined,
      epsChange: change(row.eps, comparable?.eps), salesChange: change(row.revenue, comparable?.revenue),
    };
  });
}

export function financialResultsFromInputs(input: Partial<MetricInputs>, cutoff: string) {
  return { quarter: reportedResults(input.quarter, false, cutoff), annual: reportedResults(input.annual, true, cutoff) };
}
