import type { DocumentValue, PullResult, SyncDocument, SyncTransport, WriteRequest } from './protocol.ts';

export type SyncOptions = {
  accountId: string;
  transport: SyncTransport;
  storage: { read(): string | null; write(data: string): void };
  lock: <T>(fn: () => Promise<T>) => Promise<T>;
};

export type LocalDocument = {
  value: DocumentValue;
  rev: number;
  pending: boolean;
  conflict?: SyncDocument;
  // Changes when the visible edit or conflict changes, including in another tab.
  version: string;
};

type Snapshot = {
  schema: 1;
  accountId: string;
  generation?: string;
  cursor: number;
  documents: Record<string, LocalDocument>;
  // One immutable request across all tabs. The editable document can move on.
  flight?: { body: WriteRequest; version: string };
};

export class StaleEditError extends Error {
  constructor() { super('The document has changed. Read the latest version before saving.'); }
}

const validKey = (key: string) => typeof key === 'string' && /^[a-z][a-z0-9._:-]{0,127}$/.test(key);
const validValue = (value: unknown) => value === null || (typeof value === 'object' && !Array.isArray(value));
const counter = (n: number) => Number.isSafeInteger(n) && n >= 0;
const identifier = (id: string) => typeof id === 'string' && id.length > 0;

function validSnapshot(state: Snapshot, accountId: string) {
  if (state?.schema !== 1 || state.accountId !== accountId || !counter(state.cursor)
    || !state.documents || !validValue(state.documents)
    || (state.generation === undefined ? state.cursor !== 0 : !identifier(state.generation))) return false;
  for (const [key, doc] of Object.entries(state.documents)) {
    if (!validKey(key) || !doc || !counter(doc.rev) || !validValue(doc.value) || !identifier(doc.version)
      || typeof doc.pending !== 'boolean' || (!doc.pending && !doc.rev) || (!state.generation && doc.rev)) return false;
    const remote = doc.conflict;
    if (remote !== undefined && (!doc.pending || !state.generation || remote?.key !== key || !counter(remote.rev)
      || !validValue(remote.value) || (remote.rev === 0 ? doc.rev !== 0 || remote.value !== null : remote.rev <= doc.rev))) return false;
  }
  if (state.flight === undefined) return true;
  const body = state.flight?.body;
  if (!state.generation || body?.action !== 'syncWrite' || body.accountId !== accountId || body.generation !== state.generation
    || !identifier(body.commandId) || !identifier(state.flight.version) || !validValue(body.value)) return false;
  const doc = documentAt(state, body.key);
  return doc?.pending && !doc.conflict && doc.rev === body.expectedRev
    && (doc.version !== state.flight.version || JSON.stringify(doc.value) === JSON.stringify(body.value));
}

function documentAt(state: Snapshot, key: string): LocalDocument | undefined {
  if (!validKey(key)) throw new Error('Invalid document key.');
  return Object.hasOwn(state.documents, key) ? state.documents[key] : undefined;
}

function saved({ rev, value }: SyncDocument): LocalDocument {
  return { rev, value, pending: false, version: crypto.randomUUID() };
}

function applyPage(state: Snapshot, page: PullResult) {
  if (!identifier(page?.generation) || !counter(page.cursor) || typeof page.more !== 'boolean' || typeof page.reset !== 'boolean'
    || !Array.isArray(page.documents) || (page.more && !page.documents.length)
    || (!page.reset && (page.generation !== state.generation || page.cursor < state.cursor))
    || (page.reset && page.generation === state.generation && page.cursor >= state.cursor)
    || (page.documents.length && page.cursor === (page.reset ? 0 : state.cursor))) throw new Error('Invalid sync cursor.');

  if (page.reset && state.generation) {
    // A restore invalidates every old revision, even if a number is reused.
    // Represent missing remote keys with rev 0 until their page is pulled.
    for (const [key, doc] of Object.entries(state.documents)) {
      if (!doc.pending) delete state.documents[key];
      else {
        doc.rev = 0;
        doc.conflict = { key, rev: 0, value: null };
        doc.version = crypto.randomUUID();
      }
    }
  }
  const seen = new Set<string>();
  for (const remote of page.documents) {
    const local = documentAt(state, remote.key);
    if (seen.has(remote.key) || !counter(remote.rev) || !remote.rev || !validValue(remote.value)) {
      throw new Error('Invalid sync document.');
    }
    seen.add(remote.key);
    if (local && remote.rev <= (local.conflict?.rev ?? local.rev)) continue;
    if (local?.pending) {
      local.conflict = remote;
      local.version = crypto.randomUUID();
    } else state.documents[remote.key] = saved(remote);
  }
  state.generation = page.generation;
  state.cursor = page.cursor;
}

