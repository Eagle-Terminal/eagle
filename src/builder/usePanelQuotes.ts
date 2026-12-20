import { useCallback, useEffect, useMemo, useState } from 'react';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import { acceptsQuoteBatch, MAX_QUOTE_FIELDS, MAX_QUOTE_SYMBOLS, MAX_QUOTE_VALUES, profileFields, QUOTE_BATCH_SIZE,
  type QuoteData, type QuoteDemand, type QuoteRow } from '../eagle/quoteSpec.ts';
import { universeTicker, type UniverseDirectory } from '../eagle/universes.ts';

type Snapshot = { data: QuoteData; missing: string[]; expiresAt: number };
type Options = { retry?: boolean; signal?: AbortSignal };
type Entry = { row?: QuoteRow; directory?: UniverseDirectory; expiresAt: number };
type Page = Map<string, Entry>;
type Job = { controller: AbortController; users: number; settled: boolean; promise: Promise<Page> };
const directoryKey = 'directory';
const recoveryMs = 30_000;
const cache = new Map<string, Entry>();
const pending = new Map<string, Job>();
const queue: (() => void)[] = [];
let running = 0;

// Share individual rows across differently ordered, overlapping lists. Match
// projections exactly, so columns from different daily sessions never mix.
function normalized({ symbols, fields, directory }: QuoteDemand): QuoteDemand {
  if (!Array.isArray(symbols) || !Array.isArray(fields) || typeof directory !== 'boolean' ||
      symbols.length > MAX_QUOTE_SYMBOLS || fields.length > MAX_QUOTE_FIELDS ||
      fields.some(f => typeof f !== 'string' || Object.hasOwn(Object.prototype, f)) ||
      symbols.some(s => typeof s !== 'string' || !s.trim() || s.length > 60)) throw Error('Invalid quote request.');
  symbols = [...new Set(symbols)].sort();
  // An index/sector query may have columns but no members until the first
  // directory response. It must not send an empty quote batch.
  fields = symbols.length ? [...new Set(fields)].sort() : [];
  if (symbols.length * fields.length > MAX_QUOTE_VALUES || (fields.length &&
      !acceptsQuoteBatch(symbols.slice(0, QUOTE_BATCH_SIZE), fields))) {
    throw Error('Invalid quote columns or limit.');
  }
  return { symbols, fields, directory };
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
      if (!profileFields.has(key) || (key === 'sector' || key === 'industry'
        ? typeof item !== 'string' || !item.trim() || item.length > 128
        : item !== 0 && item !== 1)) throw Error('Invalid classification.');
    }
    result[universeTicker(symbol)] = row;
  }
  return result;
}

function readRow(row: Record<string, unknown>, fields: string[]): QuoteRow | undefined {
  const { symbol, asOf, values } = row;
  if (typeof symbol !== 'string' || typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
      !Number.isFinite(Date.parse(asOf)) || new Date(asOf).toISOString().slice(0, 10) !== asOf ||
      !record(values) || Object.keys(values).length !== fields.length) return;
  for (const key of fields) {
    const value = values[key];
    if (!Object.hasOwn(values, key) || !(value === null || Number.isFinite(value) ||
        (typeof value === 'string' && value.length <= 256))) return;
  }
  return { symbol, asOf, values: values as QuoteRow['values'] };
}

async function fetchPage(keys: Map<string, string>, fields: string[], signal: AbortSignal): Promise<Page> {
  const directory = keys.has(directoryKey);
  const url = directory ? '/api/metric-inputs?universe=1' : '/api/chart-history?' +
    new URLSearchParams({ symbols: [...keys.keys()].join(','), interval: '1D', fields: fields.join(',') });
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]) });
  if (!response.ok) throw Error('Market data unavailable.');
  const value: unknown = await response.json();
  if (directory) return new Map([[directoryKey, { directory: parseDirectory(value), expiresAt: Date.now() + 300_000 }]]);
  if (!record(value) || !Array.isArray(value.rows) || value.rows.length > QUOTE_BATCH_SIZE) throw Error('Invalid quote page.');
  const ttl = Number(response.headers.get('X-Eagle-History-TTL'));
  const now = Date.now();
  const expiresAt = now + (Number.isSafeInteger(ttl) && ttl > 0 ? Math.min(ttl, 2 ** 31 - 100) : recoveryMs);
  const rows = new Map<string, QuoteRow | undefined>();
  for (const row of value.rows) {
    if (!record(row) || typeof row.symbol !== 'string' || !keys.has(row.symbol)) continue;
    rows.set(row.symbol, rows.has(row.symbol) ? undefined : readRow(row, fields));
  }
  const result: Page = new Map();
  for (const [symbol, key] of keys) {
    const row = rows.get(symbol);
    result.set(key, { row, expiresAt: row ? expiresAt : Math.min(expiresAt, now + recoveryMs) });
  }
  return result;
}

