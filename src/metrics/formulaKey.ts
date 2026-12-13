/** The evaluator still checks the derived ID against the canonical catalog. */
export function metricIdFromFormula(key: string) {
  return /^(LAB_\d+|MS_\d{3})$/.test(key) ? key.replace('_', '-') : undefined;
}
