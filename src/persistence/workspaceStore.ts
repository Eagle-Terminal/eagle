import { accountStorageKey, storageGeneration } from '../accountStorage.ts';
import { isSyncUUID, isWorkspaceKey, stableJson, type SyncScope, type WorkspaceStore, type WorkspaceWrite } from './workspaceProtocol.ts';

type Head = { owner: string; generation?: string; rev: number; count: number };
type Resource = { key: string; json: string };

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid workspace replica.');
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

// IndexedDB also accepts Maps, Dates, cyclic references and other values
// that cannot be replayed as the same JSON command.
function jsonValue(value: unknown): boolean {
  if (Array.isArray(value)) return Object.keys(value).length === value.length && value.every(jsonValue);
  if (record(value)) return Object.values(value).every(jsonValue);
  return value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
}

function checkResources(values: unknown, delta: boolean, scope: SyncScope) {
  check(record(values));
  const entries = Object.entries(values);
  check(entries.length <= 4096 && (!delta || entries.length > 0));
  for (const [key, value] of entries) {
    check(/^(journal|notes)\./.test(key) === (scope === 'journal'));
    check(/^builder\./.test(key) === (scope === 'builder'));
    check(isWorkspaceKey(key) && ((delta && value === null) || (record(value) && jsonValue(value))));
  }
  check(new Blob([JSON.stringify(values)]).size <= 3 * 1024 * 1024);
}

function checkHead(head: Head, owner: string) {
  check(head?.owner === owner && Number.isSafeInteger(head.rev) && head.rev >= 0
    && Number.isSafeInteger(head.count) && head.count >= 0 && head.count <= 4096
    && (head.rev > 0 || !head.count) && (isSyncUUID(head.generation) || (!head.rev && head.generation === undefined)));
}

function checkWrite(write: WorkspaceWrite, head: Head, accountId: string, scope: SyncScope) {
  check(record(write) && Object.keys(write).length === 6 && write.action === scope + 'Write'
    && write.accountId === accountId && isSyncUUID(write.commandId) && isSyncUUID(write.generation)
    && write.generation === head.generation && write.expectedRev === head.rev);
  checkResources(write.changes, true, scope);
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function openWorkspaceStore(accountId: string, signal: AbortSignal, scope: SyncScope = 'workspace'): Promise<WorkspaceStore> {
  const owner = accountStorageKey('');
  const generation = storageGeneration();
  if (!accountId || !owner.endsWith(':' + encodeURIComponent(accountId) + ':')) throw Error('Missing workspace owner.');
  function guard() {
    signal.throwIfAborted();
    if (generation !== storageGeneration() || accountStorageKey('') !== owner) throw Error('Workspace account changed.');
  }
  guard();
  const open = indexedDB.open(owner + 'eagle.' + scope + '.replica', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('meta');
    open.result.createObjectStore('resources', { keyPath: 'key' });
    open.result.createObjectStore('recovery');
  };
  const db = await request(open);
  const close = () => {
    signal.removeEventListener('abort', close);
    db.close();
  };
  db.onversionchange = close;
  signal.addEventListener('abort', close);
  try { guard(); } catch (error) { close(); throw error; }

  // The coordinator owns the account Web Lock. Only await IDB requests
  // inside a transaction, and only acknowledge success after oncomplete.
  async function transact<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => T | Promise<T>) {
    guard();
    const tx = db.transaction(stores, mode, { durability: 'strict' });
    const abort = () => {
      try { tx.abort(); } catch { /* Already committing or aborted. */ }
    };
    signal.addEventListener('abort', abort);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? Error('Workspace transaction aborted.'));
    });
    try {
      const result = await run(tx);
      guard();
      await done;
      guard();
      return result;
    } catch (error) {
      abort();
      await done.catch(() => {});
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }

  return {
    load: () => transact(['meta', 'resources'], 'readonly', async tx => {
      const meta = tx.objectStore('meta');
      const [head, flight, rows]: [Head | undefined, WorkspaceWrite | undefined, Resource[]] = await Promise.all([
        request(meta.get('head')), request(meta.get('flight')), request(tx.objectStore('resources').getAll()),
      ]);
      if (head === undefined) {
        check(!rows.length && flight === undefined);
        return { rev: 0, documents: {} };
      }
      checkHead(head, owner);
      check(head.count === rows.length);
      const documents = Object.fromEntries(rows.map(({ key, json }) => {
        check(isWorkspaceKey(key) && typeof json === 'string');
        return [key, JSON.parse(json)];
      }));
      checkResources(documents, false, scope);
      if (flight !== undefined) checkWrite(flight, head, accountId, scope);
      return { rev: head.rev, documents, ...(head.generation && { generation: head.generation }), ...(flight && { flight }) };
    }),

    reserve: write => transact(['meta'], 'readwrite', async tx => {
      const copy = structuredClone(write);
      const meta = tx.objectStore('meta');
      const head: Head = await request(meta.get('head'));
      guard();
      checkHead(head, owner);
      checkWrite(copy, head, accountId, scope);
      // An uncertain command must survive unchanged until commit.
      meta.add(copy, 'flight');
    }),

    commit: base => transact(['meta', 'resources'], 'readwrite', async tx => {
      checkResources(base.documents, false, scope);
      const next = new Map(Object.entries(base.documents).map(([key, value]) => [key, stableJson(value)]));
      const head = { owner, generation: base.generation, rev: base.rev, count: next.size };
      checkHead(head, owner);
      const resources = tx.objectStore('resources');
      const rows: Resource[] = await request(resources.getAll());
      guard();
      for (const { key, json } of rows) {
        if (!next.has(key)) resources.delete(key);
        else if (next.get(key) === json) next.delete(key);
      }
      for (const [key, json] of next) resources.put({ key, json });
      const meta = tx.objectStore('meta');
      meta.put(head, 'head');
      meta.delete('flight');
    }),

    checkpoint: raw => transact(['recovery'], 'readwrite', tx => {
      check(typeof raw === 'string' && raw.length);
      tx.objectStore('recovery').put(raw, 'previous');
    }),

    recovery: () => transact(['recovery'], 'readonly', async tx => {
      const raw = await request(tx.objectStore('recovery').get('previous'));
      check(raw === undefined || (typeof raw === 'string' && raw.length));
      return raw ?? null;
    }),
    close,
  };
}