// Three slots across all mounted panels, including directory reads. Bound the
// waiting list too, and skip abandoned work as soon as its turn arrives.
async function run(keys: Map<string, string>, fields: string[], signal: AbortSignal): Promise<Page> {
  if (running >= 3) await new Promise<void>(resume => queue.push(resume));
  else running++;
  try {
    signal.throwIfAborted();
    const page = await fetchPage(keys, fields, signal).catch(() => {
      const failed: Page = new Map();
      const expiresAt = Date.now() + recoveryMs;
      for (const key of keys.values()) failed.set(key, { expiresAt });
      return failed;
    });
    signal.throwIfAborted();
    for (const [key, entry] of page) {
      cache.delete(key);
      if (cache.size >= MAX_QUOTE_SYMBOLS + 1) cache.delete(cache.keys().next().value!);
      cache.set(key, entry);
    }
    return page;
  } catch {
    return new Map();
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

function enqueue(keys: Map<string, string>, fields: string[]) {
  if (queue.length >= 2 * Math.ceil(MAX_QUOTE_SYMBOLS / QUOTE_BATCH_SIZE) + 2) return;
  const controller = new AbortController();
  const promise = run(keys, fields, controller.signal).finally(() => {
    job.settled = true;
    for (const key of keys.values()) if (pending.get(key) === job) pending.delete(key);
  });
  const job: Job = { controller, users: 0, settled: false, promise };
  for (const key of keys.values()) pending.set(key, job);
  return job;
}

export async function loadPanelQuotes(demand: QuoteDemand, { retry, signal }: Options = {}): Promise<Snapshot> {
  signal?.throwIfAborted();
  const { symbols, fields, directory } = normalized(demand);
  const targets = new Map<string, string>();
  const entries: Page = new Map();
  const jobs = new Set<Job>();
  const wanted = new Map<string, string>();
  function need(key: string) {
    const job = pending.get(key);
    if (job && !job.controller.signal.aborted) {
      jobs.add(job);
      return false;
    }
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now() && (!retry || cached.row || cached.directory)) {
      entries.set(key, cached);
      return false;
    }
    return true;
  }
  function schedule(group: Map<string, string>) {
    const job = enqueue(group, fields);
    if (job) jobs.add(job);
  }
  if (directory && need(directoryKey)) schedule(new Map([[directoryKey, directoryKey]]));
  const projection = fields.join(',');
  if (fields.length) for (const ticker of symbols) {
    const symbol = historySymbolFor(ticker.trim().toUpperCase());
    if (!symbol) continue;
    const key = symbol + '|' + projection;
    targets.set(ticker, key);
    if (need(key)) wanted.set(symbol, key);
  }
  const batch = [...wanted];
  for (let i = 0; i < batch.length; i += QUOTE_BATCH_SIZE) schedule(new Map(batch.slice(i, i + QUOTE_BATCH_SIZE)));
  for (const job of jobs) job.users++;
  const release = () => {
    for (const job of jobs) if (--job.users === 0 && !job.settled) job.controller.abort();
    jobs.clear();
  };
  signal?.addEventListener('abort', release, { once: true });
  try {
    const pages = await Promise.all([...jobs].map(job => job.promise));
    signal?.throwIfAborted();
    for (const page of pages) for (const [key, value] of page) entries.set(key, value);
  } finally {
    signal?.removeEventListener('abort', release);
    release();
  }
  const data: QuoteData = { rows: [] }, missing: string[] = [];
  let expiresAt = Infinity;
  if (directory) {
    const entry = entries.get(directoryKey);
    if (entry?.directory) {
      data.directory = entry.directory;
      expiresAt = entry.expiresAt;
    } else {
      missing.push('Directory');
      expiresAt = entry?.expiresAt ?? Date.now() + recoveryMs;
    }
  }
  if (fields.length) for (const ticker of symbols) {
    const entry = entries.get(targets.get(ticker) ?? '');
    if (targets.has(ticker)) expiresAt = Math.min(expiresAt, entry?.expiresAt ?? Date.now() + recoveryMs);
    if (entry?.row) data.rows.push({ ...entry.row, symbol: ticker });
    else missing.push(ticker);
  }
  return { data, missing, expiresAt };
}

const empty: string[] = [];
export function usePanelQuotes(d?: QuoteDemand) {
  const key = useMemo(() => d && JSON.stringify({
    symbols: [...new Set(d.symbols)].sort(), fields: [...new Set(d.fields)].sort(), directory: d.directory,
  }), [d]);
  const [attempt, setAttempt] = useState<{ retry?: boolean; key?: string }>({});
  const retry = useCallback(() => setAttempt({ retry: true, key }), [key]);
  const [result, setResult] = useState<Snapshot & { key: string; attempt: typeof attempt }>();
  useEffect(() => {
    if (!key) { setResult(undefined); return; }
    const controller = new AbortController();
    const { signal } = controller;
    void loadPanelQuotes(JSON.parse(key), { signal, retry: attempt.key === key && attempt.retry }).then(snapshot => {
      if (!signal.aborted) setResult({ ...snapshot, key, attempt });
    }, () => {
      if (!signal.aborted) setResult({ key, attempt, data: { rows: [] }, missing: ['Invalid quote request'], expiresAt: Infinity });
    });
    return () => controller.abort();
  }, [key, attempt]);
  const current = result?.key === key ? result : undefined;
  const loading = !!key && current?.attempt !== attempt;
  useEffect(() => {
    if (!current || loading || !Number.isFinite(current.expiresAt) || typeof window === 'undefined') return;
    const refresh = () => {
      if (!document.hidden && Date.now() >= current.expiresAt) setAttempt({});
    };
    const timer = setTimeout(refresh, Math.max(100, current.expiresAt - Date.now() + 10));
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [current, loading]);
  return useMemo(() => ({ data: current?.data, missing: current?.missing ?? empty, loading, retry }), [current, loading, retry]);
}
