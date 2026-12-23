export const WATCH_COLOR_CONDITIONS = {
  gt: 'Greater than',
  gte: 'At least',
  eq: 'Equal to',
  lte: 'At most',
  lt: 'Less than',
} as const;

export const WATCH_COLOR_RULE_LIMIT = 12;
export type WatchComparison = { condition: keyof typeof WATCH_COLOR_CONDITIONS; threshold: number };
export type WatchColorRule = WatchComparison & { color: string };

export function validWatchComparison(rule: WatchComparison) {
  return !!rule && Object.hasOwn(WATCH_COLOR_CONDITIONS, rule.condition) && Number.isFinite(rule.threshold);
}

export function validWatchColorRules(rules: unknown): rules is WatchColorRule[] {
  return Array.isArray(rules) && rules.length <= WATCH_COLOR_RULE_LIMIT && rules.every(rule =>
    validWatchComparison(rule) &&
    typeof rule.color === 'string' && /^#[0-9a-f]{6}$/i.test(rule.color));
}

export function watchComparisonMatches({ condition, threshold }: WatchComparison, value: number) {
  switch (condition) {
    case 'gt': return value > threshold;
    case 'gte': return value >= threshold;
    case 'eq': return value === threshold;
    case 'lte': return value <= threshold;
    case 'lt': return value < threshold;
  }
}

export function watchRuleColor(rules: readonly WatchColorRule[], value: number) {
  return rules.find(rule => watchComparisonMatches(rule, value))?.color;
}
