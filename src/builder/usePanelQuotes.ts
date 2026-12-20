import { useCallback, useEffect, useMemo, useState } from 'react';
import { dailyRevision, observeDailyRevision, onDailyRevision } from '../chart/dailyRevision.ts';
import { panelRequest } from '../chart/panelRequests.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import { acceptsQuoteBatch, MAX_QUOTE_FIELDS, MAX_QUOTE_SYMBOLS, MAX_QUOTE_VALUES, profileFields, QUOTE_BATCH_SIZE,
  type QuoteData, type QuoteDemand, type QuoteRow } from '../eagle/quoteSpec.ts';
import { universeTicker, type UniverseDirectory } from '../eagle/universes.ts';

type Snapshot = { data: QuoteData; missing: string[]; expiresAt: number };
type Options = { retry?: boolean; signal?: AbortSignal };
type Entry = { row?: QuoteRow; failed?: string[]; directory?: UniverseDirectory; expiresAt: number };
type Page = Map<string, Entry>;
type Job = { fields: string[]; controller: AbortController; users: number; settled: boolean; promise: Promise<Page> };
const directoryKey = 'directory';
const recoveryMs = 30_000;
const cache = new Map<string, Entry>();
const pending = new Map<string, Set<Job>>();
let outstanding = 0;
const maxPending = 2 * Math.ceil(MAX_QUOTE_SYMBOLS / QUOTE_BATCH_SIZE) + 4;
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
      if (!profileFields.has(key) || (key === 'sector' || key === 'industry'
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

async function fetchPage(keys: Map<string, string>, fields: string[], signal: AbortSignal): Promise<Page> {
  const directory = keys.has(directoryKey);
  const url = directory ? '/api/metric-inputs?universe=1' : '/api/chart-history?' +
    new URLSearchParams({ symbols: [...keys.keys()].join(','), interval: '1D', fields: fields.join(',') });
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]) });
  if (!response.ok) throw Error('Market data unavailable.');
  const value: unknown = await response.json();
  const ttl = Number(response.headers.get('X-Eagle-History-TTL'));
  const now = Date.now();
  if (directory) {
    const life = Number.isSafeInteger(ttl) && ttl > 0 ? Math.min(ttl, 300_000) : 300_000;
    return new Map([[directoryKey, { directory: parseDirectory(value), expiresAt: now + life }]]);
  }
  if (!record(value) || !Array.isArray(value.rows) || value.rows.length > QUOTE_BATCH_SIZE) throw Error('Invalid quote page.');
  const expiresAt = now + (Number.isSafeInteger(ttl) && ttl > 0 ? Math.min(ttl, 2 ** 31 - 100) : recoveryMs);
  const rows = new Map<string, QuoteRow | undefined>();
  for (const row of value.rows) {
    if (!record(row) || typeof row.symbol !== 'string' || !keys.has(row.symbol)) continue;
    rows.set(row.symbol, rows.has(row.symbol) ? undefined : readRow(row, fields));
  }
  const result: Page = new Map();
  for (const [symbol, key] of keys) {
    const row = rows.get(symbol);
    result.set(key, { row, failed: row ? undefined : fields, expiresAt: row ? expiresAt : Math.min(expiresAt, now + recoveryMs) });
  }
  return result;
}

// Cache one bounded projection per canonical symbol. A failed request for
// extra fields must not overwrite previously successful columns.
function remember(key: string, entry: Entry) {
  const prior = cache.get(key);
  const old = prior?.row, row = entry.row;
  if (row && !observeDailyRevision(key, row.revision ?? 0)) return;
  if (old && prior.expiresAt > Date.now()) {
    if (!row || row.asOf < old.asOf) return;
    if (row.asOf === old.asOf && (row.revision ?? 0) === (old.revision ?? 0)) {
      const values = { ...old.values, ...row.values };
      if (Object.keys(values).length <= MAX_QUOTE_FIELDS) {
        entry = { row: { ...row, values }, expiresAt: Math.min(entry.expiresAt, prior.expiresAt) };
      }
    }
  }
  cache.delete(key);
  if (cache.size >= MAX_QUOTE_SYMBOLS + 1) cache.delete(cache.keys().next().value!);
  cache.set(key, entry);
}

function covers(fields: string[], offered: string[]) {
  return fields.every(field => offered.includes(field));
}

function enqueue(keys: Map<string, string>, fields: string[]) {
  outstanding++;
  const controller = new AbortController();
  const { signal } = controller;
  const promise = panelRequest(async (): Promise<Page> => {
    if (signal.aborted) return new Map();
    const page = await fetchPage(keys, fields, signal).catch(() => {
      const failed: Page = new Map();
      const expiresAt = Date.now() + recoveryMs;
      for (const key of keys.values()) failed.set(key, { expiresAt, failed: fields });
      return failed;
    });
    if (signal.aborted) return new Map();
    for (const [key, entry] of page) remember(key, entry);
    return page;
  }).finally(() => {
    outstanding--;
    waiting.values().next().value?.();
    job.settled = true;
    for (const key of keys.values()) {
      const jobs = pending.get(key);
      jobs?.delete(job);
      if (!jobs?.size) pending.delete(key);
    }
  });
  const job: Job = { controller, fields, users: 0, settled: false, promise };
  for (const key of keys.values()) {
    const jobs = pending.get(key) ?? new Set<Job>();
    jobs.add(job);
    pending.set(key, jobs);
  }
  return job;
}

