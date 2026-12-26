// Loads the charts' bars of the next watchlist tickers before they are chosen, so stepping through a list draws from the
// browser cache. A chart tells which series it needs for the ticker it shows; a watchlist tells its order and the ticker
// chosen in it. The neighbours of that ticker are asked for the same series, the nearest first, ahead in the direction
// of travel. Nothing here pins the cache: a ticker never chosen leaves it like any other unused series.
import { baseline } from '../eagleTimings.ts';
import { useEffect, useRef } from 'react';
import { historyPilot, preloadHistory, withdrawHistory } from './historyPilot.ts';
import { HISTORY_INITIAL_BARS, historySymbolFor, isCryptoSymbol, isHistorySeries } from './historyUniverse.ts';
import type { HistoryInterval } from './historyUniverse.ts';

/** The newest bars of a stored series a chart needs, for the ticker it shows. */
export type SeriesWant = { interval: HistoryInterval; bars: number };

// Chosen by measurement (docs/chart-performance.md): the tickers ahead while the list is walked one by one, and when it
// is run through faster than FAST_STEP_MS per ticker. Until then, only the next one, so a list nobody walks costs little.
const AHEAD_IDLE = 1;
const AHEAD = 3;
const AHEAD_FAST = 5;
const FAST_STEP_MS = 200;
// The browser opens six connections to a host over HTTP/1.1: the chosen ticker always finds one free. The service loads
// four series at a time from Alpaca, hence three at a reading pace; a held key (33 ms per ticker) takes five to keep up.
const MAX_REQUESTS = 3;
const MAX_REQUESTS_FAST = 5;
// Series one step may ask ahead, whatever the number of charts and timeframes on screen.
const MAX_SERIES = 12;
// A deeper window (a chart zoomed far out) is not worth loading for a ticker that may never be shown.
const MAX_BARS = 3000;
const PAUSE_AFTER_FAILURE_MS = 60_000;

let ahead: number | undefined;
const charts = new Map<object, { symbol: string; wants: SeriesWant[] }>();
const lists = new Map<object, { symbols: readonly string[]; selected: string; direction: 1 | -1; depth: number; fast: boolean }>();
type Job = { id: string; symbol: string; interval: HistoryInterval; bars: number };
let queue: Job[] = [];
let requests = MAX_REQUESTS;
let wanted = new Set<string>();
const running = new Map<string, Job>();
let scheduled: ReturnType<typeof setTimeout> | undefined;
let pausedUntil = 0;

/** The tickers to load around the chosen one: those ahead, nearest first, then the one behind. */
export function neighbours(symbols: readonly string[], selected: string, direction: 1 | -1, depth: number) {
  const index = symbols.indexOf(selected);
  if (index < 0 || depth < 1) return [];
  const steps = [...Array.from({ length: depth }, (_, i) => (i + 1) * direction), -direction];
  return steps.map(step => symbols[index + step]).filter(symbol => symbol !== undefined && symbol !== selected);
}

function plan() {
  scheduled = undefined;
  const jobs = new Map<string, Job>();
  const selected = new Set<string>();
  for (const { symbols, selected: ticker, direction, depth } of lists.values()) {
    const own = historySymbolFor(ticker);
    if (!own) continue;
    const wants = [...charts.values()].filter(chart => chart.symbol === own).flatMap(chart => chart.wants);
    for (const want of wants) selected.add(`${own}|${want.interval}`);
    if (document.hidden || Date.now() < pausedUntil) continue;
    for (const next of neighbours(symbols, ticker, direction, ahead ?? depth)) {
      const symbol = historySymbolFor(next);
      // The bars a pair needs are counted on another calendar than a stock's.
      if (!symbol || isCryptoSymbol(symbol) !== isCryptoSymbol(own)) continue;
      for (const { interval, bars } of wants) {
        if (!isHistorySeries(symbol, interval)) continue;
        const id = `${symbol}|${interval}`;
        const known = jobs.get(id);
        if (known) known.bars = Math.max(known.bars, bars);
        else if (jobs.size < MAX_SERIES) jobs.set(id, { id, symbol, interval, bars });
      }
    }
  }
  queue = [...jobs.values()];
  requests = [...lists.values()].some(list => list.fast) ? MAX_REQUESTS_FAST : MAX_REQUESTS;
  wanted = new Set(jobs.keys());
  // What the list has moved away from is withdrawn, unless a chart or a metric waits for it.
  for (const [id, job] of running) if (!wanted.has(id) && !selected.has(id)) withdrawHistory(job.symbol, job.interval);
  drain();
}

