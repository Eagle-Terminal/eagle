import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { accountStorageKey, clearAccountStorageScope, pauseAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { openWorkspaceStore } from './workspaceStore.ts';
import type { WorkspaceWrite } from './workspaceProtocol.ts';

const project = 'https://test.invalid';
const account = 'account:a';
const generation = crypto.randomUUID();
const initial = { generation, rev: 0, documents: {} };
const base = { generation, rev: 2, documents: { 'dashboard.a': { name: 'Local', list: [1, null] }, 'dashboard.b': {} } };
const write: WorkspaceWrite = {
  action: 'workspaceWrite', accountId: account, commandId: crypto.randomUUID(), generation, expectedRev: 2,
  changes: { 'dashboard.a': null, 'dashboard.c': { name: 'New' } },
};
const signIn = () => setAccountStorageScope(project, account);
const open = (signal = new AbortController().signal) => openWorkspaceStore(account, signal);

beforeEach(() => {
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
});

afterEach(() => {
  clearAccountStorageScope();
  Reflect.deleteProperty(globalThis, 'indexedDB');
});

test('only the verified project/account database is used, including across session changes', async () => {
  await assert.rejects(open(), /owner/);
  signIn();
  await assert.rejects(openWorkspaceStore('a', new AbortController().signal), /owner/);
  const store = await open();
  await store.commit(base);
  const [{ name }] = await indexedDB.databases();
  assert.ok(name?.startsWith(accountStorageKey('')));
  pauseAccountStorageScope();
  await assert.rejects(store.load(), /locked/);
  signIn();
  const late = store.commit(initial);
  clearAccountStorageScope();
  signIn();
  await assert.rejects(late, /changed/);
  await assert.rejects(store.checkpoint('late'), /changed/);
  store.close();
  const fresh = await open();
  assert.deepEqual(await fresh.load(), base);
  assert.equal(await fresh.recovery(), null);
  fresh.close();
});

test('an aborted session cannot open or continue using a replica', async () => {
  signIn();
  const controller = new AbortController();
  const store = await open(controller.signal);
  await store.commit(base);
  const pending = store.reserve(write);
  controller.abort();
  await assert.rejects(pending);
  await assert.rejects(store.load(), { name: 'AbortError' });
  await assert.rejects(open(controller.signal), { name: 'AbortError' });
  const fresh = await open();
  assert.deepEqual(await fresh.load(), base);
  fresh.close();
});

test('a command survives a lost response and remains immutable until confirmation or rejection', async () => {
  signIn();
  const store = await open();
  assert.deepEqual(await store.load(), { rev: 0, documents: {} });
  await store.commit(initial);
  assert.deepEqual(await store.load(), initial);
  await store.commit(base);
  const edit = structuredClone(write);
  const reserved = store.reserve(edit);
  edit.changes['dashboard.c'] = null;
  await reserved;
  await assert.rejects(store.reserve({ ...write, commandId: crypto.randomUUID() }), { name: 'ConstraintError' });
  store.close();

  const fresh = await open();
  const state = await fresh.load();
  assert.deepEqual(state, { ...base, flight: write });
  state.flight!.changes['dashboard.c'] = null;
  assert.deepEqual((await fresh.load()).flight, write);
  await fresh.commit(base);
  assert.deepEqual(await fresh.load(), base);
  await fresh.reserve(write);
  const next = { generation, rev: 3, documents: { 'dashboard.b': {}, 'dashboard.c': { name: 'New' } } };
  await fresh.commit(next);
  assert.deepEqual(await fresh.load(), next);
  fresh.close();
});

test('a failed revision update rolls back all resource changes and preserves the exact checkpoint', async t => {
  signIn();
  const store = await open();
  const raw = ' { "private": "local only" }\n';
  await store.commit(base);
  await store.reserve(write);
  await store.checkpoint(raw);
  const put = IDBObjectStore.prototype.put;
  const spy = t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, ...args: unknown[]) {
    if (this.name === 'meta') throw new DOMException('Full', 'QuotaExceededError');
    return Reflect.apply(put, this, args);
  });
  const next = { generation, rev: 3, documents: { 'dashboard.b': {}, 'dashboard.c': { name: 'New' } } };
  await assert.rejects(store.commit(next), { name: 'QuotaExceededError' });
  assert.equal(spy.mock.callCount(), 2); // Only the new document and metadata, not the unchanged dashboard.
  spy.mock.restore();
  store.close();

  const fresh = await open();
  assert.deepEqual(await fresh.load(), { ...base, flight: write });
  await fresh.commit(next);
  assert.deepEqual(await fresh.load(), next);
  assert.equal(await fresh.recovery(), raw);
  fresh.close();
});

test('invalid commands and malformed resources do not enter the replica', async () => {
  signIn();
  const store = await open();
  await store.commit(base);
  for (const command of [
    { ...write, accountId: 'other' }, { ...write, generation: crypto.randomUUID() }, { ...write, expectedRev: 1 },
    { ...write, commandId: 'invalid' }, { ...write, changes: {} }, { ...write, changes: { 'bad key': {} } },
    { ...write, changes: { doc: { data: new Map() } } }, { ...write, unexpected: 'extra' },
  ]) await assert.rejects(store.reserve(command), /Invalid/);
  for (const invalid of [
    { ...base, generation: undefined }, { ...base, rev: -1 }, { ...base, rev: 0 },
    { ...base, documents: { 'invalid key': {} } }, { ...base, documents: { doc: { n: NaN } } },
  ]) await assert.rejects(store.commit(invalid), /Invalid/);
  assert.deepEqual(await store.load(), base);
  store.close();
});

test('a corrupted replay is rejected on load without losing access to local recovery', async () => {
  signIn();
  const store = await open();
  await store.commit(base);
  await store.checkpoint('{"local":true}');
  store.close();
  const [{ name }] = await indexedDB.databases();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name!);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ ...write, accountId: 'foreign' }, 'flight');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  });
  const fresh = await open();
  await assert.rejects(fresh.load(), /Invalid/);
  assert.equal(await fresh.recovery(), '{"local":true}');
  fresh.close();
});
