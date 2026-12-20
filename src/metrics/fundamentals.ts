import type { Metric } from './catalog.ts';
import { change, delta, finite, knownPeriods, mean, number, numeric, ratio, sum } from './inputs.ts';
import type { FinancialPeriod, MetricInputs, MetricValue } from './inputs.ts';

const valueOf = (row: FinancialPeriod | undefined, field: string) => number(row, field);
const ordinal = (label: string) => Number(label.match(/(\d+) (?:Qtrs|Yrs) Ago/)?.[1] ?? 1) - 1;
const horizon = (label: string) => Number(label.match(/(\d+) (?:Qtrs|Yrs)/)?.[1] ?? 1);
const fiscal = (row: FinancialPeriod) => row.fiscalYear ?? Number(row.date.slice(0, 4));
const fiscalQuarter = (row: FinancialPeriod) => row.quarter ?? Math.ceil(Number(row.date.slice(5, 7)) / 3);
const comparable = (a: FinancialPeriod | undefined, b: FinancialPeriod | undefined, field: string) =>
  a && b && (!a.currency || !b.currency || a.currency === b.currency) ? change(valueOf(a, field), valueOf(b, field)) : undefined;

function priorYear(series: readonly FinancialPeriod[], target: FinancialPeriod, yearly: boolean) {
  return series.find(row => fiscal(row) === fiscal(target) - 1 && (yearly || fiscalQuarter(row) === fiscalQuarter(target)));
}

function fiscalSlots(rows: readonly FinancialPeriod[], index: number, yearly: boolean) {
  const first = rows[0];
  if (!first) return undefined;
  const target = yearly ? fiscal(first) - index : fiscal(first) * 4 + fiscalQuarter(first) - index;
  return rows.find(row => (yearly ? fiscal(row) : fiscal(row) * 4 + fiscalQuarter(row)) === target);
}

function fiscalWindow(rows: readonly FinancialPeriod[], count: number, yearly: boolean) {
  return Array.from({ length: count }, (_, index) => fiscalSlots(rows, index, yearly));
}

function trailing(quarters: readonly FinancialPeriod[], field: string, offset = 0) {
  return sum(Array.from({ length: 4 }, (_, i) => valueOf(fiscalSlots(quarters, offset + i, false), field)));
}

function logGrowth(quarters: readonly FinancialPeriod[], field: string, years: number, stability = false) {
  const count = 4 * years + 1;
  const series = Array.from({ length: count }, (_, i) => trailing(quarters, field, count - i - 1));
  if (!numeric(series)) return undefined;
  const resolved: readonly number[] = series;
  if (resolved.some(value => value <= 0)) return undefined;
  const logs = resolved.map(Math.log);
  const mid = (count - 1) / 2;
  const average = logs.reduce((a, b) => a + b, 0) / count;
  const slope = logs.reduce((s, y, i) => s + (i - mid) * (y - average), 0) /
    logs.reduce((s, _, i) => s + (i - mid) ** 2, 0);
  const sigma = Math.sqrt(logs.reduce((s, y, i) => s + (y - average - slope * (i - mid)) ** 2, 0) / count);
  return 100 * Math.expm1(stability ? sigma : 4 * slope);
}

const strictlyIncreasing = (newestFirst: readonly (number | undefined)[]) =>
  numeric(newestFirst) ? newestFirst.slice(1).every((older, i) => newestFirst[i] > older) : undefined;
const compare = (a: unknown, b: unknown, inclusive = false) =>
  finite(a) && finite(b) ? inclusive ? a >= b : a > b : undefined;

function margin(row: FinancialPeriod | undefined, numerator: string) {
  return ratio(valueOf(row, numerator), valueOf(row, 'revenue'), 100);
}

function returnOn(row: FinancialPeriod | undefined, previous: FinancialPeriod | undefined, denominator: string) {
  return ratio(valueOf(row, 'netIncome'), mean([valueOf(row, denominator), valueOf(previous, denominator)]), 100);
}

