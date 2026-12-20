import { useCallback, useEffect, useMemo, useState } from 'react';
import { dailyRevision, onDailyRevision } from '../chart/dailyRevision.ts';
import { loadPanelQuotes, onQuoteRecovery, quoteSymbol, type Snapshot } from '../chart/sharedQuotes.ts';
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
      if (!signal.aborted) setResult({ key, attempt, data: { rows: [] }, missing: ['Invalid quote request'], expiresAt: Infinity, validUntil: [] });
    });
    return () => controller.abort();
  }, [key, attempt]);
  const current = result?.key === key ? result : undefined;
  const loading = !!key && current?.attempt !== attempt;
  // Keep the valid subset visible during recovery. A revision or another
  // expiration while a page is in flight must not restart that request.
  const [check, setCheck] = useState(0);
  const refresh = useCallback(() => {
    if (loading) setCheck(value => value + 1);
    else setAttempt({});
  }, [loading]);
  const visible = useMemo(() => {
    if (!current) return;
    const now = Date.now();
    const directory = (current.directoryUntil ?? 0) > now ? current.data.directory : undefined;
    let expiresAt = directory ? current.directoryUntil! : Infinity;
    const rows = current.data.rows.filter((row, i) => {
      const symbol = quoteSymbol(row.symbol);
      if (current.validUntil[i] <= now || (symbol && (row.revision ?? 0) < dailyRevision(symbol))) return false;
      expiresAt = Math.min(expiresAt, current.validUntil[i]);
      return true;
    });
    const data = rows.length === current.data.rows.length && directory === current.data.directory
      ? current.data : { rows, directory };
    return { data, expiresAt };
  }, [current, attempt, check]);
  useEffect(() => {
    if (!current || !visible) return;
    if (!loading && visible.data !== current.data) { refresh(); return; }
    const revisions = new Map(visible.data.rows.map(row => [quoteSymbol(row.symbol), row.revision ?? 0]));
    const missing = new Set(current.missing.map(ticker => ticker === 'Directory' ? 'directory' : quoteSymbol(ticker)));
    for (const symbol of missing) if (symbol) revisions.set(symbol, dailyRevision(symbol));
    for (const [symbol, revision] of revisions) {
      if (symbol && revision < dailyRevision(symbol)) { refresh(); return; }
    }
    const stop = onDailyRevision((symbol, revision) => {
      if ((revisions.get(symbol) ?? Infinity) < revision) refresh();
    });
    const recovered = !loading && missing.size && onQuoteRecovery(symbol => {
      if (missing.has(symbol)) setAttempt({});
    });
    return () => { stop(); if (recovered) recovered(); };
  }, [current, visible, loading, refresh]);
  const expiresAt = loading ? visible?.expiresAt : current?.expiresAt;
  useEffect(() => {
    if (expiresAt === undefined || !Number.isFinite(expiresAt) || typeof window === 'undefined') return;
    const checkExpiry = () => {
      if (!document.hidden && Date.now() >= expiresAt) refresh();
    };
    const timer = setTimeout(checkExpiry, Math.max(0, expiresAt - Date.now()));
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [expiresAt, refresh]);
  return useMemo(() => ({ data: visible?.data, missing: current?.missing ?? empty, loading, retry }),
    [visible, current, loading, retry]);
}
