import { eagleFetch } from '../eagleFetch.ts';
// The session in progress for the charts of this page (docs/requirements.md, "Gráfico — intervalos intraday"): one
// routine asks the service once a minute for the 1m bars of every symbol a chart or an indicator shows, all symbols in
// one request, and replaces bars by their time. The bars and the provisional daily stay here, apart from the stored
// history; a chart uses them only while its stored history lacks that session.
import { useEffect, useSyncExternalStore } from 'react';
import type { Bar } from './barAggregation.ts';
import { isCryptoSymbol } from './historyUniverse.ts';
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
let scheduled = false; // A microtask is queued to ask for the symbols not settled yet.
// The request out for each symbol. A symbol has one at a time; other symbols never wait for it.
type Flight = { done?: Promise<void> };
const inFlight = new Map<string, Flight>();
const outcomes = new Map<string, 'answered' | 'failed'>(); // How the last request of each symbol shown ended.
const counts = { requests: 0, failures: 0, bars: 0 };
// Page time during which the service confirmed the stocks have no session: they are not asked for inside it. It is
// measured from the request with the duration the service gave, so the page's calendar and time zone do not matter.
let closed: { from: number; until: number } | undefined;
let wake: ReturnType<typeof setTimeout> | undefined;

function stocksClosed() {
  const at = Date.now();
  return !!closed && at >= closed.from && at < closed.until;
}

/** Asks for the stocks shown again when the closed window ends, without waiting for the next refresh. */
function armWake() {
  clearTimeout(wake);
  wake = undefined;
  if (!closed || !subscribers.size) return;
  wake = setTimeout(() => {
    wake = undefined;
    closed = undefined;
    void run([...subscribers.keys()].filter(symbol => !isCryptoSymbol(symbol)));
  }, Math.min(closed.until - Date.now(), 2 ** 31 - 1));
}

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
    symbols: Record<string, { session?: string; bars: Bar[]; provisional: Bar | null; through: number }>;
    /** Symbols whose session could not be loaded, and how long the stocks stay closed. Older services send neither. */
    failedSymbols?: string[]; nextSessionInMs?: number };
}

