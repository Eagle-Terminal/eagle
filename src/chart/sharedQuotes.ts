import { eagleFetch } from '../eagleFetch.ts';
import { dailyRevision, observeDailyRevision } from './dailyRevision.ts';
import { panelRequest } from './panelRequests.ts';
import { historySymbolFor } from './historyUniverse.ts';
import { acceptsQuoteBatch, MAX_QUOTE_FIELDS, MAX_QUOTE_SYMBOLS, MAX_QUOTE_VALUES, profileFields, QUOTE_BATCH_SIZE,
  type QuoteData, type QuoteDemand, type QuoteRow } from '../eagle/quoteSpec.ts';
import { CLASSIFICATION_LEVELS, universeTicker, type UniverseDirectory } from '../eagle/universes.ts';

export type Snapshot = {
  data: QuoteData; missing: string[]; expiresAt: number;
  // Parallel to rows, kept on the client only. One short-lived member must
  // not flush valid peers during a refresh.
  validUntil: number[]; directoryUntil?: number;
};
type Options = { retry?: boolean; signal?: AbortSignal };
type Entry = { row?: QuoteRow; directory?: UniverseDirectory; expiresAt: number; absent?: boolean };
type Page = Map<string, Entry>;
const LEVELS = new Set<string>(CLASSIFICATION_LEVELS);
const directoryKey = 'directory';
const recoveryMs = 30_000;
const cache = new Map<string, Entry>();
const failures = new Map<string, { fields?: string[]; revision: number; expiresAt: number }>();
const recoveries = new Set<(key: string) => void>();

// Demands keep the author's spelling, cache revisions use the service key.
export const quoteSymbol = (ticker: string) => historySymbolFor(ticker.trim().toUpperCase());

export function onQuoteRecovery(listener: (key: string) => void) {
  recoveries.add(listener);
  return () => { recoveries.delete(listener); };
}

// Bound sparse plans by members even when every member has a distinct projection.
const maxPending = 2 * (MAX_QUOTE_SYMBOLS + 1);
let outstanding = 0;
const waiting = new Set<() => void>();

function waitForPage(signal?: AbortSignal) {
  return new Promise<void>(resolve => {
    const resume = () => {
      waiting.delete(resume);
      signal?.removeEventListener('abort', resume);
      resolve();
    };
    waiting.add(resume);
    signal?.addEventListener('abort', resume, { once: true });
  });
}

