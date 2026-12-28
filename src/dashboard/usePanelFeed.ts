import { accessSession, eagleFetch } from '../eagleFetch.ts';
import { useEffect, useState } from 'react';
import { keepFeed, recentFeed } from './feedCache.ts';

type Source = string | ((signal: AbortSignal) => Promise<Response>);
type PanelFeed<T> = { source: Source; data?: T; status: 'ready' | 'stale' | 'failed'; denied?: boolean };

// This panel tries a public index when its feed fails and stops only on a refusal. It keeps doing so when the session
// ends, and is then judged by what that index answers.
const PUBLIC_FALLBACK = '/api/research?feed=fear-greed';

/** eagleFetch gave up because the session changed or ended: nothing about the provider. */
export const sessionEnded = (error: unknown) => error instanceof Error &&
  (error.message === 'Eagle session changed' || error.message === 'Invalid Eagle API request');

/** `denied`: the last failure was a refusal (401, 403) or the end of the session, not the provider's. */
export function usePanelFeed<T>(source: Source | undefined, validate: (value: unknown) => value is T, refreshMs = 300_000) {
  const [snapshot, setSnapshot] = useState<PanelFeed<T>>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!source) return;
    const active = source;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const session = accessSession();
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]);
        const response = typeof active === 'string'
          ? await eagleFetch(active, { signal, referrerPolicy: 'same-origin' })
          : await active(signal);
        if (response.status === 401 || response.status === 403) {
          if (!controller.signal.aborted) setSnapshot({ source: active, status: 'failed', denied: true });
          return;
        }
        if (!response.ok) throw new Error('Feed unavailable');
        const value: unknown = await response.json();
        if (!validate(value)) throw new Error('Invalid feed response');
        const stale = typeof value === 'object' && value !== null && 'stale' in value && value.stale === true;
        if (!stale && typeof active === 'string') keepFeed(active, value, session);
        if (!controller.signal.aborted) setSnapshot({ source: active, data: value, status: stale ? 'stale' : 'ready' });
      } catch (error) {
        const denied = sessionEnded(error) && active !== PUBLIC_FALLBACK || undefined;
        if (!controller.signal.aborted) setSnapshot(current =>
          ({ source: active, data: current?.source === active ? current.data : undefined, status: 'failed', denied }));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, refreshMs);
      }
    }
    // `attempt` counts the explicit retries: those always ask again.
    const recent = typeof active === 'string' && attempt === 0 ? recentFeed<unknown>(active, refreshMs) : undefined;
    if (recent && validate(recent.value)) {
      setSnapshot({ source: active, data: recent.value, status: 'ready' });
      timer = setTimeout(refresh, recent.left);
    } else void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [source, validate, refreshMs, attempt]);
  const current = source && snapshot?.source === source ? snapshot : undefined;
  return {
    data: current?.data,
    status: !source ? 'idle' : current?.status ?? 'loading',
    denied: current?.denied,
    retry: () => setAttempt(value => value + 1),
  } as const;
}
