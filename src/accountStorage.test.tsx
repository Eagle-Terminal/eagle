import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { byLabel, cleanup, click, render } from '../test/render.mjs';
import { AccessActor } from './access/actor.ts';
import { setAccessTokenProvider } from './eagleFetch.ts';
import { App } from './App.tsx';
import {
  accountLocal, accountSession, accountStorageKey, clearAccountStorageScope, matchesStorageChange,
  setAccountStorageScope, storageGeneration,
} from './accountStorage.ts';
import { applyWorkspaceAction, readWorkspace, useWorkspace } from './useWorkspace.ts';
import { initialWorkspace } from './workspace.ts';
import { emptyLibrary, libraryKey, readLibrary, serializeLibrary } from './builder/library/libraryStore.ts';
import { initialSession, keepFailedSave, newScript, projectKey, readProjects, sessionKey } from './builder/scripts.ts';

const project = 'https://test.invalid';
const workspaceKey = 'eagle.workspace.v1';
const recoveryKey = 'eagle.builder.failed-save.v1.';
const storageEvent = (key: string | null) => new window.StorageEvent('storage', { key, storageArea: localStorage });

afterEach(async () => {
  await cleanup();
  clearAccountStorageScope();
  localStorage.clear();
  window.sessionStorage.clear();
});

test('workspace, Builder recovery, tabs and library stay separate across projects, accounts and standalone storage', async () => {
  // Independent module instances simulate fresh documents with the same origin.
  const second = await import('./accountStorage.ts?other-account');
  const other = await import('./accountStorage.ts?other-project');
  second.setAccountStorageScope(project, 'b');
  other.setAccountStorageScope('https://other.invalid', 'a');
  const file = newScript('Indicator', [], 'private script');
  const library = emptyLibrary();
  for (const [storage, session] of [
    [localStorage, window.sessionStorage], [second.accountLocal, second.accountSession], [other.accountLocal, other.accountSession],
  ]) {
    storage.setItem(workspaceKey, JSON.stringify({ ...initialWorkspace(), profile: { name: 'Private' } }));
    storage.setItem(projectKey, JSON.stringify([file]));
    storage.setItem(libraryKey, serializeLibrary(library));
    storage.setItem(recoveryKey + file.id, JSON.stringify(file));
    session.setItem(sessionKey, JSON.stringify({ files: [file], active: file.id }));
  }
  setAccountStorageScope(project, 'a');
  assert.equal(readWorkspace().state.profile?.name, undefined);
  assert.deepEqual(readProjects(), []);
  assert.notEqual(readLibrary().actor, library.actor);
  assert.equal(initialSession().files[0].source, '');
  const item = newScript('Panel', [], 'my draft');
  assert.ok(keepFailedSave(item));
  assert.deepEqual(initialSession().files, [item]);
  const tab = newScript('Metric', [], 'my metric');
  accountSession.setItem(sessionKey, JSON.stringify({ files: [tab], active: tab.id }));
  assert.deepEqual(initialSession().files, [tab]);
  applyWorkspaceAction(readWorkspace(), { type: 'update-profile', changes: { name: 'Mine' } });
  assert.equal(readWorkspace().state.profile?.name, 'Mine');
  accountLocal.setItem(projectKey, JSON.stringify([item]));
  assert.deepEqual(readProjects(), [item]);
  for (const storage of [localStorage, second.accountLocal, other.accountLocal]) {
    assert.equal(JSON.parse(storage.getItem(workspaceKey)!).profile.name, 'Private');
    assert.equal(storage.getItem(projectKey), JSON.stringify([file]));
  }
  assert.equal(matchesStorageChange(storageEvent(second.accountStorageKey(projectKey)), projectKey), false);
  assert.equal(matchesStorageChange(storageEvent(projectKey), projectKey), false);
  assert.equal(matchesStorageChange(storageEvent(accountStorageKey(projectKey)), libraryKey, projectKey), true);
});