// The grouped shape crosses the worker boundary. Check the partition and
// count real cells here too, before allowing any request to reach the service.
function normalized({ symbols, fields, directory, groups }: QuoteDemand) {
  if (!Array.isArray(symbols) || !Array.isArray(fields) || typeof directory !== 'boolean' ||
      symbols.length > MAX_QUOTE_SYMBOLS || fields.length > MAX_QUOTE_FIELDS ||
      fields.some(f => typeof f !== 'string' || Object.hasOwn(Object.prototype, f)) ||
      symbols.some(s => typeof s !== 'string' || !s.trim() || s.length > 60)) throw Error('Invalid quote request.');
  symbols = [...new Set(symbols)].sort();
  fields = symbols.length ? [...new Set(fields)].sort() : [];
  if (fields.length && !acceptsQuoteBatch(symbols.slice(0, QUOTE_BATCH_SIZE), fields)) throw Error('Invalid quote columns.');
  const plan = new Map<string, string[]>();
  if (groups === undefined) {
    if (symbols.length * fields.length > MAX_QUOTE_VALUES) throw Error('Invalid quote limit.');
    if (fields.length) for (const ticker of symbols) plan.set(ticker, fields);
  } else {
    if (!Array.isArray(groups) || groups.length > symbols.length) throw Error('Invalid quote groups.');
    const remaining = new Set(symbols), used = new Set<string>();
    let total = 0;
    for (const group of groups) {
      if (!Array.isArray(group?.symbols) || !group.symbols.length || group.symbols.length > remaining.size ||
          !Array.isArray(group.fields) || !group.fields.length || group.fields.length > fields.length ||
          new Set(group.fields).size !== group.fields.length || group.fields.some(f => !fields.includes(f))) {
        throw Error('Invalid quote group.');
      }
      const cols = [...group.fields].sort();
      total += cols.length * group.symbols.length;
      if (total > MAX_QUOTE_VALUES) throw Error('Invalid quote limit.');
      for (const field of cols) used.add(field);
      for (const symbol of group.symbols) {
        if (!remaining.delete(symbol)) throw Error('Invalid quote member.');
        plan.set(symbol, cols);
      }
    }
    if (remaining.size || used.size !== fields.length) throw Error('Incomplete quote groups.');
  }
  return { symbols, plan, directory };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseDirectory(value: unknown): UniverseDirectory {
  if (!record(value) || Object.keys(value).length > MAX_QUOTE_SYMBOLS) throw Error('Invalid directory.');
  const result: UniverseDirectory = {};
  for (const [symbol, row] of Object.entries(value)) {
    if (!/^[A-Z0-9.-]{1,12}$/.test(symbol) || !record(row)) throw Error('Invalid classification.');
    for (const [key, item] of Object.entries(row)) {
      if (!profileFields.has(key) || (LEVELS.has(key)
        ? typeof item !== 'string' || !item.trim() || item.length > 128
        : item !== 0 && item !== 1)) throw Error('Invalid classification.');
    }
    result[universeTicker(symbol)] = row;
  }
  return result;
}

function readRow(row: Record<string, unknown>, fields: string[]): QuoteRow | undefined {
  const { symbol, asOf, values, revision } = row;
  if (revision !== undefined && (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)) return;
  if (typeof symbol !== 'string' || typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
      !Number.isFinite(Date.parse(asOf)) || new Date(asOf).toISOString().slice(0, 10) !== asOf ||
      !record(values) || Object.keys(values).length !== fields.length) return;
  for (const key of fields) {
    const value = values[key];
    if (!Object.hasOwn(values, key) || !(value === null || Number.isFinite(value) ||
        (typeof value === 'string' && value.length <= 256))) return;
  }
  return { symbol, asOf, ...(revision ? { revision } : {}), values: values as QuoteRow['values'] };
}

async function fetchPage(keys: Set<string>, fields: string[], signal: AbortSignal): Promise<Page> {
  const directory = keys.has(directoryKey);
  const url = directory ? '/api/metric-inputs?universe=1' : '/api/chart-history?' +
    new URLSearchParams({ symbols: [...keys].join(','), interval: '1D', fields: fields.join(',') });
  const response = await eagleFetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]) });
  if (!response.ok) throw Error('Market data unavailable.');
  const now = Date.now();
  const ttl = Number(response.headers.get('X-Eagle-History-TTL') ?? NaN);
  const value: unknown = await response.json();
  // Zero is an explicit session boundary, not a missing header. Count
  // decoding time against the validity returned with the response.
  const validTtl = Number.isSafeInteger(ttl) && ttl >= 0;
  if (directory) {
    const life = validTtl ? Math.min(ttl, 300_000) : 300_000;
    return new Map([[directoryKey, { directory: parseDirectory(value), expiresAt: now + life }]]);
  }
  if (!record(value) || !Array.isArray(value.rows) || value.rows.length > QUOTE_BATCH_SIZE) throw Error('Invalid quote page.');
  const expiresAt = now + (validTtl ? Math.min(ttl, 2 ** 31 - 100) : recoveryMs);
  const retry = Number(response.headers.get('X-Eagle-History-Retry'));
  // The missing symbol may trade on another calendar than the valid rows.
  const delayed = Number.isSafeInteger(retry) && retry > 0;
  const retryAt = delayed ? now + Math.min(retry, 900_000) : Math.min(expiresAt, now + recoveryMs);
  const rows = new Map<string, QuoteRow | undefined>();
  for (const row of value.rows) {
    if (!record(row) || typeof row.symbol !== 'string' || !keys.has(row.symbol)) continue;
    rows.set(row.symbol, rows.has(row.symbol) ? undefined : readRow(row, fields));
  }
  const result: Page = new Map();
  for (const key of keys) {
    const row = rows.get(key);
    const absent = delayed && !rows.has(key);
    result.set(key, row ? { row, expiresAt } : { absent, expiresAt: absent ? retryAt : Math.min(retryAt, now + recoveryMs) });
  }
  return result;
}

// Keep successful columns independently of a later failed extension. Only a
// single bounded projection of each version is retained after dispatch.
function remember(key: string, entry: Entry, fields: string[], revision: number) {
  const prior = cache.get(key);
  const old = prior?.row, row = entry.row;
  if (!row && !entry.directory) {
    if (revision !== dailyRevision(key)) { entry.expiresAt = Date.now(); return; }
    failures.delete(key);
    if (failures.size >= MAX_QUOTE_SYMBOLS + 1) failures.delete(failures.keys().next().value!);
    failures.set(key, { fields: entry.absent ? undefined : fields, revision, expiresAt: entry.expiresAt });
    return;
  }
  if (row && old && old.asOf > row.asOf) return;
  if (row && !observeDailyRevision(key, row.revision ?? 0)) return;
  if (row && old && prior.expiresAt > Date.now() && row.asOf === old.asOf &&
      (row.revision ?? 0) === (old.revision ?? 0)) {
    const values = { ...old.values, ...row.values };
    if (Object.keys(values).length <= MAX_QUOTE_FIELDS) {
      entry = { row: { ...row, values }, expiresAt: Math.min(entry.expiresAt, prior.expiresAt) };
    }
  }
  cache.delete(key);
  if (cache.size >= MAX_QUOTE_SYMBOLS + 1) cache.delete(cache.keys().next().value!);
  cache.set(key, entry);
  if (failures.delete(key)) for (const listener of recoveries) listener(key);
}