export async function loadPanelQuotes(demand: QuoteDemand, { retry, signal }: Options = {}): Promise<Snapshot> {
  signal?.throwIfAborted();
  const { symbols, plan, directory } = normalized(demand);
  const targets = new Map<string, string>();
  const entries: Page = new Map();
  const jobs = new Set<Job>();
  const wanted = new Map<string, { fields: string[]; keys: Map<string, string> }>();
  const sources = new Map<string, Job>();
  function join(job: Job) {
    if (!jobs.has(job)) job.users++;
    jobs.add(job);
  }
  function reuse(key: string, fields: string[]) {
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now() && (cached.directory ||
        (cached.row && (cached.row.revision ?? 0) >= dailyRevision(key) && fields.every(f => Object.hasOwn(cached.row!.values, f))) ||
        (!retry && cached.failed?.join(',') === fields.join(',')))) {
      entries.set(key, cached);
      return true;
    }
    for (const job of pending.get(key) ?? []) {
      if (!job.controller.signal.aborted && covers(fields, job.fields)) {
        sources.set(key, job);
        join(job);
        return true;
      }
    }
    return false;
  }
  function need(key: string, fields: string[]) {
    if (reuse(key, fields)) return;
    const projection = fields.join(',');
    let group = wanted.get(projection);
    if (!group) wanted.set(projection, group = { fields, keys: new Map() });
    group.keys.set(key, key);
  }
  if (directory) need(directoryKey, []);
  const bySymbol = new Map<string, string[]>();
  for (const [ticker, fields] of plan) {
    const symbol = historySymbolFor(ticker.trim().toUpperCase());
    if (!symbol) continue;
    targets.set(ticker, symbol);
    const prior = bySymbol.get(symbol);
    bySymbol.set(symbol, prior ? [...new Set([...prior, ...fields])].sort() : fields);
  }
  for (const [symbol, fields] of bySymbol) need(symbol, fields);
  const release = () => {
    for (const job of jobs) if (--job.users === 0 && !job.settled) job.controller.abort();
    jobs.clear();
  };
  signal?.addEventListener('abort', release, { once: true });
  try {
    let delayed = false;
    for (const { fields, keys } of wanted.values()) {
      const batch = [...keys];
      for (let i = 0; i < batch.length; i += QUOTE_BATCH_SIZE) {
        while (outstanding >= maxPending) {
          delayed = true;
          await waitForPage(signal);
          signal?.throwIfAborted();
        }
        // Another panel may have loaded a subset while this one waited.
        const page = new Map(batch.slice(i, i + QUOTE_BATCH_SIZE));
        if (delayed) for (const symbol of page.keys()) if (reuse(symbol, fields)) page.delete(symbol);
        if (!page.size) continue;
        const job = enqueue(page, fields);
        join(job);
        for (const symbol of page.keys()) sources.set(symbol, job);
      }
    }
    await Promise.all([...jobs].map(async job => {
      const page = await job.promise;
      for (const [key, entry] of page) if (sources.get(key) === job) entries.set(key, entry);
    }));
    signal?.throwIfAborted();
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
  for (const ticker of symbols) {
    const fields = plan.get(ticker);
    if (!fields) continue;
    const symbol = targets.get(ticker);
    if (!symbol) { missing.push(ticker); continue; }
    const entry = entries.get(symbol);
    const row = entry?.row;
    const latest = cache.get(symbol)?.row;
    if (!row || (row.revision ?? 0) < dailyRevision(symbol) || (latest && latest.asOf > row.asOf)) {
      expiresAt = Math.min(expiresAt, entry?.expiresAt ?? Infinity, Date.now() + recoveryMs);
      missing.push(ticker);
      continue;
    }
    expiresAt = Math.min(expiresAt, entry.expiresAt);
    // A caller asking for a subset sees only its own requested columns.
    const values = fields.length === Object.keys(row.values).length ? row.values
      : Object.fromEntries(fields.map(field => [field, row.values[field]]));
    data.rows.push({ ...row, symbol: ticker, values });
  }
  return { data, missing, expiresAt };
}

const empty: string[] = [];
export function usePanelQuotes(d?: QuoteDemand) {
  const key = useMemo(() => d && JSON.stringify({
    symbols: [...new Set(d.symbols)].sort(), fields: [...new Set(d.fields)].sort(), directory: d.directory, groups: d.groups,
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
    if (!current || loading) return;
    const revisions = new Map(current.data.rows.map(row => [historySymbolFor(row.symbol), row.revision ?? 0]));
    for (const [symbol, revision] of revisions) {
      if (symbol && revision < dailyRevision(symbol)) { setAttempt({}); return; }
    }
    return onDailyRevision((symbol, revision) => {
      if ((revisions.get(symbol) ?? Infinity) < revision) setAttempt({});
    });
  }, [current, loading]);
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
