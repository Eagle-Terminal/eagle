import { useEffect, useState } from 'react';
import type { Bar } from './demoBars.ts';

export const historyPilot = import.meta.env?.EAGLE_HISTORY_PILOT === true;
export const historySymbols = ['AAPL', 'MSFT'] as const;
export const historyIntervals = ['1D', '1h'] as const;
export type HistorySymbol = typeof historySymbols[number];
export type HistoryInterval = typeof historyIntervals[number];
export type HistoryBatch = Record<HistorySymbol, Bar[]>;

const batches = new Map<HistoryInterval, { expiresAt: number; bars: HistoryBatch }>();
const inFlight = new Map<HistoryInterval, Promise<HistoryBatch>>();
// Charts showing the same interval, told when any of them loads its batch (for example after a Retry).
const listeners = new Map<HistoryInterval, Set<(bars: HistoryBatch) => void>>();
export const emptyBars: Bar[] = [];

function requestHistory(interval: HistoryInterval) {
  const pending = inFlight.get(interval);
  if (pending) return pending;
  const request = fetch('/api/chart-history?' + new URLSearchParams({ interval }), {
    signal: AbortSignal.timeout(20_000),
  }).then(async response => {
    if (!response.ok) throw new Error('Chart history unavailable');
    const bars: HistoryBatch = await response.json();
    const ttl = Number(response.headers.get('X-Eagle-History-TTL'));
    batches.set(interval, { expiresAt: Date.now() + ttl, bars });
    listeners.get(interval)?.forEach(listener => listener(bars));
    return bars;
  }).finally(() => inFlight.delete(interval));
  inFlight.set(interval, request);
  return request;
}

export function useChartHistory(interval?: HistoryInterval) {
  const [result, setResult] = useState<{ interval: HistoryInterval; bars?: HistoryBatch; error?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!interval) return;
    let active = true;
    const receive = (bars: HistoryBatch) => { if (active) setResult({ interval, bars }); };
    const subscribers = listeners.get(interval) ?? new Set();
    listeners.set(interval, subscribers.add(receive));
    const cached = batches.get(interval);
    if (cached && cached.expiresAt > Date.now()) {
      setResult({ interval, bars: cached.bars });
    } else {
      batches.delete(interval);
      setResult({ interval });
      // Success reaches this chart through `receive`, like every other chart on the interval.
      void requestHistory(interval).catch(() => { if (active) setResult({ interval, error: true }); });
    }
    return () => {
      active = false;
      subscribers.delete(receive);
      if (!subscribers.size && listeners.get(interval) === subscribers) listeners.delete(interval);
    };
  }, [interval, attempt]);
  // A render for a new interval cannot use data from the previous effect.
  const current = result?.interval === interval ? result : undefined;
  const cached = interval && batches.get(interval);
  const bars = cached && cached.expiresAt > Date.now() ? cached.bars : current?.bars;
  return { bars, error: !bars && current?.error === true, retry: () => setAttempt(value => value + 1) };
}
