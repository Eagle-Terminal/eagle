import { useCallback, useEffect, useMemo, useState } from 'react';
import { dailyRevision, onDailyRevision } from '../chart/dailyRevision.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import { loadPanelQuotes, onQuoteRecovery, type Snapshot } from '../chart/sharedQuotes.ts';
import type { QuoteDemand } from '../eagle/quoteSpec.ts';

export { loadPanelQuotes };

const empty: string[] = [];
export function usePanelQuotes(d?: QuoteDemand) {
  const key = useMemo(() => d && JSON.stringify({
    symbols: [...new Set(d.symbols)].sort(), fields: [...new Set(d.fields)].sort(), directory: d.directory, groups: d.groups,
  }), [d]);
  const [attempt, setAttempt] = useState<{ retry?: boolean; key?: string }>({});
  const retry = useCallback(() => setAttempt({ retry: true, key }), [key]);
  const [result, setResult] = useState<Snapshot & { key: string; attempt: typeof attempt }>();
  useEffect(() => {
    if (!key) { setResult(undefined); return; }
    const controller = new AbortController();
    const { signal } = controller;
    void loadPanelQuotes(JSON.parse(key), { signal, retry: attempt.key === key && attempt.retry }).then(snapshot => {
      if (!signal.aborted) setResult({ ...snapshot, key, attempt });
    }, () => {
      if (!signal.aborted) setResult({ key, attempt, data: { rows: [] }, missing: ['Invalid quote request'], expiresAt: Infinity });
    });
    return () => controller.abort();
  }, [key, attempt]);
  const current = result?.key === key ? result : undefined;
  const loading = !!key && current?.attempt !== attempt;
  useEffect(() => {
    if (!current || loading) return;
    const revisions = new Map(current.data.rows.map(row => [historySymbolFor(row.symbol), row.revision ?? 0]));
    const missing = new Set(current.missing.map(ticker => ticker === 'Directory' ? 'directory' : historySymbolFor(ticker)));
    for (const symbol of missing) if (symbol) revisions.set(symbol, dailyRevision(symbol));
    for (const [symbol, revision] of revisions) {
      if (symbol && revision < dailyRevision(symbol)) { setAttempt({}); return; }
    }
    const stop = onDailyRevision((symbol, revision) => {
      if ((revisions.get(symbol) ?? Infinity) < revision) setAttempt({});
    });
    const recovered = missing.size && onQuoteRecovery(symbol => {
      if (missing.has(symbol)) setAttempt({});
    });
    return () => { stop(); if (recovered) recovered(); };
  }, [current, loading]);
  useEffect(() => {
    if (!current || loading || !Number.isFinite(current.expiresAt) || typeof window === 'undefined') return;
    const refresh = () => {
      if (!document.hidden && Date.now() >= current.expiresAt) setAttempt({});
    };
    const timer = setTimeout(refresh, Math.max(100, current.expiresAt - Date.now() + 10));
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [current, loading]);
  return useMemo(() => ({ data: current?.data, missing: current?.missing ?? empty, loading, retry }), [current, loading, retry]);
}
