import { accessSession, eagleFetch } from '../eagleFetch.ts';
import { useEffect, useState } from 'react';
import { historyPilot, historySymbolFor } from '../chart/historyPilot.ts';
import { MAX_NEWS, validNewsItems } from './news.ts';
import type { NewsItem } from './news.ts';
import { sessionEnded } from './usePanelFeed.ts';
import { keepFeed, recentFeed } from './feedCache.ts';

const EMPTY: NewsItem[] = [];
const REFRESH_MS = 120_000;
const SYMBOLS_PER_REQUEST = 50;

async function loadCompanyNews(scope: string, signal: AbortSignal) {
  const symbols = scope ? scope.split(',') : [];
  const items = new Map<string, NewsItem>();
  let stale = false;
  for (let offset = 0; offset < Math.max(1, symbols.length); offset += SYMBOLS_PER_REQUEST) {
    const batch = symbols.slice(offset, offset + SYMBOLS_PER_REQUEST);
    const query = batch.length ? '?' + new URLSearchParams({ symbols: batch.join(',') }) : '';
    const response = await eagleFetch('/api/news' + query, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(22_000)]),
    });
    if (!response.ok) throw new Error('Company news unavailable', { cause: response.status });
    const data = await response.json();
    if (!validNewsItems(data?.items)) throw new Error('Invalid company news response');
    for (const item of data.items) {
      if (item.feed === 'companies') items.set(item.id, item);
    }
    stale ||= data.stale === true;
  }
  return {
    items: [...items.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, MAX_NEWS),
    stale,
  };
}

const refused = (error: unknown) => sessionEnded(error) ||
  error instanceof Error && (error.cause === 401 || error.cause === 403);

/** `denied`: the last failure was a refusal or the end of the session. The panel shows it like any other. */
export function useCompanyNews(enabled: boolean, symbols: string[] | undefined) {
  const scope = symbols && [...new Set(symbols.filter(symbol =>
    /^[A-Z\d.-]{1,12}$/.test(symbol) && historySymbolFor(symbol)))].sort().join(',');
  const active = historyPilot && enabled && (scope === undefined || scope !== '');
  const key = scope ?? '';
  const [snapshot, setSnapshot] = useState<{ key: string; items: NewsItem[]; status: 'ready' | 'stale' | 'failed'; denied?: boolean }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      const session = accessSession();
      try {
        const { items, stale } = await loadCompanyNews(key, controller.signal);
        if (!stale) keepFeed('news:' + key, items, session);
        if (!controller.signal.aborted) setSnapshot({ key, items, status: stale ? 'stale' : 'ready' });
      } catch (error) {
        if (!controller.signal.aborted) setSnapshot(previous =>
          ({ key, items: previous?.key === key ? previous.items : EMPTY, status: 'failed', denied: refused(error) }));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, REFRESH_MS);
      }
    }
    const recent = attempt === 0 ? recentFeed<NewsItem[]>('news:' + key, REFRESH_MS) : undefined;
    if (recent) {
      setSnapshot({ key, items: recent.value, status: 'ready' });
      timer = setTimeout(refresh, recent.left);
    } else void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, key, attempt]);

  const current = active && snapshot?.key === key ? snapshot : undefined;
  return {
    items: current?.items ?? EMPTY,
    status: !active ? 'idle' : current?.status ?? 'loading',
    denied: current?.denied,
    retry: () => setAttempt(value => value + 1),
  };
}
