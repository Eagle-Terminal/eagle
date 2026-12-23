import { render, click } from '../../test/render.mjs';
import { act } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { readWorkspace, useWorkspace } from '../useWorkspace.ts';
import { initialWorkspace } from '../workspace.ts';
import { Persistence, PersistenceSettings } from './Persistence.tsx';
import { projectWorkspace } from './workspaceProjection.ts';
import { openWorkspaceStore } from './workspaceStore.ts';

test('workspace settings require opt-in, confirm conflicts, checkpoint and pause independently', async t => {
  const accountId = crypto.randomUUID();
  const project = 'https://test.invalid';
  setAccountStorageScope(project, accountId);
  setAccessTokenProvider(async () => 'test-only', { url: project, key: 'test-only' });
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
  const commands: string[] = [];
  const generation = crypto.randomUUID();
  const remote = initialWorkspace();
  remote.looseDashboards.push({ id: 'my-page', name: 'Research', bookmarked: false });
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, '/api/access');
    assert.equal(init?.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init?.headers.get('X-Eagle-Sync'), 'workspace');
    const body = JSON.parse(init.body);
    assert.equal(body.accountId, accountId);
    commands.push(body.action);
    return Response.json({ generation, rev: 1, reset: true, changes: projectWorkspace(remote) });
  });
  t.mock.method(navigator.locks, 'request', async (_key, ...args) => args.at(-1)({}));
  let workspace!: ReturnType<typeof useWorkspace>;
  function Panel() {
    workspace = useWorkspace();
    return <Persistence accountId={accountId} workspace={workspace}><PersistenceSettings /></Persistence>;
  }
  const page = await render(<Panel />);
  t.after(async () => {
    await page.unmount();
    setAccessTokenProvider(null);
    clearAccountStorageScope();
    localStorage.clear();
    Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  const button = (label: string) => {
    const button = Array.from(page.container.querySelectorAll('button')).find(b => b.textContent === label);
    assert.ok(button, label);
    return button;
  };
  async function waitFor(text: string) {
    for (let n = 0; n < 100; n++) {
      if (page.container.textContent?.includes(text)) return;
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    }
    assert.fail(page.container.textContent);
  }
  await act(async () => { assert.ok(await workspace.apply({ type: 'create-folder', id: 'keep', name: 'My folder' })); });
  assert.equal(commands.length, 0);
  await click(button('Enable workspace sync'));
  await click(button('Sync workspace now'));
  await waitFor('Use account version');
  assert.ok(readWorkspace().state.folders.some(folder => folder.id === 'keep'));
  await click(button('Use account version'));
  await waitFor('Workspace synced');
  assert.equal(readWorkspace().state.looseDashboards[0].name, 'Research');
  const store = await openWorkspaceStore(accountId, new AbortController().signal);
  try { assert.match((await store.recovery())!, /My folder/); } finally { store.close(); }
  await click(button('Pause workspace sync'));
  assert.ok(button('Enable workspace sync'));
  assert.ok(button('Enable on this browser'));
  assert.deepEqual(commands, ['workspacePull', 'workspacePull']);
});
