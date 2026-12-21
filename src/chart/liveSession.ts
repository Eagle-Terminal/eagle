import { eagleFetch } from '../eagleFetch.ts';
// The session in progress for the charts of this page (docs/requirements.md, "Gráfico — intervalos intraday"): one
// routine asks the service once a minute for the 1m bars of every symbol a chart or an indicator shows, all symbols in
// one request, and replaces bars by their time. The bars and the provisional daily stay here, apart from the stored
// history; a chart uses them only while its stored history lacks that session.
import { useEffect, useSyncExternalStore } from 'react';
import type { Bar } from './barAggregation.ts';
import { upsertBars } from './intraday.ts';

export type LiveSession = {
  /** Date of the session (YYYY-MM-DD; New York, or UTC for a crypto pair) and the chart time of its midnight. */
  session: string;
  day: number;
  /** Minutes of the session, after those of the session before it, kept until the stored history has them. */
  bars: Bar[];
  provisional?: Bar;
  /** The provisional daily bar the session before it ended with, for the same wait. */
  previous?: Bar;
  /** Chart time up to which the service has asked Alpaca. */
  through: number;
};

const MAX_SYMBOLS_PER_REQUEST = 40; // MAX_LIVE_SYMBOLS of the service
const OVERLAP_SECONDS = 15 * 60; // Minutes asked again on every refresh, where Alpaca may still correct a bar.
let intervalMs = 60_000;
const held = new Map<string, LiveSession>();
const subscribers = new Map<string, number>();
const listeners = new Set<() => void>();
let snapshot = new Map(held);
let timer: ReturnType<typeof setInterval> | undefined;
let scheduled: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | undefined;
let asked = new Set<string>(); // Symbols of the refresh running or last run.
const answered = new Set<string>(); // Symbols whose first request is over, with or without a session in progress.
const counts = { requests: 0, failures: 0, bars: 0 };

function publish() {
  snapshot = new Map(held);
  for (const listener of listeners) listener();
}