// Keep the Screener's compact cache and the full catalog on the same fiscal
// calendar, published-period rules and dividend window.
export function financialSummary(input: MetricInputs,
  quarter = knownPeriods(input.quarter, input.asOf, true), dividends = knownPeriods(input.dividends, input.asOf, true)) {
  const at = input.asOf;
  let dividendAnnual: number | undefined;
  if (at && dividends.length) {
    const start = new Date(at + 'T00:00:00Z');
    start.setUTCFullYear(start.getUTCFullYear() - 1);
    const from = start.toISOString().slice(0, 10);
    const window = dividends.filter(row => row.date > from && row.date <= at && row.special !== true);
    dividendAnnual = sum(window.map(row => valueOf(row, 'adjustedAmount') ?? valueOf(row, 'amount')));
  }
  return {
    trailingEps: trailing(quarter, 'eps'), dividendAnnual, shares: number(input.profile, 'sharesOutstanding'),
    reportedCap: number(input.profile, 'marketCap'), price: input.bars?.at(-1)?.close ?? number(input.profile, 'price'),
  };
}

export function marketCapitalization(summary: ReturnType<typeof financialSummary>, price = summary.price) {
  return summary.reportedCap ?? (finite(price) && finite(summary.shares) ? price * summary.shares : undefined);
}

