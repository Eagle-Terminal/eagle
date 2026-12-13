import { metricById, metricCatalog } from './catalog.ts';
import type { Metric } from './catalog.ts';
import { financialEvaluator } from './fundamentals.ts';
import { change, finite, knownPeriods, mean, number, ratio } from './inputs.ts';
import type { MetricInputs, MetricValue, MetricValues } from './inputs.ts';
import { priceEvaluator } from './prices.ts';
import { patternEvaluator } from './patterns.ts';

const profileFields: Record<string, string> = {
  Nome: 'name', Site: 'website', CEO: 'ceo', 'CEO fundador': 'founderCeo', 'Novo CEO': 'newCeo',
  'Data do CEO': 'ceoSince', Funcionários: 'employees', País: 'country', Estado: 'state', 'Código postal': 'zip',
  Telefone: 'phone', 'Data do IPO': 'ipoDate', 'Tipo de ativo': 'type', Bolsa: 'exchange',
  Setor: 'sector', Grupo: 'group', Indústria: 'industry', Subindústria: 'subIndustry',
};

const portfolioField = (name: string) => name.includes('insider') ? 'insiderPct' : 'fundPct';
const shortMetric = (name: string) => /^Short|^Prior Short|^Days to Cover/.test(name);
function distribution(input: MetricInputs) {
  const short = knownPeriods(input.shortInterest, input.asOf, true);
  const owners = knownPeriods(input.ownership, input.asOf, true);
  const currentShort = number(short[0], 'sharesShort');
  const priorShort = number(short[1], 'sharesShort');
  const float = number(input.profile, 'floatShares');
  const shares = number(input.profile, 'sharesOutstanding');
  return (metric: Metric): MetricValue | undefined => {
    const n = metric.name, f = metric.family, id = metric.id;
    if (id === 'MS-153' || id === 'MS-154' || id === 'MS-155') {
      const report = short[Number(id.slice(3)) - 153];
      return number(report, 'daysToCover') ?? ratio(number(report, 'sharesShort'), number(report, 'averageDailyVolume'));
    }
    if (metric.category === 'Institutions & Insiders') {
      const i = Number(n.match(/(\d+) Qtrs/)?.[1] ?? 1);
      const field = portfolioField(f);
      const rec = owners[i - 1];
      if (f === 'Quantidade de fundos detentores') return number(rec, 'fundCount');
      if (n === 'Fund Ownership' || n === 'Insider Ownership') return number(input.profile, field) ?? number(owners[0], field);
      if (f.startsWith('Participação')) return number(rec, field);
      if (f.startsWith('Crescimento percentual')) return change(number(rec, field), number(owners[i], field));
      const recent = number(owners[0], field), prior = number(owners[i], field);
      if (f.startsWith('Aumento') && finite(recent) && finite(prior)) return recent > prior;
    }
    if (!shortMetric(n)) return undefined;
    if (f === 'Short Interest') return n.startsWith('Prior') ? priorShort : currentShort;
    if (f === 'Short como % das ações') return ratio(currentShort, shares, 100);
    if (f === 'Short como % do float') return ratio(currentShort, float, 100);
    if (f === 'Variação de short interest') return change(currentShort, priorShort);
    const periods = Number(n.match(/(\d+)D/)?.[1] ?? 0);
    const bars = input.bars?.slice(-periods - 1, -1) ?? [];
    return periods > 0 && bars.length === periods ? ratio(currentShort, mean(bars.map(bar => bar.volume))) : undefined;
  };
}

function reference(metric: Metric, input: MetricInputs): MetricValue | undefined {
  const { family: f, name, id } = metric;
  const p = input.profile;
  if (f === 'Símbolo') return input.symbol;
  const key = profileFields[f];
  if (key) return p?.[key] ?? undefined;
  if (f === 'Participação em índice') return p?.[name] ?? undefined;
  const type = typeof p?.type === 'string' ? p.type.toUpperCase() : undefined;
  if (f === 'ETF/ETN' && type) return ['ETF', 'ETN'].includes(type);
  if (id === 'MS-136' && type) return type === 'ETF';
  if (id === 'MS-137' && type) return ['ETF', 'CEF', 'CLOSED-END FUND'].includes(type);
  if (id === 'MS-139' && type) return type === 'ADR';
  if (id === 'MS-140') return p?.city ?? undefined;
  if (id === 'MS-143') return p?.incorporated ?? undefined;
  if (id === 'MS-144') return p?.description ?? undefined;
  if (id === 'MS-145' && typeof p?.ceoSince === 'string' && input.asOf) {
    const limit = new Date(input.asOf + 'T00:00:00Z');
    limit.setUTCFullYear(limit.getUTCFullYear() - 1);
    return p.ceoSince > limit.toISOString().slice(0, 10) && p.ceoSince <= input.asOf;
  }
  return undefined;
}

