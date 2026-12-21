/** The evaluator still checks the derived ID against the canonical catalog. */
export function metricIdFromFormula(key: string) {
  return /^(LAB_\d+|MS_\d{3})$/.test(key) ? key.replace('_', '-') : undefined;
}

// The Screener also accepts its short field names. Keep this translation
// local to watch formulas so charts and saved metric profiles retain their IDs.
export const watchAliases = {
  MARKET_CAP: 'LAB-10003', DIVIDEND_YIELD: 'LAB-20250', EPS: 'MS-037', RS: 'MS-003',
} as const;
export const watchMetricId = (name: string) => Object.hasOwn(watchAliases, name)
  ? watchAliases[name as keyof typeof watchAliases] : metricIdFromFormula(name);
