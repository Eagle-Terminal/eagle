import { watchAliases as ids } from './formulaKey.ts';
import { financialSummary, marketCapitalization } from './fundamentals.ts';
import { finite, ratio, type MetricInputs, type MetricValues } from './inputs.ts';

export type AliasDemand = 'profile' | 'capitalization' | 'dividends' | 'both';

// Keep only scalar values, never thousands of company histories or financial reports.
export function watchSummary(input: MetricInputs) {
  const supplied: MetricValues = {};
  for (const id of [...Object.values(ids), 'LAB-10103']) {
    const value = input.supplied?.[id];
    if (value != null) supplied[id] = value;
  }
  return { ...financialSummary(input), supplied };
}
type Summary = ReturnType<typeof watchSummary>;

export function needsDailyClose(summary: Summary, demand: AliasDemand) {
  const cap = demand === 'capitalization' || demand === 'both';
  const yieldPct = demand === 'dividends' || demand === 'both';
  return (cap && summary.supplied[ids.MARKET_CAP] == null && summary.reportedCap === undefined && finite(summary.shares)) ||
    (yieldPct && summary.supplied[ids.DIVIDEND_YIELD] == null && finite(summary.dividendAnnual));
}

export function watchAliasValues(summary: Summary, close = summary.price): MetricValues {
  const results: MetricValues = { ...summary.supplied };
  const derived = {
    [ids.EPS]: summary.trailingEps,
    [ids.MARKET_CAP]: marketCapitalization(summary, close),
    [ids.DIVIDEND_YIELD]: ratio(summary.dividendAnnual, close, 100),
  };
  // An RS Rating is proprietary and can only come from the supplied entry.
  for (const [id, value] of Object.entries(derived)) {
    if (finite(value)) results[id] ??= value;
  }
  return results;
}