test('signed-in workspaces ignore standalone keys and legacy Team account keys from unknown projects', async () => {
  const anonymous = JSON.stringify(initialWorkspace());
  const other = await import('./accountStorage.ts?team-member');
  other.setAccountStorageScope(project, 'b');
  other.accountLocal.setItem(workspaceKey, anonymous);
  localStorage.setItem(workspaceKey, anonymous);
  const formerKey = 'eagle.workspace.account.a';
  const previous = JSON.stringify({ ...initialWorkspace(), profile: { name: 'Other project' } });
  localStorage.setItem(formerKey, previous);
  setAccountStorageScope(project, 'a');
  assert.equal(readWorkspace().state.profile?.name, undefined);
  applyWorkspaceAction(readWorkspace(), { type: 'create-folder', id: 'ideas', name: 'Ideias' });
  assert.equal(readWorkspace().state.folders.some(folder => folder.id === 'ideas'), true);
  assert.equal(other.accountLocal.getItem(workspaceKey), anonymous);
  assert.equal(localStorage.getItem(workspaceKey), anonymous);
  assert.equal(localStorage.getItem(formerKey), previous);
});

test('sign-out locks storage and stale callbacks cannot switch accounts in the same document', () => {
  setAccountStorageScope(project, 'a');
  const generation = storageGeneration();
  setAccountStorageScope(project, 'a');
  assert.equal(storageGeneration(), generation);
  accountLocal.setItem(projectKey, 'a');
  clearAccountStorageScope();
  assert.throws(() => accountLocal.getItem(projectKey), /locked/);
  assert.throws(() => accountSession.setItem(sessionKey, 'stale'), /locked/);
  assert.throws(() => accountLocal.removeItem(projectKey), /locked/);
  assert.equal(matchesStorageChange(storageEvent(null), projectKey), false);
  assert.equal(keepFailedSave(newScript('Panel', [])), false);
  assert.throws(() => setAccountStorageScope(project, 'b'), /Reload/);
  assert.throws(() => setAccountStorageScope(project, ''), /Missing/);
  assert.throws(() => accountLocal.setItem(projectKey, 'stale'), /locked/);
  setAccountStorageScope(project, 'a');
  assert.notEqual(storageGeneration(), generation);
  assert.equal(accountLocal.getItem(projectKey), 'a');
  assert.equal(localStorage.getItem(projectKey), null);
});

test('a Builder save waiting on a workspace lock cannot resume after sign-out', async t => {
  setAccountStorageScope(project, 'a');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  t.mock.method(navigator.locks, 'request', async (key: string, operation: () => void) => {
    assert.equal(key, accountStorageKey(workspaceKey));
    await gate;
    return operation();
  });
  let workspace!: ReturnType<typeof useWorkspace>;
  function Recorder() {
    workspace = useWorkspace();
    return null;
  }
  await render(<Recorder />);
  const prepare = t.mock.fn(() => { throw Error('Stale save'); });
  const save = workspace.commitBuilderProject(projectKey, prepare);
  clearAccountStorageScope();
  setAccountStorageScope(project, 'a');
  release();
  await assert.rejects(save, /session changed/);
  assert.equal(prepare.mock.callCount(), 0);
  assert.equal(accountLocal.getItem(projectKey), null);
});

test('authenticated sign-out delegates to the session owner and ignores the local exit screen', async t => {
  setAccountStorageScope(project, 'a');
  accountLocal.setItem('eagle.signed-out', '1');
  localStorage.setItem('eagle.signed-out', '1');
  const exit = t.mock.fn();
  setAccessTokenProvider(async () => 'test-only', { url: project, key: 'test-only' });
  t.after(() => setAccessTokenProvider(null));
  const requests = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, project + '/rest/v1/rpc/eagle_team_profile');
    return Response.json({ id: 'a', username: 'writer' });
  });
  await render(<AccessActor value={{ id: 'a', role: 'member' }}><App onSignOut={exit} /></AccessActor>);
  assert.equal(requests.mock.callCount(), 1);
  await click(byLabel('Profile picture'));
  for (const name of ['Account menu', 'Sign out of Eagle']) {
    const button = [...byLabel(name).querySelectorAll('button')].find(item => item.textContent?.trim() === 'Sign out');
    assert.ok(button);
    await click(button);
  }
  assert.equal(exit.mock.callCount(), 1);
});