async function request(symbols: string[], after?: number) {
  const params = new URLSearchParams({ symbols: symbols.join(',') });
  if (after !== undefined) params.set('after', String(after));
  counts.requests++;
  const response = await eagleFetch('/api/chart-live?' + params, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('Chart live session unavailable');
  return await response.json() as { session: string | null;
    symbols: Record<string, { session?: string; bars: Bar[]; provisional: Bar | null; through: number }> };
}

/** Asks for every symbol still shown: the ones already held from their last minutes, the new ones from the open. */
async function refresh() {
  const symbols = [...subscribers.keys()];
  asked = new Set(symbols);
  const known = symbols.filter(symbol => held.has(symbol));
  const fresh = symbols.filter(symbol => !held.has(symbol));
  const groups: { symbols: string[]; after?: number }[] = [];
  for (let index = 0; index < fresh.length; index += MAX_SYMBOLS_PER_REQUEST) groups.push({ symbols: fresh.slice(index, index + MAX_SYMBOLS_PER_REQUEST) });
  for (let index = 0; index < known.length; index += MAX_SYMBOLS_PER_REQUEST) {
    const group = known.slice(index, index + MAX_SYMBOLS_PER_REQUEST);
    groups.push({ symbols: group, after: Math.min(...group.map(symbol => held.get(symbol)!.through)) - OVERLAP_SECONDS });
  }
  let changed = false;
  for (const group of groups) {
    try {
      const answer = await request(group.symbols, group.after);
      for (const symbol of group.symbols) {
        const received = answer.symbols[symbol];
        // Each symbol has its own session: a crypto pair's UTC day runs every day, the stocks' only on trading days.
        const session = received?.session ?? answer.session;
        if (!subscribers.has(symbol) || !session || !received) continue; // A closed session stays until the stored history has it.
        const current = held.get(symbol);
        const same = current?.session === session;
        counts.bars += received.bars.length;
        // A new session keeps the minutes and the provisional day of the one before it: a crypto pair's UTC day rolls over
        // at midnight, before the service stores it and the page renews its newest bars.
        held.set(symbol, {
          session, day: Date.parse(session + 'T00:00:00Z') / 1000,
          bars: upsertBars(same ? current.bars : current?.bars.filter(bar => bar.time >= current.day) ?? [], received.bars),
          provisional: received.provisional ?? undefined, previous: same ? current.previous : current?.provisional,
          through: received.through,
        });
        changed = true;
      }
    } catch {
      counts.failures++; // The charts keep what they hold; the next minute asks again.
    }
    for (const symbol of group.symbols) if (subscribers.has(symbol) && !answered.has(symbol)) { answered.add(symbol); changed = true; }
  }
  if (changed) publish();
}

function run() {
  running ??= refresh().finally(() => { running = undefined; });
  return running;
}

function subscribe(symbols: readonly string[]) {
  let added = false;
  for (const symbol of symbols) {
    added ||= !subscribers.has(symbol);
    subscribers.set(symbol, (subscribers.get(symbol) ?? 0) + 1);
  }
  // Charts that mount together share one request.
  // A chart that mounts while a refresh runs is asked for right after it.
  if (added) scheduled ??= setTimeout(() => {
    scheduled = undefined;
    void run().then(() => { if ([...subscribers.keys()].some(symbol => !asked.has(symbol))) void run(); });
  }, 0);
  timer ??= setInterval(() => void run(), intervalMs);
  return () => {
    for (const symbol of symbols) {
      const count = (subscribers.get(symbol) ?? 1) - 1;
      if (count > 0) { subscribers.set(symbol, count); continue; }
      subscribers.delete(symbol);
      answered.delete(symbol);
      if (held.delete(symbol)) publish();
    }
    if (!subscribers.size && timer) { clearInterval(timer); timer = undefined; }
  };
}

const listen = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const read = () => snapshot;

/** The sessions in progress of some symbols, refreshed once a minute while this component shows them. */
export function useLiveSessions(symbols: readonly string[]): ReadonlyMap<string, LiveSession> {
  const id = [...new Set(symbols)].sort().join(',');
  useEffect(() => id ? subscribe(id.split(',')) : undefined, [id]);
  return useSyncExternalStore(listen, read, read);
}

/** Stored bars of a base followed by the bars of the sessions in progress newer than them. */
export function withLiveSession(stored: readonly Bar[], live: LiveSession | undefined, toBase: (minutes: Bar[]) => Bar[]): readonly Bar[] {
  if (!live?.bars.length) return stored;
  const last = stored.at(-1)?.time ?? -Infinity;
  // Buckets of the base, so a bucket the stored history already holds is never added again.
  const newer = toBase(live.bars).filter(bar => bar.time > last);
  return newer.length ? [...stored, ...newer] : stored;
}

/** The daily bars with the provisional bars of the sessions the stored history lacks yet. */
export function withProvisionalDaily(daily: readonly Bar[], live: LiveSession | undefined): readonly Bar[] {
  let out = daily;
  for (const bar of [live?.previous, live?.provisional]) if (bar && bar.time > (out.at(-1)?.time ?? -Infinity)) out = [...out, bar];
  return out;
}

/** Figures for tests and measurements, and the refresh interval (tests). */
export const liveStats = () => ({ ...counts, symbols: subscribers.size, held: held.size,
  minutes: [...held.values()].reduce((sum, item) => sum + item.bars.length, 0), polling: !!timer });
export function configureLiveSessions({ refreshMs = 60_000, reset = false } = {}) {
  intervalMs = refreshMs;
  if (timer) { clearInterval(timer); timer = subscribers.size ? setInterval(() => void run(), intervalMs) : undefined; }
  if (reset) { held.clear(); answered.clear(); Object.assign(counts, { requests: 0, failures: 0, bars: 0 }); publish(); }
}
/** True once the first request for a symbol shown is over: its session in progress, if any, is then held. */
export const liveAnswered = (symbol: string) => answered.has(symbol);
export const refreshLiveSessions = run;
