import { eagleFetch } from '../eagleFetch.ts';
import { useEffect, useState } from 'react';

type PanelFeed<T> = { url: string; data?: T; status: 'ready' | 'stale' | 'failed' };

export function usePanelFeed<T>(url: string | undefined, validate: (value: unknown) => value is T, refreshMs = 300_000) {
  const [snapshot, setSnapshot] = useState<PanelFeed<T>>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const activeUrl = url;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await eagleFetch(activeUrl, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]),
          referrerPolicy: 'same-origin',
        });
        if (!response.ok) throw new Error('Feed unavailable');
        const value: unknown = await response.json();
        if (!validate(value)) throw new Error('Invalid feed response');
        const stale = typeof value === 'object' && value !== null && 'stale' in value && value.stale === true;
        if (!controller.signal.aborted) setSnapshot({ url: activeUrl, data: value, status: stale ? 'stale' : 'ready' });
      } catch {
        if (!controller.signal.aborted) setSnapshot(current =>
          ({ url: activeUrl, data: current?.url === activeUrl ? current.data : undefined, status: 'failed' }));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, refreshMs);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, validate, refreshMs, attempt]);
  const current = url && snapshot?.url === url ? snapshot : undefined;
  return {
    data: current?.data,
    status: !url ? 'idle' : current?.status ?? 'loading',
    retry: () => setAttempt(value => value + 1),
  } as const;
}
