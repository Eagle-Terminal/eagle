import { render } from '../../test/render.mjs';
import { act, Activity, useState } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { projectKey, readProjects } from '../builder/scripts.ts';
import { initialWorkspace } from '../workspace.ts';
import { readWorkspace, useWorkspace } from '../useWorkspace.ts';
import { Persistence } from './Persistence.tsx';
import { projectWorkspace } from './workspaceProjection.ts';
import { syncEnabled, syncPreference } from './syncPreferences.ts';

const project = 'https://test.invalid';
const id = crypto.randomUUID();
const scopes = ['workspace', 'journal', 'builder', 'appearance'] as const;

function Terminal() {
  const workspace = useWorkspace();
  return <Persistence accountId={id} workspace={workspace}><main /></Persistence>;
}

async function until(done: () => boolean, message: () => string) {
  const deadline = Date.now() + 10_000;
  while (!done()) {
    if (Date.now() > deadline) assert.fail(message());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  }
}

test('login syncs four private channels without opening settings, including a fast return and a fresh browser', async t => {
  const generation = crypto.randomUUID();
  const legacy = 'eagle.workspace.v1';
  const other = 'eagle.account.v1:' + encodeURIComponent(project) + ':' + crypto.randomUUID() + ':' + legacy;
  localStorage.setItem(legacy, 'legacy device');
  localStorage.setItem(other, 'other member');
  assert.equal(syncEnabled(syncPreference('workspace')), false);
  setAccountStorageScope(project, id);
  setAccessTokenProvider(async () => 'test-only', { url: project, key: 'test-only' });
  const freshStore = () => Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
  freshStore();
  let page: Awaited<ReturnType<typeof render>> | undefined;
  t.after(async () => {
    await page?.unmount();
    setAccessTokenProvider(null);
    clearAccountStorageScope();
    localStorage.clear();
    Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  t.mock.method(navigator.locks, 'request', async (_key, ...args) => args.at(-1)({}));
  const calls: string[] = [];
  const writes: string[] = [];
  const remote = new Map<string, Record<string, unknown>>();
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    const body = JSON.parse(init.body);
    const { action } = body;
    const scope = action.replace(/(Pull|Write)$/, '');
    assert.equal(body.accountId, id);
    assert.equal(path, '/api/access');
    assert.equal(init.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init.headers.get('X-Eagle-Sync'), scope === 'sync' ? '1' : scope);
    assert.doesNotMatch(init.body, /other member|legacy device/);
    calls.push(action);
    if (action.endsWith('Write')) {
      writes.push(scope);
      assert.equal(body.expectedRev, 0);
      remote.set(scope, scope === 'sync' ? { [body.key]: body.value } : body.changes);
      return Response.json({ rev: 1 });
    }
    const rev = remote.has(scope) ? 1 : 0;
    const reset = body.generation !== generation;
    const changes = reset || (body.afterRev ?? body.cursor) < rev ? remote.get(scope) ?? {} : {};
    if (scope === 'sync') return Response.json({ generation, cursor: rev, reset, more: false,
      documents: Object.entries(changes).map(([key, value]) => ({ key, rev, value })) });
    return Response.json({ generation, reset, rev, changes });
  });

  const local = initialWorkspace();
  local.looseDashboards.push({ id: 'my-page', name: 'Research', bookmarked: false });
  local.appearance = { theme: 'golden-hour', scale: 1.15 };
  local.openPositions = [{ id: 'one', ticker: 'AAPL', shares: 12, averagePrice: 124, side: 'long' }];
  accountLocal.setItem(legacy, JSON.stringify(local));
  accountLocal.setItem(projectKey, JSON.stringify([{ id: 'mine', name: 'MINE', type: 'Metric', source: 'PRICE * 2', section: 'TOOLS' }]));
  const diagnostic = () => JSON.stringify({ calls, writes });
  const checked = (scope: typeof scopes[number]) =>
    accountLocal.getItem('eagle.sync.' + scope + (scope === 'appearance' ? '.checked.v1' : '.check.v1'));
  let visible!: (value: boolean) => void;
  function Session() {
    const [active, setActive] = useState(true);
    visible = setActive;
    return <Activity mode={active ? 'visible' : 'hidden'}><Terminal /></Activity>;
  }
  page = await render(<Session />);
  await until(() => scopes.every(checked), diagnostic);
  assert.deepEqual([...writes].sort(), ['builder', 'journal', 'sync', 'workspace']);
  assert.ok(calls.indexOf('workspaceWrite') < calls.indexOf('journalPull'));
  assert.ok(calls.indexOf('workspaceWrite') < calls.indexOf('builderPull'));
  const firstLogin = [...calls];
  await act(async () => visible(false));
  await act(async () => visible(true));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1650)); });
  assert.deepEqual(calls, firstLogin, 'revalidating the same session should reuse fresh checks');
  await page.unmount();
  page = undefined;
  clearAccountStorageScope();
  assert.equal(syncEnabled(syncPreference('workspace')), false);
  setAccountStorageScope(project, id);
  calls.length = 0;
  accountLocal.setItem(syncPreference('journal'), '0');
  page = await render(<Terminal />);
  await until(() => ['builderPull', 'workspacePull', 'syncPull'].every(action => calls.includes(action)), diagnostic);
  assert.ok(!calls.includes('journalPull'));
  await page.unmount();
  page = undefined;

  // Model another browser with neither an account cache nor an IndexedDB replica.
  for (const key of accountLocal.keysStartingWith('')) accountLocal.removeItem(key);
  freshStore();
  calls.length = 0;
  page = await render(<Terminal />);
  await until(() => scopes.every(checked), diagnostic);
  const restored = readWorkspace().state;
  assert.equal(restored.looseDashboards[0]?.name, 'Research');
  assert.equal(restored.openPositions?.[0]?.shares, 12);
  assert.equal(restored.appearance?.theme, 'golden-hour');
  assert.equal(readProjects()[0]?.source, 'PRICE * 2');
  assert.equal(writes.length, 4, 'fresh defaults must not replace any of the four saved channels');
  assert.equal(localStorage.getItem(legacy), 'legacy device');
  assert.equal(localStorage.getItem(other), 'other member');
});