// Queue one projection per symbol. Until a slot is actually available a later
// panel may widen just that symbol. Only identical projections share a page.
type User = Map<Job, string[]>;
type Flight = { controller: AbortController; jobs: Job[] };
type Job = {
  key: string; fields: string[]; users: Set<User>; flight?: Flight;
  promise: Promise<void>; resolve: () => void; entry?: Entry;
};
const pending = new Map<string, Set<Job>>();
const queued = new Map<string, Set<Job>>();
let running = 0, scheduled = false;

function removeFrom(group: Map<string, Set<Job>>, key: string, job: Job) {
  const set = group.get(key);
  set?.delete(job);
  if (!set?.size) group.delete(key);
}

function project(job: Job, fields: string[]) {
  removeFrom(queued, job.fields.join(','), job);
  job.fields = fields;
  const id = fields.join(',');
  if (!queued.has(id)) queued.set(id, new Set());
  queued.get(id)!.add(job);
}

function finish(job: Job) {
  removeFrom(pending, job.key, job);
  outstanding--;
  job.resolve();
  waiting.values().next().value?.();
}

function leave(user: User) {
  for (const [job] of user) {
    if (!job.users.delete(user)) continue;
    if (job.flight) {
      const { controller, jobs } = job.flight;
      if (jobs.every(item => !item.users.size)) controller.abort();
    } else if (job.users.size) {
      const fields = new Set<string>();
      for (const other of job.users) for (const field of other.get(job)!) fields.add(field);
      if (fields.size !== job.fields.length) project(job, [...fields].sort());
    } else {
      removeFrom(queued, job.fields.join(','), job);
      finish(job);
    }
  }
  user.clear();
}

async function send() {
  const group = queued.values().next().value;
  if (!group) return;
  const flight: Flight = { jobs: [], controller: new AbortController() };
  const keys = new Set<string>(), revisions = new Map<string, number>();
  for (const job of group) {
    job.flight = flight;
    flight.jobs.push(job);
    keys.add(job.key);
    revisions.set(job.key, dailyRevision(job.key));
    removeFrom(queued, job.fields.join(','), job);
    if (flight.jobs.length === QUOTE_BATCH_SIZE) break;
  }
  const fields = flight.jobs[0].fields;
  const page = await fetchPage(keys, fields, flight.controller.signal).catch(() => new Map<string, Entry>());
  for (const job of flight.jobs) {
    if (job.users.size) {
      job.entry = page.get(job.key) ?? { expiresAt: Date.now() + recoveryMs };
      if (job.entry.expiresAt > Date.now()) remember(job.key, job.entry, fields, revisions.get(job.key)!);
    }
    job.users.clear();
    finish(job);
  }
}

function drain() {
  scheduled = false;
  while (queued.size && running < 3) {
    running++;
    void panelRequest(send).finally(() => { running--; drain(); });
  }
}

function schedule() {
  if (!queued.size || scheduled) return;
  scheduled = true;
  queueMicrotask(drain);
}

// A request already on the wire cannot be widened. Subscribe to its overlap
// and request only the remaining columns, with a session check at assembly.
function subscribe(key: string, fields: string[], user: User) {
  const jobs = pending.get(key) ?? new Set<Job>();
  for (const job of jobs) {
    if (job.flight?.controller.signal.aborted) continue;
    const shared = fields.filter(f => job.fields.includes(f));
    if (shared.length || !fields.length) {
      job.users.add(user);
      user.set(job, shared);
      if (shared.length === fields.length) return;
      fields = fields.filter(f => !shared.includes(f));
    }
  }
  // A projection may already be split over several full pages. Remove
  // *all* previously requested fields before widening a compatible job.
  for (const job of jobs) {
    if (job.flight || job.fields.length + fields.length > MAX_QUOTE_FIELDS) continue;
    project(job, [...job.fields, ...fields].sort());
    job.users.add(user);
    user.set(job, [...(user.get(job) ?? []), ...fields]);
    return;
  }
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  const job: Job = { key, fields, users: new Set([user]), promise, resolve };
  user.set(job, fields);
  jobs.add(job);
  pending.set(key, jobs);
  outstanding++;
  project(job, fields);
}

