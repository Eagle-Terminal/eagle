import type { CompanyData } from './marketData.ts';

export const INDUSTRY_LEVELS = { sector: 'Sector', industryGroup: 'Group', industry: 'Industry', subIndustry: 'Sub-Industry' } as const;
export type IndustryLevel = keyof typeof INDUSTRY_LEVELS;
export const INDUSTRY_PERIODS = {
  '1D': '1 Day', '1W': '1 Week', '1M': '1 Month', '3M': '3 Month', '6M': '6 Month', '12M': '12 Month',
} as const;
export type IndustryPeriod = keyof typeof INDUSTRY_PERIODS;
export const industryLevels = Object.keys(INDUSTRY_LEVELS) as IndustryLevel[];
export const industryPeriods = Object.keys(INDUSTRY_PERIODS) as IndustryPeriod[];

export type IndustryRanksSettings = {
  level: IndustryLevel;
  mode: 'rank' | 'change';
  columns: IndustryPeriod[];
  sort: IndustryPeriod;
};
export const defaultIndustryRanks: IndustryRanksSettings = {
  level: 'sector', mode: 'rank', columns: ['1M', '3M', '6M', '12M'], sort: '1M',
};

type GroupScores = Record<string, Partial<Record<IndustryPeriod, number>>>;
export type IndustryScores = Partial<Record<IndustryLevel, GroupScores>>;
export type IndustryRankHistory = { current: IndustryScores; previous?: IndustryScores };

export function validIndustryRanks(settings: IndustryRanksSettings) {
  return !!settings && industryLevels.includes(settings.level) &&
    (settings.mode === 'rank' || settings.mode === 'change') && industryPeriods.includes(settings.sort) &&
    Array.isArray(settings.columns) && settings.columns.length <= industryPeriods.length &&
    settings.columns.every(column => industryPeriods.includes(column)) && new Set(settings.columns).size === settings.columns.length;
}

export function validIndustryRankHistory(value: IndustryRankHistory) {
  const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
  function validSnapshot(snapshot: IndustryScores) {
    return record(snapshot) && Object.entries(snapshot).every(([level, groups]) =>
      Object.hasOwn(INDUSTRY_LEVELS, level) && record(groups) && Object.entries(groups).every(([name, scores]) =>
        !!name.trim() && record(scores) && Object.entries(scores).every(([period, score]) =>
          Object.hasOwn(INDUSTRY_PERIODS, period) && Number.isFinite(score))));
  }
  return record(value) && validSnapshot(value.current) && (value.previous === undefined || validSnapshot(value.previous));
}

type RankCell = { rank: number; change?: number; total: number };

export type IndustryRow = { name: string; symbols: string[]; cells: Partial<Record<IndustryPeriod, RankCell>> };

export function industryMembers(companies: Record<string, CompanyData>, level: IndustryLevel) {
  const groups = new Map<string, string[]>();
  for (const [symbol, company] of Object.entries(companies)) {
    const name = company[level];
    if (!name) continue;
    const group = groups.get(name);
    if (group) group.push(symbol);
    else groups.set(name, [symbol]);
  }
  return groups;
}

function positions(scores: GroupScores | undefined, period: IndustryPeriod) {
  const sorted = Object.entries(scores ?? {}).flatMap(([name, readings]) => {
    const score = readings[period];
    return score === undefined || !Number.isFinite(score) ? [] : [{ name, score }];
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const ranks = new Map<string, number>();
  let rank = 0;
  sorted.forEach(({ name, score }, index) => {
    if (index === 0 || score !== sorted[index - 1].score) rank = index + 1;
    ranks.set(name, rank);
  });
  return ranks;
}

export function industryRows(companies: Record<string, CompanyData>, history: IndustryRankHistory, settings: IndustryRanksSettings) {
  const groups = industryMembers(companies, settings.level);
  const current = history.current[settings.level];
  const previous = history.previous?.[settings.level];
  const names = new Set([...groups.keys(), ...Object.keys(current ?? {})]);
  const rows: IndustryRow[] = Array.from(names, name => ({ name, symbols: groups.get(name) ?? [], cells: {} }));
  for (const period of new Set([...settings.columns, settings.sort])) {
    const ranks = positions(current, period);
    const earlier = positions(previous, period);
    for (const row of rows) {
      const rank = ranks.get(row.name);
      if (rank === undefined) continue;
      const previousRank = earlier.get(row.name);
      row.cells[period] = { rank, change: previousRank === undefined ? undefined : previousRank - rank, total: ranks.size };
    }
  }

  return rows.sort((a, b) => {
    const left = a.cells[settings.sort];
    const right = b.cells[settings.sort];
    if (settings.mode === 'change') {
      const change = (right?.change ?? -Infinity) - (left?.change ?? -Infinity);
      if (change) return change;
    }
    const rank = (left?.rank ?? Infinity) - (right?.rank ?? Infinity);
    return rank || a.name.localeCompare(b.name);
  });
}

/** Equal-weight closed-session returns for the classified members, with a matching previous-session comparison.
 * Assets without the complete requested horizon do not contribute. The input is the shared daily snapshot. */
export function dailyIndustryScores(companies: Record<string, CompanyData>, bars: import('./marketBreadth.ts').BreadthHistory): IndustryRankHistory {
  const horizons: Record<IndustryPeriod, number> = { '1D': 1, '1W': 5, '1M': 21, '3M': 63, '6M': 126, '12M': 252 };
  const latest = Object.values(bars).reduce((date, history) => (history.at(-1)?.date ?? '') > date ? history.at(-1)!.date : date, '');
  const snapshot = (offset: number): IndustryScores => Object.fromEntries(industryLevels.map(level => [level,
    Object.fromEntries([...industryMembers(companies, level)].map(([name, members]) => [name,
      Object.fromEntries(industryPeriods.flatMap(period => {
        const values = members.flatMap(symbol => {
          const history = bars[symbol];
          if (!history || history.at(-1)?.date !== latest) return [];
          const end = history.at(-1 - offset), start = history.at(-1 - offset - horizons[period]);
          return end && start && start.close > 0 ? [100 * (end.close / start.close - 1)] : [];
        });
        return values.length ? [[period, values.reduce((sum, value) => sum + value, 0) / values.length]] : [];
      }))]))]));
  return { current: snapshot(0), previous: snapshot(1) };
}