export function financialEvaluator(input: MetricInputs) {
  const at = input.asOf;
  const available = (periods: readonly FinancialPeriod[] | undefined) => knownPeriods(periods, at, true);
  const quarter = available(input.quarter);
  const annual = available(input.annual);
  const earnings = available(input.earnings);
  const dividends = available(input.dividends);
  const estimates = available(input.estimates);
  const guidance = available(input.guidance);
  const latest = quarter[0];
  const year = annual[0];
  const summary = financialSummary(input, quarter, dividends);
  const { price: last, trailingEps, shares, dividendAnnual } = summary;
  const trailingSales = trailing(quarter, 'revenue');
  const float = number(input.profile, 'floatShares');
  const cap = marketCapitalization(summary);
  const pe = ratio(last, trailingEps);
  const grow = (periods: readonly FinancialPeriod[], i: number, field: string, yearly: boolean) => {
    const row = fiscalSlots(periods, i, yearly);
    return row && comparable(row, priorYear(periods, row, yearly), field);
  };
  function forward(source: readonly FinancialPeriod[], yearly: boolean) {
    const base = yearly ? year : latest;
    return source.filter(row => base && row.date > base.date && (yearly ? row.quarter === 0 : (row.quarter ?? 0) > 0))
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  function forwardGuidance(yearly: boolean) {
    const base = yearly ? year : latest;
    if (!base) return [];
    const position = (row: FinancialPeriod) => yearly ? fiscal(row) : fiscal(row) * 4 + fiscalQuarter(row);
    const targets = new Map<number, FinancialPeriod>();
    for (const row of guidance) {
      if (!row.fiscalYear || (yearly ? row.quarter !== 0 : !row.quarter)) continue;
      const offset = position(row) - position(base);
      if (offset > 0 && !targets.has(offset)) targets.set(offset, row);
    }
    return Array.from({ length: 5 }, (_, i) => targets.get(i + 1));
  }
  const nextAnnual = forward(estimates, true)[0];
  const nextQuarter = forward(estimates, false)[0];
  const upcomingDividends = dividends.filter(row => at && row.date >= at).reverse();
  const referenceDividend = upcomingDividends[0] ?? dividends.find(row => !at || row.date <= at);
  const book = ratio(valueOf(latest, 'equity'), valueOf(latest, 'endShares') ?? shares);
  const epsGrowth = (years: number) => logGrowth(quarter, 'eps', years);
  const ev = sum([cap, valueOf(latest, 'totalDebt'), delta(0, valueOf(latest, 'cash'))]);
  function valuation(periods = quarter) {
    const cash = trailing(periods, 'operatingCashFlow');
    const capex = trailing(periods, 'capitalExpenditure');
    return { cash, fcf: finite(capex) ? delta(cash, Math.abs(capex)) : undefined };
  }
  function estimateGrowth(row: FinancialPeriod | undefined, rows: readonly FinancialPeriod[], field: string, yearly: boolean) {
    return row && comparable(row, priorYear(rows, row, yearly), field);
  }
  function reportField(metric: Metric) {
    const name = metric.name;
    const family = metric.family;
    const field = metric.category === 'Earnings' ? 'eps' : 'revenue';
    const yearly = /\bYr\b|\bYrs\b|Annual/.test(name);
    const rows = yearly ? annual : quarter;
    const n = horizon(name);
    const index = ordinal(name);
    const selected = fiscalSlots(rows, index, yearly);
    const predictions = forward(estimates, yearly);
    const guided = forwardGuidance(yearly);
    const estimateRow = (/Next|Fwd/.test(name) ? predictions[n - 1] : estimates.find(row => row.date === selected?.date && (yearly ? !row.quarter : !!row.quarter)));
    if (name.startsWith('Intraday')) {
      const event = earnings.find(row => row.date === at && finite(valueOf(row, field)));
      return valueOf(event, field);
    }
    if (family === 'EPS reportado' || family === 'Receita reportada') return valueOf(selected, field);
    if (/^(EPS|Receita) estimad[oa]$/.test(family)) return valueOf(estimateRow, field);
    if (family.startsWith('Guidance')) return valueOf(guided[n - 1], field);
    if (family.startsWith('Maior')) {
      if (name.endsWith('Ever') && input.profile?.financialHistoryComplete !== true) return undefined;
      const window = name.includes('1 Yr') ? fiscalWindow(quarter, 4, false) : rows;
      const values = window.map(row => valueOf(row, field));
      return numeric(values) ? Math.max(...values) : undefined;
    }
    if (family === 'Primeiro período lucrativo') {
      if (input.profile?.financialHistoryComplete !== true) return undefined;
      return [...rows].reverse().find(row => (valueOf(row, 'eps') ?? 0) > 0)?.date;
    }
    if (family.startsWith('Crescimento sequencial')) return delta(valueOf(latest, field), valueOf(fiscalSlots(quarter, n, false), field));
    if (family.includes('guidance')) return estimateGrowth(guided[n - 1], rows, field, yearly);
    if (family.startsWith('Surpresa')) {
      const report = selected && earnings.find(row => row.fiscalYear === fiscal(selected) &&
        (yearly ? row.quarter === 0 : row.quarter === fiscalQuarter(selected)));
      return change(valueOf(report, field), valueOf(report, field + 'Estimate'));
    }
    if (/estimad[oa]/.test(family)) {
      if (family.startsWith('Média')) return mean(Array.from({ length: n }, (_, i) => estimateGrowth(predictions[i], rows, field, yearly)));
      if (family.startsWith('Aceleração')) {
        return strictlyIncreasing([...Array.from({ length: n }, (_, i) => estimateGrowth(predictions[i], rows, field, yearly)).reverse(),
          grow(rows, 0, field, yearly)]);
      }
      return estimateGrowth(estimateRow, rows, field, yearly);
    }
    if (family.startsWith('Média')) return mean(Array.from({ length: n }, (_, i) => grow(rows, i, field, yearly)));
    if (family.startsWith('Aceleração')) return strictlyIncreasing(Array.from({ length: n + 1 }, (_, i) => grow(rows, i, field, yearly)));
    if (family.startsWith('Crescimento')) return grow(rows, index, field, yearly);
    return undefined;
  }

  function msField(id: number): MetricValue | undefined {
    if (id === 11) return strictlyIncreasing([0, 1, 2].map(i => grow(quarter, i, 'eps', false)));
    if ([16, 50].includes(id)) return mean(Array.from({ length: 6 }, (_, i) => grow(quarter, i, id === 16 ? 'eps' : 'revenue', false)));
    if (id === 17) return compare(grow(quarter, 0, 'eps', false), epsGrowth(3));
    if (id === 18) return estimateGrowth(nextQuarter, quarter, 'eps', false);
    if (id === 22 || id === 23) return grow(annual, id - 22, 'eps', true);
    if ([24, 25, 26].includes(id)) return epsGrowth(id === 24 ? 1 : id === 25 ? 3 : 5);
    if (id === 28) return logGrowth(quarter, 'eps', 5, true);
    if (id === 35) return valueOf(fiscalSlots(annual, 6, true), 'eps');
    if (id === 36) {
      const roe = returnOn(year, fiscalSlots(annual, 1, true), 'equity');
      const payout = ratio(valueOf(year, 'dividendsPaid'), valueOf(year, 'netIncome'));
      return finite(roe) && finite(payout) ? roe * (1 - payout) : undefined;
    }
    if (id === 37) return trailingEps;
    if (id === 38 || id === 39) return compare(id === 38 ? trailingEps : valueOf(year, 'eps'), valueOf(fiscalSlots(annual, 4, true), 'eps'));
    if (id === 40) return compare(trailingEps, valueOf(year, 'eps'), true);
    if (id === 41 || id === 42) return estimateGrowth(forward(estimates, true)[id - 41], annual, 'eps', true);
    if (id === 43) return compare(epsGrowth(3), epsGrowth(5), true);
    if (id === 51 || id === 52) return strictlyIncreasing(Array.from({ length: id - 49 }, (_, i) => grow(quarter, i, 'revenue', false)));
    if (id === 53) return grow(annual, 0, 'revenue', true);
    if (id === 54 || id === 55) return logGrowth(quarter, 'revenue', id === 54 ? 3 : 5);
    if (id === 60) return ev;
    if (id === 106) return returnOn(year, fiscalSlots(annual, 1, true), 'equity');
    if (id === 107) return mean(Array.from({ length: 5 }, (_, i) =>
      returnOn(fiscalSlots(annual, i, true), fiscalSlots(annual, i + 1, true), 'equity')));
    if (id === 108) return margin(year, 'pretaxIncome');
    if (id >= 110 && id <= 114) return mean(fiscalWindow(quarter, id - 108, false).map(row => margin(row, 'netIncome')));
    if (id === 115) return strictlyIncreasing(fiscalWindow(quarter, 3, false).map(row => margin(row, 'netIncome')));
    if (id === 120) return ratio(pe, input.profile?.benchmarkPe, 100);
    if (id === 121) {
      const average = number(input.profile, 'peFiveYearAverage');
      return finite(pe) && finite(average) ? pe < average : undefined;
    }
    if (id === 123) return ratio(pe, epsGrowth(5));
    if (id === 124) return ratio(pe, sum([epsGrowth(5), ratio(dividendAnnual, last, 100)]));
    if (id === 125) return ratio(cap, trailingSales);
    if (id === 126) return ratio(last, book);
    if (id === 127 || id === 128) {
      const report = id === 127 ? latest : year;
      const cf = ratio(valueOf(report, 'operatingCashFlow'), valueOf(report, 'endShares'));
      return change(cf, valueOf(report, 'eps'));
    }
    if (id === 129) return ratio(cap, valuation().cash);
    if (id === 130) return ratio(ev, valuation().fcf);
    if (id === 131) return ratio(valueOf(latest, 'currentAssets'), valueOf(latest, 'currentLiabilities'));
    if (id === 133) return ratio(valueOf(year, 'longTermDebt'), valueOf(year, 'equity'), 100);
    if (id === 134) return ratio(valueOf(latest, 'longTermDebt'), delta(valueOf(latest, 'currentAssets'), valueOf(latest, 'currentLiabilities')), 100);
    if (id === 170) return valueOf(upcomingDividends[0], 'amount');
    return undefined;
  }
  return (metric: Metric): MetricValue | undefined => {
    if (metric.id.startsWith('MS-')) return msField(Number(metric.id.slice(3)));
    const f = metric.family;
    const n = metric.name;
    if (f === 'Capitalização') return cap;
    if (f === 'Float') return float;
    if (f === 'Ações em circulação') return shares;
    if (f === 'Float sobre ações em circulação') return ratio(float, shares, 100);
    if (f === 'Próxima data de resultado') return earnings.filter(row => at && row.date >= at).at(-1)?.date;
    const published = () => earnings.find(row => !at || row.date <= at);
    if (f === 'Última data de resultado') return published()?.date;
    if (f === 'Dias desde o resultado') {
      const event = published();
      return event && at ? (Date.parse(at) - Date.parse(event.date)) / 86_400_000 : undefined;
    }
    if (f === 'Horário de resultado' || f === 'Status do resultado') {
      const event = earnings.filter(row => at && row.date >= at).at(-1);
      return event?.[f === 'Horário de resultado' ? 'time' : 'status'] ?? undefined;
    }
    if (f === 'Valor do dividendo') return referenceDividend?.amount ?? undefined;
    if (f === 'Dividendo anual') return dividendAnnual;
    if (f === 'Dividend yield') return ratio(dividendAnnual, last, 100);
    if (f === 'Paga dividendo') return input.profile?.paysDividend ?? (referenceDividend ? true : undefined);
    if (f === 'Frequência do dividendo') return referenceDividend?.frequency ?? undefined;
    if (f === 'Data ex-dividendo') return referenceDividend?.date;
    if (f === 'Data de pagamento') return referenceDividend?.paymentDate ?? undefined;
    if (f === 'Data de registro') return referenceDividend?.recordDate ?? undefined;
    if (f === 'Data de declaração') return referenceDividend?.published;
    if (f === 'P/E') return pe;
    if (f === 'Forward P/E') return ratio(last, valueOf(nextAnnual, 'eps'));
    if (f === 'P/E Run Rate') {
      const current = valueOf(latest, 'eps');
      return ratio(last, finite(current) ? current * 4 : undefined);
    }
    if (f === 'Valor contábil por ação') return book;
    if (f === 'Annual ROE & ROA') {
      const previous = fiscalSlots(annual, 1, true);
      const roe = returnOn(year, previous, 'equity'), roa = returnOn(year, previous, 'assets');
      return finite(roe) && finite(roa) ? `ROE ${roe.toFixed(2)}% / ROA ${roa.toFixed(2)}%` : undefined;
    }
    if (metric.category === 'Fundamentals') {
      const yearly = /\bYr\b|\bYrs\b/.test(n);
      const rows = yearly ? annual : quarter;
      const index = ordinal(n);
      const row = fiscalSlots(rows, index, yearly);
      if (f === 'ROE' || f === 'ROA') return returnOn(row, fiscalSlots(rows, index + 1, yearly), f === 'ROE' ? 'equity' : 'assets');
      if (f === 'Margem bruta') return margin(row, 'grossProfit');
      if (f === 'Margem antes de impostos') return margin(row, 'pretaxIncome');
      if (f === 'Margem líquida') return margin(row, 'netIncome');
      if (f === 'Aceleração da margem bruta' || f === 'Aceleração da margem líquida') {
        return strictlyIncreasing(fiscalWindow(rows, horizon(n) + 1, yearly)
          .map(item => margin(item, f === 'Aceleração da margem bruta' ? 'grossProfit' : 'netIncome')));
      }
    }
    if (metric.category === 'Earnings' || metric.category === 'Sales') return reportField(metric);
    return undefined;
  };
}