export function createSyncEngine({ accountId, storage, lock, transport }: SyncOptions) {
  if (!accountId) throw new Error('Missing sync account.');

  function load(raw = storage.read()): Snapshot {
    if (raw === null) return { schema: 1, accountId, cursor: 0, documents: {} };
    const state: Snapshot = JSON.parse(raw);
    if (!validSnapshot(state, accountId)) throw new Error('Invalid sync snapshot.');
    return state;
  }

  // Never hold the account lock over I/O to the server. Every commit checks
  // the latest durable state, including edits and receipts from other tabs.
  function update<T>(change: (state: Snapshot) => T) {
    return lock(async () => {
      const raw = storage.read();
      const state = load(raw);
      const result = change(state);
      const next = JSON.stringify(state);
      if (next !== raw) storage.write(next);
      return result;
    });
  }

  // Pass the version the caller edited. Omitting it only allows creation.
  async function stage(key: string, value: DocumentValue, version?: string, unseenRemote = false) {
    const json = JSON.stringify(value);
    if (!json || new TextEncoder().encode(json).length > 65536) throw new Error('Invalid document size.');
    const copy = JSON.parse(json);
    if (!validValue(copy)) throw new Error('Invalid document value.');
    await update(state => {
      const previous = documentAt(state, key);
      if (previous?.version !== version) throw new StaleEditError();
      // The projection may not have applied the last download (e.g. another
      // local edit while fetching, or a crash between the two store writes).
      if (unseenRemote && previous && !previous.pending) {
        state.documents[key] = { rev: 0, value: copy, pending: true, version: crypto.randomUUID(),
          conflict: { key, rev: previous.rev, value: previous.value } };
      } else {
        state.documents[key] = { ...previous, rev: previous?.rev ?? 0, value: copy, pending: true, version: crypto.randomUUID() };
      }
    });
  }

  async function resolve(key: string, choice: 'local' | 'remote', version: string) {
    await update(state => {
      const doc = documentAt(state, key);
      if (!doc?.conflict || doc.version !== version) throw new StaleEditError();
      if (choice === 'local') {
        doc.rev = doc.conflict.rev;
        delete doc.conflict;
        doc.version = crypto.randomUUID();
      } else if (doc.conflict.rev) state.documents[key] = saved(doc.conflict);
      else delete state.documents[key];
    });
  }

  function reserve(state: Snapshot) {
    if (state.flight) return state.flight.body;
    if (!state.generation) throw new Error('Missing sync generation.');
    for (const [key, doc] of Object.entries(state.documents)) {
      if (!doc.pending || doc.conflict) continue;
      const body: WriteRequest = {
        action: 'syncWrite', accountId, generation: state.generation, key, expectedRev: doc.rev,
        value: doc.value, commandId: crypto.randomUUID(),
      };
      state.flight = { body, version: doc.version };
      return body;
    }
  }

  async function flush() {
    let pulling = true;
    let rejected: WriteRequest | undefined;
    for (;;) {
      const { flight, generation, cursor } = load();
      // Replay uncertain writes before pulling. Their effects may already
      // be in the feed and must not be mistaken for another device's edits.
      if (!flight && pulling) {
        const page = await transport.pull({ action: 'syncPull', accountId, generation, cursor });
        pulling = await update(state => {
          if (state.flight || state.generation !== generation || state.cursor !== cursor) return true;
          applyPage(state, page);
          return page.more;
        });
        continue;
      }
      const body = flight?.body ?? await update(reserve);
      if (!body) return;
      let rev: number;
      try {
        ({ rev } = await transport.write(body));
      } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        // A definite rejection allows the queued edit to be corrected.
        // Leave the exact command intact on timeouts, 429s and server errors.
        if (status !== 409 && status !== 400 && status !== 413 && status !== 422) throw error;
        await update(state => {
          if (state.flight?.body.commandId === body.commandId) delete state.flight;
        });
        if (status !== 409 || (rejected?.key === body.key && rejected.generation === body.generation
          && rejected.expectedRev === body.expectedRev)) throw error;
        rejected = body;
        pulling = true;
        continue;
      }
      if (!counter(rev) || rev !== body.expectedRev + 1) throw new Error('Invalid write receipt.');
      await update(state => {
        if (state.flight?.body.commandId !== body.commandId) return;
        const doc = state.documents[body.key];
        doc.rev = rev;
        doc.pending = doc.version !== state.flight.version;
        delete state.flight;
      });
    }
  }

  function status() {
    let pending = 0;
    const conflicts: string[] = [];
    for (const [key, doc] of Object.entries(load().documents)) {
      if (doc.conflict) conflicts.push(key);
      else if (doc.pending) pending++;
    }
    return { pending, conflicts };
  }

  return { read: (key: string) => documentAt(load(), key), stage, resolve, flush, status };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