function drain() {
  while (running.size < requests) {
    const index = queue.findIndex(job => !running.has(job.id));
    if (index < 0) return;
    const [job] = queue.splice(index, 1);
    running.set(job.id, job);
    void preloadHistory(job.symbol, job.interval, job.bars, () => wanted.has(job.id)).catch((error: { reason?: string }) => {
      if (error?.reason === 'cancelled' || error?.reason === 'stale-revision') return;
      // The service or the provider is refusing work: the charts keep it to themselves for a while.
      pausedUntil = Date.now() + PAUSE_AFTER_FAILURE_MS;
      queue = [];
    }).finally(() => { running.delete(job.id); drain(); });
  }
}

// After the commit and its effects, when the charts of the chosen ticker have asked for their own bars.
const schedule = () => { scheduled ??= setTimeout(plan); };

/** The series a mounted chart needs for the ticker it shows; none while it has no ticker with history. */
export function useChartWants(symbol: string | undefined, wants: readonly SeriesWant[]) {
  const id = symbol && wants.length ? JSON.stringify(wants) : '';
  useEffect(() => {
    if (!id || !symbol) return;
    const chart = {};
    charts.set(chart, { symbol, wants: (JSON.parse(id) as SeriesWant[]).map(({ interval, bars }) =>
      ({ interval, bars: bars > MAX_BARS ? HISTORY_INITIAL_BARS[interval] : bars })) });
    schedule();
    return () => { charts.delete(chart); schedule(); };
  }, [symbol, id]);
}

/** Loads ahead the tickers around `selected` in the order a mounted list shows them. */
export function useSymbolPrefetch(symbols: readonly string[], selected: string | null) {
  const travel = useRef<{ selected: string; index: number; at: number; direction: 1 | -1; walking: boolean }>(undefined);
  const id = historyPilot && selected ? symbols.join(',') : '';
  useEffect(() => {
    if (!id || !selected) return;
    const order = id.split(',');
    const index = order.indexOf(selected);
    if (index < 0) return;
    const previous = travel.current;
    const moved = previous && previous.selected !== selected;
    const at = performance.now();
    // Sorting or filtering the list keeps the direction; only choosing another ticker changes it.
    const direction = !moved ? previous?.direction ?? 1 : index < previous.index ? -1 : 1;
    const fast = !!moved && Math.abs(index - previous.index) === 1 && at - previous.at < FAST_STEP_MS;
    const walking = moved ? Math.abs(index - previous.index) === 1 : !!previous?.walking;
    travel.current = { selected, index, at: moved || !previous ? at : previous.at, direction, walking };
    const list = {};
    lists.set(list, { symbols: order, selected, direction, fast, depth: !walking ? AHEAD_IDLE : fast ? AHEAD_FAST : AHEAD });
    schedule();
    const visibility = () => schedule();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      lists.delete(list);
      schedule();
    };
  }, [id, selected]);
}

/** The pointer went down on a ticker: its bars are asked for before the click that chooses it, in place of `selected`. */
export function prepareSymbol(ticker: string, selected: string | null) {
  const symbol = historySymbolFor(ticker), own = historySymbolFor(selected);
  if (!historyPilot || !symbol || !own || symbol === own || isCryptoSymbol(symbol) !== isCryptoSymbol(own)) return;
  for (const chart of charts.values()) if (chart.symbol === own) for (const { interval, bars } of chart.wants) {
    if (isHistorySeries(symbol, interval)) void preloadHistory(symbol, interval, bars, () => true).catch(() => {});
  }
}

// Only a settled, exact ticker in the chart's own search. One head per open dialog,
// with no live subscription, daily study fan-out or older pages for unchosen symbols.
export function useSearchHead(query: string, ticker: string | undefined, current: string | undefined, interval: HistoryInterval | undefined) {
  const sent = useRef(false);
  useEffect(() => {
    if (baseline || !historyPilot || !interval || !ticker || sent.current ||
        ticker.length < 3 || query.trim().toUpperCase() !== ticker) return;
    const symbol = historySymbolFor(ticker);
    if (!symbol || historySymbolFor(current) === symbol || !isHistorySeries(symbol, interval)) return;
    const timer = setTimeout(() => {
      if (document.hidden || Date.now() < pausedUntil || running.size >= MAX_REQUESTS) return;
      sent.current = true;
      void preloadHistory(symbol, interval, 1, () => !document.hidden).catch(() => {
        // A speculative failure must not block a real selection.
        pausedUntil = Date.now() + PAUSE_AFTER_FAILURE_MS;
      });
    }, 140);
    return () => clearTimeout(timer);
  }, [query, ticker, current, interval]);
}

/** Sets how many tickers are loaded ahead (0 turns it off), or restores the default (tests and measurements). */
export function configurePrefetch(depth?: number) {
  ahead = depth;
  pausedUntil = 0;
}