test('offline login retains edits and sign-out cancels a late workspace download', async t => {
  setAccountStorageScope(project, id);
  setAccessTokenProvider(async () => 'test-only', { url: project, key: 'test-only' });
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  t.mock.method(navigator.locks, 'request', async (_key, ...args) => args.at(-1)({}));
  for (const scope of ['appearance', 'journal', 'builder'] as const) accountLocal.setItem(syncPreference(scope), '0');
  const delayed = Promise.withResolvers<Response>();
  const signals: AbortSignal[] = [];
  t.mock.method(globalThis, 'fetch', async (_path, init) => {
    signals.push(init.signal);
    return delayed.promise;
  });
  const local = initialWorkspace();
  local.looseDashboards.push({ id: 'existing', name: 'Local only', bookmarked: false });
  const saved = JSON.stringify(local);
  accountLocal.setItem('eagle.workspace.v1', saved);
  const page = await render(<Terminal />);
  let mounted = true;
  t.after(async () => {
    if (mounted) await page.unmount();
    setAccessTokenProvider(null);
    clearAccountStorageScope();
    localStorage.clear();
    Reflect.deleteProperty(globalThis, 'indexedDB');
    Reflect.deleteProperty(navigator, 'onLine');
  });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 650)); });
  assert.equal(signals.length, 0);
  assert.equal(accountLocal.getItem('eagle.workspace.v1'), saved);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  window.dispatchEvent(new window.Event('online'));
  await until(() => signals.length > 0, () => 'Connection recovery did not trigger a pull');
  await page.unmount();
  mounted = false;
  clearAccountStorageScope();
  assert.equal(signals[0].aborted, true);
  delayed.resolve(Response.json({ generation: crypto.randomUUID(), rev: 1, reset: true, changes: projectWorkspace(initialWorkspace()) }));
  await new Promise(resolve => setTimeout(resolve, 50));
  setAccountStorageScope(project, id);
  assert.equal(accountLocal.getItem('eagle.workspace.v1'), saved);
  assert.equal(signals.length, 1);
});
