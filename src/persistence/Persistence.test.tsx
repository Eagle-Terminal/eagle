import { render, click } from '../../test/render.mjs';
import { act } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Persistence, PersistenceSettings } from './Persistence.tsx';
import { readWorkspace, useWorkspace } from '../useWorkspace.ts';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { cacheKey } from './client.ts';

const accountId = crypto.randomUUID();
const project = 'https://test.invalid';

test('appearance sync starts at login, preserves local data and pauses on request', async t => {
  setAccountStorageScope(project, accountId);
  setAccessTokenProvider(async () => 'test-only', { url: project, key: 'test-only' });
  t.after(() => { setAccessTokenProvider(null); clearAccountStorageScope(); localStorage.clear(); });
  const commands: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, '/api/access');
    assert.equal(init?.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init?.headers.get('X-Eagle-Sync'), '1');
    commands.push(JSON.parse(init?.body));
    return Response.json({ generation: 'g1', cursor: 1, reset: true, more: false,
      documents: [{ key: 'preferences.appearance', rev: 1, value: { theme: 'golden-hour', scale: 1.15 } }] });
  });
  t.mock.method(navigator.locks, 'request', async (_key, ...args) => args.at(-1)({}));
  let workspace!: ReturnType<typeof useWorkspace>;
  function Panel() {
    workspace = useWorkspace();
    return <Persistence accountId={accountId} workspace={workspace}><PersistenceSettings /></Persistence>;
  }
  const page = await render(<Panel />);
  t.after(() => page.unmount());
  const button = (label: string) => {
    const button = Array.from(page.container.querySelectorAll('button')).find(b => b.textContent === label);
    assert.ok(button);
    return button;
  };
  await act(async () => { assert.ok(await workspace.apply({ type: 'create-folder', id: 'keep', name: 'Private notes' })); });
  assert.equal(commands.length, 0);
  assert.ok(button('Pause on this browser'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1300)); });
  assert.deepEqual(commands, [{ action: 'syncPull', accountId, cursor: 0 }]);
  assert.equal(workspace.state.appearance?.theme, 'golden-hour');
  assert.equal(readWorkspace().state.folders.find(f => f.id === 'keep')?.name, 'Private notes');
  assert.ok(!accountLocal.getItem(cacheKey)?.includes('Private notes'));
  await click(button('Pause on this browser'));
  assert.ok(button('Enable on this browser'));
});

test('workspace edits are not acknowledged as saved when local persistence fails', async t => {
  setAccountStorageScope(project, accountId);
  t.after(() => { clearAccountStorageScope(); localStorage.clear(); });
  t.mock.method(accountLocal, 'setItem', () => { throw Error('Quota exceeded'); });
  let workspace!: ReturnType<typeof useWorkspace>;
  function Panel() { workspace = useWorkspace(); return null; }
  const page = await render(<Panel />);
  t.after(() => page.unmount());
  await act(async () => {
    assert.equal(await workspace.apply({ type: 'create-folder', id: 'test', name: 'Notes' }), false);
  });
  assert.ok(workspace.warning);
  assert.equal(workspace.state.activeFolderId, 'test');
});