function combine(previous: Entry | undefined, next: Entry) {
  if (!previous) return next;
  const a = previous.row, b = next.row;
  const expiresAt = Math.min(previous.expiresAt, next.expiresAt);
  if (!a || !b) return { expiresAt };
  if (a.asOf !== b.asOf || (a.revision ?? 0) !== (b.revision ?? 0)) return { expiresAt: Date.now() };
  return { expiresAt, row: { ...b, values: { ...a.values, ...b.values } } };
}

export function loadPanelQuotes(demand: QuoteDemand, options: Options = {}): Promise<Snapshot> {
  return loadProjection(demand, options, true);
}

async function loadProjection(demand: QuoteDemand, { retry, signal }: Options, renew: boolean): Promise<Snapshot> {
  signal?.throwIfAborted();
  const { symbols, plan, directory } = normalized(demand);
  const targets = new Map<string, string>();
  const entries: Page = new Map();
  const jobs: User = new Map();
  const bySymbol = new Map<string, string[]>();
  if (directory) bySymbol.set(directoryKey, []);
  for (const [ticker, fields] of plan) {
    const symbol = quoteSymbol(ticker);
    if (!symbol) continue;
    targets.set(ticker, symbol);
    const prior = bySymbol.get(symbol);
    bySymbol.set(symbol, prior ? [...new Set([...prior, ...fields])].sort() : fields);
  }

  let cancel: (() => void) | undefined;
  const release = () => { leave(jobs); cancel?.(); };
  signal?.addEventListener('abort', release, { once: true });
  try {
    for (const [key, fields] of bySymbol) {
      while (outstanding >= maxPending) {
        schedule();
        await waitForPage(signal);
        signal?.throwIfAborted();
      }
      const cached = cache.get(key), revision = dailyRevision(key), now = Date.now();
      let needed = fields;
      if (cached && cached.expiresAt > now && (cached.row?.revision ?? 0) >= revision) {
        entries.set(key, cached);
        if (cached.directory) continue;
        needed = fields.filter(f => !Object.hasOwn(cached.row!.values, f));
        if (!needed.length) continue;
      }
      const failure = failures.get(key);
      if (!retry && failure && failure.expiresAt > now && failure.revision === revision &&
          (!failure.fields || needed.every(f => failure.fields!.includes(f)))) {
        entries.set(key, { expiresAt: failure.expiresAt });
        continue;
      }
      subscribe(key, needed, jobs);
    }
    if (jobs.size) {
      schedule();
      const done = Promise.all([...jobs.keys()].map(job => job.promise));
      if (signal) await Promise.race([done, new Promise<void>(resolve => { cancel = resolve; })]);
      else await done;
      signal?.throwIfAborted();
      for (const job of jobs.keys()) entries.set(job.key, combine(entries.get(job.key), job.entry!));
    }
  } finally {
    signal?.removeEventListener('abort', release);
    release();
  }
  // A slow page can cross a session boundary after another page was
  // cached. Replan once, reusing fresh rows and respecting missing-symbol
  // cooldowns. A second expired result stays partial until recovery.
  const now = Date.now();
  if (renew) for (const entry of entries.values()) {
    if ((entry.row || entry.directory) && entry.expiresAt <= now) return loadProjection(demand, { signal }, false);
  }
  const data: QuoteData = { rows: [] }, missing: string[] = [], validUntil: number[] = [];
  let expiresAt = Infinity, directoryUntil: number | undefined;
  if (directory) {
    const entry = entries.get(directoryKey)!;
    if (entry.directory && entry.expiresAt > now) {
      data.directory = entry.directory;
      directoryUntil = entry.expiresAt;
    } else missing.push('Directory');
    expiresAt = entry.expiresAt > now ? entry.expiresAt : now + recoveryMs;
  }
  for (const ticker of symbols) {
    const fields = plan.get(ticker);
    if (!fields) continue;
    const symbol = targets.get(ticker);
    if (!symbol) { missing.push(ticker); continue; }
    const entry = entries.get(symbol)!;
    const row = entry.row;
    expiresAt = Math.min(expiresAt, entry.expiresAt > now ? entry.expiresAt : now + recoveryMs);
    if (!row || entry.expiresAt <= now || (row.revision ?? 0) < dailyRevision(symbol) || (cache.get(symbol)?.row?.asOf ?? '') > row.asOf) {
      if (row) expiresAt = Math.min(expiresAt, now + recoveryMs);
      missing.push(ticker);
      continue;
    }
    // A caller asking for a subset sees only its own requested columns.
    const values = fields.length === Object.keys(row.values).length ? row.values
      : Object.fromEntries(fields.map(field => [field, row.values[field]]));
    data.rows.push({ ...row, symbol: ticker, values });
    validUntil.push(entry.expiresAt);
  }
  return { data, missing, expiresAt, validUntil, directoryUntil };
}