function strengthScore(input: MetricInputs, days: number, weighted: boolean) {
  const closes = input.bars ?? [];
  const end = closes.at(-1)?.close;
  const start = closes.at(-1 - days)?.close;
  if (!weighted || days <= 21) return change(end, start);
  const months = days / 21;
  let total = 0, weights = 0;
  for (let i = 0; i < months; i++) {
    const ret = change(closes.at(-1 - i * 21)?.close, closes.at(-1 - (i + 1) * 21)?.close);
    if (!finite(ret)) return undefined;
    total += ret * (months - i);
    weights += months - i;
  }
  return total / weights;
}

function percentile(value: number, scores: readonly number[]) {
  const below = scores.filter(score => score < value).length;
  const tied = scores.filter(score => score === value).length;
  return scores.length === 1 ? 99 : Math.round(1 + 98 * (below + (tied - 1) / 2) / (scores.length - 1));
}

function rating(metric: Metric, input: MetricInputs) {
  const match = /^(RS|AS) (\d+)([DWM])$/.exec(metric.name);
  if (!match || metric.category !== 'Proprietary Ratings' || !input.universe?.length || !input.asOf) return undefined;
  const days = Number(match[2]) * ({ D: 1, W: 5, M: 21 })[match[3] as 'D' | 'W' | 'M'];
  const members = new Map(input.universe.filter(row => row.asOf === input.asOf).map(row => [row.symbol, row]));
  if (!members.has(input.symbol)) return undefined;
  const value = strengthScore(input, days, match[1] === 'RS');
  const scores = [...members.values()].map(row => strengthScore(row, days, match[1] === 'RS')).filter(finite);
  return finite(value) && scores.includes(value) ? percentile(value, scores) : undefined;
}

