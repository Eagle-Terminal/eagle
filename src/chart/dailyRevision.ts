// A daily row and the chart that supplied it must refer to the same split
// adjustment. Keep version metadata only, never duplicate the candle cache.
const revisions = new Map<string, number>();
const listeners = new Set<(symbol: string, revision: number) => void>();

export function dailyRevision(symbol: string) {
  return revisions.get(symbol) ?? 0;
}

export function observeDailyRevision(symbol: string, revision: number) {
  if (!Number.isSafeInteger(revision) || revision < dailyRevision(symbol)) return false;
  if (revision !== dailyRevision(symbol)) {
    revisions.set(symbol, revision);
    for (const listener of listeners) listener(symbol, revision);
  }
  return true;
}

export function onDailyRevision(listener: (symbol: string, revision: number) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resetDailyRevisions() {
  revisions.clear();
}
