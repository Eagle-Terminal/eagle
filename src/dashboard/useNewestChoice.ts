import { useCallback, useRef } from 'react';

type Choice = () => Promise<unknown>;

/** Resolves once the page had a frame to show the last change; a hidden window has none, so not later than 100 ms. */
const shown = () => new Promise<void>(done => {
  const timer = setTimeout(done, 100);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { clearTimeout(timer); setTimeout(done); });
});

/**
 * Runs a choice at once. While it is being saved and shown, only the newest of the following ones for the same `key` is
 * kept: a held arrow asks for a ticker every 33 ms, and with several linked charts each takes longer than that to show.
 * In a queue, the page would go on through old tickers after the key is released.
 */
export function useNewestChoice() {
  const running = useRef(new Map<string, Choice | undefined>());
  return useCallback((key: string, choice: Choice) => {
    const waiting = running.current;
    if (waiting.has(key)) { waiting.set(key, choice); return; }
    const run = async (now: Choice) => {
      waiting.set(key, undefined);
      try { await now(); await shown(); } catch { /* the save reports its own failure */ }
      const next = waiting.get(key);
      waiting.delete(key);
      if (next) void run(next);
    };
    void run(choice);
  }, []);
}
