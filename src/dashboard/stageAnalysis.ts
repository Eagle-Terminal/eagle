import type { CompanyData } from './marketData.ts';
import type { DailyMarketBar, DailyMarketHistory } from './newHighsLows.ts';

export const stages = [1, 2, 3, 4] as const;
export const stageLevels = {
  sector: 'Sector', industryGroup: 'Group', industry: 'Industry', subIndustry: 'Sub-industry',
} as const;
export const stageDisplays = {
  percent: 'Percentage', count: 'Count', both: 'Count and percentage',
} as const;

export type Stage = typeof stages[number];
export type StageLevel = keyof typeof stageLevels;
export type StageSort = { key: 'name' | Stage; order: 'asc' | 'desc' };
export type StageAnalysisSettings = {
  level: StageLevel;
  display: keyof typeof stageDisplays;
  visible: Stage[];
  sort: StageSort;
};
export type StageMember = { symbol: string; stage?: Stage; change?: number };
export type StageRow = { name: string; members: StageMember[]; counts: Record<Stage, number> };

export const defaultStageAnalysis: StageAnalysisSettings = {
  level: 'sector', display: 'percent', visible: [...stages], sort: { key: 2, order: 'desc' },
};

const isStage = (value: Stage) => stages.includes(value);

export function validStageAnalysis(settings: StageAnalysisSettings) {
  return Boolean(settings && Object.hasOwn(stageLevels, settings.level) && Object.hasOwn(stageDisplays, settings.display) &&
    Array.isArray(settings.visible) && settings.visible.length > 0 && settings.visible.every(isStage) &&
    new Set(settings.visible).size === settings.visible.length &&
    settings.sort && (settings.sort.key === 'name' || isStage(settings.sort.key)) &&
    (settings.sort.order === 'asc' || settings.sort.order === 'desc'));
}

function recordWeeklyClose(closes: Map<number, number>, { date, close }: DailyMarketBar) {
  const week = Math.floor((Date.parse(date) / 86_400_000 + 3) / 7);
  if (Number.isFinite(week) && Number.isFinite(close) && close > 0) closes.set(week, close);
}

// The Lab's four-stage Weinstein approximation uses the last available close of each ISO week.
function classifyWeeklyCloses(prices: number[]): Stage | undefined {
  if (prices.length < 43) return undefined;
  const average = (offset: number) => prices.slice(prices.length - 30 - offset, prices.length - offset)
    .reduce((sum, close) => sum + close, 0) / 30;
  const mean = average(0);
  const slope = mean / average(4) - 1;
  const close = prices.at(-1)!;
  if (slope > .01) return close > mean ? 2 : 3;
  if (slope < -.01) return close < mean ? 4 : 1;
  return mean >= average(13) ? 3 : 1;
}

const latestStage = new WeakMap<readonly DailyMarketBar[], Stage | undefined>();
const stageSeries = new WeakMap<readonly DailyMarketBar[], { date: string; stage: Stage | undefined }[]>();

export function classifyStage(bars: readonly DailyMarketBar[]): Stage | undefined {
  if (latestStage.has(bars)) return latestStage.get(bars);
  const closes = new Map<number, number>();
  for (const bar of bars) recordWeeklyClose(closes, bar);
  const stage = classifyWeeklyCloses([...closes.values()]);
  latestStage.set(bars, stage);
  return stage;
}

export function stageHistory(bars: readonly DailyMarketBar[]) {
  const cached = stageSeries.get(bars);
  if (cached) return cached;
  const closes = new Map<number, number>();
  const points = bars.map(bar => {
    recordWeeklyClose(closes, bar);
    return { date: bar.date, stage: classifyWeeklyCloses([...closes.values()]) };
  });
  stageSeries.set(bars, points);
  latestStage.set(bars, points.at(-1)?.stage);
  return points;
}

export function stageMembers(bars: DailyMarketHistory): StageMember[] {
  return Object.entries(bars).map(([symbol, history]) => {
    const last = history.at(-1);
    const previous = history.at(-2);
    const change = last && previous && previous.close > 0 ? (last.close / previous.close - 1) * 100 : undefined;
    return { symbol, stage: classifyStage(history), change };
  });
}

export function stageDistribution(name: string, members: StageMember[]): StageRow {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const member of members) if (member.stage !== undefined) counts[member.stage]++;
  return { name, members, counts };
}

export function stageRows(members: StageMember[], companies: Record<string, CompanyData>, level: StageLevel): StageRow[] {
  const groups = new Map<string, StageMember[]>();
  for (const member of members) {
    const name = companies[member.symbol]?.[level] || 'Unclassified';
    const group = groups.get(name);
    if (group) group.push(member);
    else groups.set(name, [member]);
  }
  return Array.from(groups, ([name, group]) => stageDistribution(name, group));
}

export function stageShare(row: StageRow, stage: Stage) {
  return row.members.length ? row.counts[stage] / row.members.length : 0;
}