function populationEvaluator(input: MetricInputs) {
  const members = [...new Map((input.universe ?? []).filter(row => input.asOf && row.asOf === input.asOf)
    .map(row => [row.symbol, row])).values()];
  if (!members.length || !members.some(row => row.symbol === input.symbol)) return (_metric: Metric): MetricValue | undefined => undefined;
  const derived = new Map<string, ReturnType<typeof financialEvaluator>>();
  function financial(row: MetricInputs, id: string) {
    if (!derived.has(row.symbol)) derived.set(row.symbol, financialEvaluator(row));
    const metric = metricById.get(id);
    return metric ? derived.get(row.symbol)?.(metric) : undefined;
  }
  const taxableGroup = (row: MetricInputs) => row.profile?.ibdGroup;
  const groupOf = (row: MetricInputs, trait: string) => row.profile?.[trait];
  const selectGroup = () => {
    const group = taxableGroup(input);
    return typeof group === 'string' && group ? members.filter(row => taxableGroup(row) === group) : [];
  };
  const rank = (value: number, values: readonly number[]) => 1 + values.filter(candidate => candidate > value).length;
  const median = (values: number[]) => {
    if (!values.length) return undefined;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  function epsScore(row: MetricInputs) {
    const score = (records: MetricInputs['quarter'], current: number, interval: number) => {
      const sorted = knownPeriods(records, row.asOf, true);
      return mean(sorted.slice(0, current).map((current, i) => {
        const base = sorted[i + interval];
        const span = base ? Math.round((Date.parse(current.date) - Date.parse(base.date)) / 86_400_000) : 0;
        if (span < 350 || span > 380 || current.currency && base?.currency && current.currency !== base.currency) return undefined;
        const growth = change(number(current, 'eps'), number(base, 'eps'));
        return finite(growth) ? Math.min(300, Math.max(-300, growth)) : undefined;
      }).filter(finite));
    };
    const recent = score(row.quarter, 2, 4), annual = score(row.annual, 3, 1);
    return finite(recent) && finite(annual) ? .6 * recent + .4 * annual : recent ?? annual;
  }
  return (metric: Metric): MetricValue | undefined => {
    if (metric.family === 'EPS Rating' && !metric.id.startsWith('MS-')) {
      const value = epsScore(input), values = members.map(epsScore).filter(finite);
      return finite(value) && values.includes(value) ? percentile(value, values) : undefined;
    }
    const sector = /^(Sector|Group|Industry|Sub-Industry) Rank - (\d+) (Day|Week|Month)$/.exec(metric.name);
    if (sector) {
      const trait = sector[1] === 'Sub-Industry' ? 'subIndustry' : sector[1].toLowerCase();
      const selected = groupOf(input, trait);
      if (typeof selected !== 'string' || !selected) return undefined;
      const days = Number(sector[2]) * ({ Day: 1, Week: 5, Month: 21 })[sector[3] as 'Day' | 'Week' | 'Month'];
      const scores = members.map(row => ({ row, score: strengthScore(row, days, false) }));
      const allScores = scores.map(item => item.score).filter(finite);
      const groups = new Map<string, number[]>();
      for (const { row, score } of scores) {
        const group = groupOf(row, trait);
        const bars = row.bars?.slice(-21, -1) ?? [];
        const value = mean(bars.map(bar => bar.close * bar.volume));
        if (typeof group !== 'string' || !group || !finite(value) || value <= 10_000_000 ||
          (row.bars?.at(-1)?.close ?? 0) <= 5 || !finite(score)) continue;
        const list = groups.get(group) ?? [];
        list.push(percentile(score, allScores));
        groups.set(group, list);
      }
      const score = mean(groups.get(selected) ?? []);
      return finite(score) ? rank(score, [...groups.values()].map(mean).filter(finite)) : undefined;
    }
    if (metric.id === 'MS-027') {
      const value = financial(input, 'MS-026'), values = members.map(row => financial(row, 'MS-026')).filter(finite);
      return finite(value) && values.includes(value) ? percentile(value, values) : undefined;
    }
    if (metric.id === 'MS-118' || metric.id === 'MS-119') {
      const chosen = metric.id === 'MS-118' ? members : selectGroup();
      const multiple = (row: MetricInputs) => number(row.profile, 'peTtm');
      const val = multiple(input), values = chosen.map(multiple).filter(finite);
      if (!finite(val) || !values.includes(val)) return undefined;
      return metric.id === 'MS-118' ? percentile(val, values) : 1 + values.filter(x => x < val).length;
    }
    if (metric.id === 'MS-116' || metric.id === 'MS-135') {
      const field = metric.id === 'MS-116' ? 'netMargin' : 'liabilitiesToAssets';
      const val = number(input.profile, field);
      const middle = median(selectGroup().map(row => number(row.profile, field)).filter(finite));
      return finite(val) && finite(middle) ? metric.id === 'MS-116' ? val >= middle : val < middle : undefined;
    }
    if (metric.id === 'MS-160' || metric.id === 'MS-165') {
      const group = selectGroup();
      if (!group.length) return undefined;
      if (metric.id === 'MS-165') return group.length;
      const values = group.map(row => number(row.profile, 'marketCap'));
      return values.every(finite) ? values.filter(finite).reduce((a, b) => a + b, 0) : undefined;
    }
    return undefined;
  };
}

export function createMetricEvaluator(input: MetricInputs) {
  const price = priceEvaluator(input);
  const pattern = patternEvaluator([...(input.bars ?? [])]);
  const fundamentals = financialEvaluator(input);
  const holdings = distribution(input);
  const population = populationEvaluator(input);
  const memo = new Map<string, MetricValue | undefined>();
  return function evaluate(id: string): MetricValue | undefined {
    if (memo.has(id)) return memo.get(id);
    const spec = metricById.get(id);
    if (!spec) return undefined;
    // Supplied values are keyed by the canonical metric, including proprietary values. Never use a near-match alias.
    const external = Object.hasOwn(input.supplied ?? {}, id) ? input.supplied?.[id] : undefined;
    const value = external ?? reference(spec, input) ?? fundamentals(spec) ?? price(spec) ?? pattern(spec) ??
      holdings(spec) ?? rating(spec, input) ?? population(spec);
    const clean = typeof value === 'number' && !finite(value) ? undefined : value;
    memo.set(id, clean);
    return clean;
  };
}

export function evaluateMetrics(input: MetricInputs) {
  const evaluate = createMetricEvaluator(input);
  const result: MetricValues = {};
  for (const { id } of metricCatalog) {
    const value = evaluate(id);
    if (value !== undefined) result[id] = value;
  }
  return result;
}
