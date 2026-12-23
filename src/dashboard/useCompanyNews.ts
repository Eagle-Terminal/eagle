import { eagleFetch } from '../eagleFetch.ts';
import { useEffect, useState } from 'react';
import { historyPilot, historySymbolFor } from '../chart/historyPilot.ts';
import { MAX_NEWS, validNewsItems } from './news.ts';
import type { NewsItem } from './news.ts';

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
    if (!response.ok) throw new Error('Company news unavailable');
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

export function useCompanyNews(enabled: boolean, symbols: string[] | undefined) {
  const scope = symbols && [...new Set(symbols.filter(symbol =>
    /^[A-Z\d.-]{1,12}$/.test(symbol) && historySymbolFor(symbol)))].sort().join(',');
  const active = historyPilot && enabled && (scope === undefined || scope !== '');
  const key = scope ?? '';
  const [snapshot, setSnapshot] = useState<{ key: string; items: NewsItem[]; status: 'ready' | 'stale' | 'failed' }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const { items, stale } = await loadCompanyNews(key, controller.signal);
        if (!controller.signal.aborted) setSnapshot({ key, items, status: stale ? 'stale' : 'ready' });
      } catch {
        if (!controller.signal.aborted) setSnapshot(previous =>
          ({ key, items: previous?.key === key ? previous.items : EMPTY, status: 'failed' }));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, REFRESH_MS);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, key, attempt]);

  const current = active && snapshot?.key === key ? snapshot : undefined;
  return {
    items: current?.items ?? EMPTY,
    status: !active ? 'idle' : current?.status ?? 'loading',
    retry: () => setAttempt(value => value + 1),
  };
}