/** Asks for some symbols shown: the ones already held from their last minutes, the new ones from the open. */
async function refresh(symbols: string[], flight: Flight) {
  const known = symbols.filter(symbol => held.has(symbol));
  const fresh = symbols.filter(symbol => !held.has(symbol));
  const groups: { symbols: string[]; after?: number }[] = [];
  for (let index = 0; index < fresh.length; index += MAX_SYMBOLS_PER_REQUEST) groups.push({ symbols: fresh.slice(index, index + MAX_SYMBOLS_PER_REQUEST) });
  for (let index = 0; index < known.length; index += MAX_SYMBOLS_PER_REQUEST) {
    const group = known.slice(index, index + MAX_SYMBOLS_PER_REQUEST);
    groups.push({ symbols: group, after: Math.min(...group.map(symbol => held.get(symbol)!.through)) - OVERLAP_SECONDS });
  }
  for (const group of groups) {
    let changed = false;
    // Inside a closed window the stocks are settled without a request; the crypto pairs are always asked for.
    const asked = stocksClosed() ? group.symbols.filter(isCryptoSymbol) : group.symbols;
    const failed = new Set<string>();
    if (asked.length) try {
      const askedAt = Date.now();
      const answer = await request(asked, group.after);
      closed = answer.session === null && answer.nextSessionInMs! > 0
        ? { from: askedAt, until: askedAt + answer.nextSessionInMs! } : undefined;
      armWake();
      for (const symbol of answer.failedSymbols ?? []) failed.add(symbol);
      if (failed.size) counts.failures++;
      for (const symbol of asked) {
        const received = answer.symbols[symbol];
        // Each symbol has its own session: a crypto pair's UTC day runs every day, the stocks' only on trading days.
        const session = received?.session ?? answer.session;
        // A closed session stays until the stored history has it. A symbol dropped while its last minutes were out no
        // longer takes them: alone, they would pass for the whole session.
        if (inFlight.get(symbol) !== flight || !subscribers.has(symbol) || !session || !received) continue;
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
      for (const symbol of asked) failed.add(symbol);
    }
    for (const symbol of group.symbols) {
      if (inFlight.get(symbol) !== flight) continue;
      inFlight.delete(symbol);
      const outcome = failed.has(symbol) ? 'failed' : 'answered';
      if (!subscribers.has(symbol) || outcomes.get(symbol) === outcome) continue;
      outcomes.set(symbol, outcome);
      changed = true;
    }
    if (changed) publish();
  }
}

/** Asks for the symbols with no request out, and resolves once every one of them is answered. */
function run(symbols = [...subscribers.keys()]) {
  const idle = symbols.filter(symbol => !inFlight.has(symbol));
  const waiting = new Set(symbols.flatMap(symbol => inFlight.get(symbol)?.done ?? []));
  if (idle.length) {
    const flight: Flight = {};
    for (const symbol of idle) inFlight.set(symbol, flight);
    flight.done = refresh(idle, flight);
    waiting.add(flight.done);
  }
  return Promise.all(waiting).then(() => {});
}

function subscribe(symbols: readonly string[]) {
  for (const symbol of symbols) subscribers.set(symbol, (subscribers.get(symbol) ?? 0) + 1);
  // Charts that mount together share one request.
  // A chart that mounts while a refresh runs does not wait for it.
  // Only the symbols not settled yet: the others wait for the next refresh. A symbol already shown counts too when it is
  // pending with no request out, as after a reset.
  if (!scheduled && symbols.some(symbol => !outcomes.has(symbol) && !inFlight.has(symbol))) {
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      void run([...subscribers.keys()].filter(symbol => !outcomes.has(symbol)));
    });
  }
  timer ??= setInterval(() => void run(), intervalMs);
  if (!wake && stocksClosed()) armWake();
  return () => {
    for (const symbol of symbols) {
      const count = (subscribers.get(symbol) ?? 1) - 1;
      if (count > 0) { subscribers.set(symbol, count); continue; }
      subscribers.delete(symbol);
      outcomes.delete(symbol);
      // A request out for a symbol not held yet asks for its whole session: a chart that comes back shares it.
      if (held.delete(symbol)) { inFlight.delete(symbol); publish(); }
    }
    if (!subscribers.size && timer) { clearInterval(timer); timer = undefined; }
    if (!subscribers.size) { clearTimeout(wake); wake = undefined; }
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
  if (reset) { closed = undefined; armWake(); held.clear(); outcomes.clear(); inFlight.clear(); Object.assign(counts, { requests: 0, failures: 0, bars: 0 }); publish(); }
}

/**
 * The last request of a symbol shown: none over yet (`pending`), a session in progress held (`session`), no session
 * (`none`), or `failed`, with the minutes held before it, if any, still on the charts.
 */
export type LiveStatus = 'pending' | 'session' | 'none' | 'failed';
export function liveStatus(symbol: string): LiveStatus {
  const outcome = outcomes.get(symbol);
  if (outcome !== 'answered') return outcome ?? 'pending';
  return held.has(symbol) ? 'session' : 'none';
}
/**
 * Asks again for a symbol that failed. `hold` (the user's Retry): it is `pending` again, so an opening waits for this
 * answer, and a symbol still pending is asked anew, its late request ignored.
 */
export function retryLiveSession(symbol: string, hold = false) {
  const outcome = outcomes.get(symbol);
  if (!subscribers.has(symbol) || outcome === 'answered' || !hold && outcome !== 'failed') return;
  if (hold) {
    inFlight.delete(symbol);
    if (outcomes.delete(symbol)) publish();
  }
  void run([symbol]);
}
export const refreshLiveSessions = () => run();
