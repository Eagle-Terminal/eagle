import { render } from '../../test/render.mjs';
import { act } from 'react';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { emptyLibrary, libraryKey, serializeLibrary } from '../builder/library/libraryStore.ts';
import { projectKey, readProjects } from '../builder/scripts.ts';
import { useWorkspace } from '../useWorkspace.ts';
import { initialWorkspace } from '../workspace.ts';
import { openWorkspaceStore } from './workspaceStore.ts';
import { exchangeBuilder } from './builderSync.ts';
import { exportLocalBackup } from './backup.ts';
import type { Decision } from './workspaceSync.ts';
import type { WorkspaceWrite } from './workspaceProtocol.ts';
import { pair } from '../../test/syncPair.ts';

const file = (id: string, source = 'PRICE * 2') => ({ id, type: 'Metric', name: id.toUpperCase(), section: 'TOOLS', source });
const project = 'https://test.invalid';
const accountId = crypto.randomUUID();
async function setup(t: TestContext) {
  setAccountStorageScope(project, accountId);
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
  t.mock.method(navigator.locks, 'request', async (_key, ...args) => args.at(-1)({}));
  const signal = new AbortController().signal;
  const store = await openWorkspaceStore(accountId, signal, 'builder');
  const { api, history, disconnect } = pair();
  const local = emptyLibrary();
  local.favorites.push('local-only');
  accountLocal.setItem(libraryKey, serializeLibrary(local));
  accountLocal.setItem('eagle.workspace.v1', JSON.stringify(initialWorkspace()));
  let workspace!: ReturnType<typeof useWorkspace>;
  function Panel() { workspace = useWorkspace(); return null; }
  const page = await render(<Panel />);
  t.after(async () => {
    store.close();
    await page.unmount();
    clearAccountStorageScope();
    localStorage.clear();
    Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  async function run(choice?: Decision) {
    let result;
    await act(async () => {
      result = await exchangeBuilder(accountId, workspace.replaceWorkspace, store, api, signal, choice);
    });
    return result!;
  }
  function remote(changes: WorkspaceWrite['changes']) {
    history.push({ ...history[0], commandId: crypto.randomUUID(), changes });
  }
  const save = (...files: ReturnType<typeof file>[]) => accountLocal.setItem(projectKey, JSON.stringify(files));
  return { run, save, remote, history, disconnect, store, accountId, workspace };
}

test('Builder replays an interrupted save, merges independent scripts, and excludes the local archive', async t => {
  const { save, run, disconnect, history, remote, accountId, store } = await setup(t);
  await run();
  assert.equal(history.length, 0);
  save(file('mine'));
  disconnect();
  await assert.rejects(run(), /Disconnected/);
  await run();
  assert.equal(history.length, 1);
  assert.equal(history[0].action, 'builderWrite');
  assert.doesNotMatch(JSON.stringify(history), /local-only/);
  save(file('mine'), file('second'));
  remote({ 'builder.projects.third': file('third'), 'builder.order.projects': { ids: ['mine', 'third'] } });
  assert.equal((await run()).state, 'synced');
  assert.deepEqual(readProjects().map(p => p.id), ['mine', 'second', 'third']);
  const before = JSON.parse((await store.recovery())!);
  const backup = JSON.parse(await exportLocalBackup({ actorId: accountId, project }, undefined, before));
  assert.equal(JSON.parse(backup.entries.find(entry => entry.key === projectKey).value).length, 2);
  assert.match(accountLocal.getItem(libraryKey)!, /local-only/);
});

test('same-script conflict needs confirmation and a lost project key cannot silently erase the account', async t => {
  const { save, run, remote, history } = await setup(t);
  save(file('mine'));
  await run();
  save(file('mine', 'PRICE * 3'));
  remote({ 'builder.projects.mine': file('mine', 'PRICE * 4') });
  const result = await run();
  assert.equal(result.state, 'conflict');
  assert.equal(readProjects()[0].source, 'PRICE * 3');
  assert.equal((await run({ collision: result, choice: 'remote' })).state, 'synced');
  assert.equal(readProjects()[0].source, 'PRICE * 4');
  accountLocal.removeItem(projectKey);
  await run();
  assert.equal(readProjects()[0].source, 'PRICE * 4');
  assert.equal(history.length, 2);
});

test('Builder lock rejects a stale script and undoes earlier writes on storage failure', async t => {
  const { save, workspace } = await setup(t);
  save(file('mine'));
  const scripts = accountLocal.getItem(projectKey);
  const saved = accountLocal.getItem('eagle.workspace.v1');
  const archive = accountLocal.getItem(libraryKey);
  const next = initialWorkspace();
  next.favoriteFlags = ['red'];
  const stale = await workspace.replaceWorkspace(saved, next, [{ key: projectKey, before: null, after: '[]' }]);
  assert.equal(stale, false);
  assert.equal(accountLocal.getItem(projectKey), scripts);
  const set = accountLocal.setItem.bind(accountLocal);
  t.mock.method(accountLocal, 'setItem', (key, value) => {
    if (key === libraryKey) throw new DOMException('Full', 'QuotaExceededError');
    set(key, value);
  });
  await assert.rejects(workspace.replaceWorkspace(saved, next, [
    { key: projectKey, before: scripts, after: '[]' }, { key: libraryKey, before: archive, after: archive + ' ' },
  ]), /Full/);
  assert.equal(accountLocal.getItem(projectKey), scripts);
  assert.equal(accountLocal.getItem(libraryKey), archive);
  assert.equal(accountLocal.getItem('eagle.workspace.v1'), saved);
});
