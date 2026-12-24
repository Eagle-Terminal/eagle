import { render, click } from '../../test/render.mjs';
import { act } from 'react';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { applyWorkspaceAction, readWorkspace, useWorkspace } from '../useWorkspace.ts';
import { continuity } from './continuity.ts';
import { exchangeWorkspace, dashboardCodec } from './workspaceSync.ts';
import { journalCodec } from './journalSync.ts';
import { pair } from '../../test/syncPair.ts';
import { initialWorkspace } from '../workspace.ts';
import { Persistence, PersistenceSettings } from './Persistence.tsx';
import { projectWorkspace } from './workspaceProjection.ts';
import { openWorkspaceStore } from './workspaceStore.ts';

const accountId = crypto.randomUUID();

for (const codec of [dashboardCodec, journalCodec]) {
  test(codec.scope + ' recognizes a recreated workspace even after navigation and a recent poll', async t => {
    setAccountStorageScope('https://test.invalid', accountId);
    t.after(() => { clearAccountStorageScope(); localStorage.clear(); });
    const { a, b, api, history } = pair(codec);
    a.state.openPositions = [{ id: 'one', ticker: 'AAPL', shares: 12, averagePrice: 124, side: 'long' }];
    await a.run();
    await b.run();
    accountLocal.setItem('eagle.workspace.v1', JSON.stringify(b.state));
    const before = continuity(codec.scope);
    before.confirm();
    assert.equal(before.missing(), false);
    if (codec.scope === 'journal') localStorage.clear();
    else accountLocal.removeItem('eagle.workspace.v1');
    applyWorkspaceAction(readWorkspace(), { type: 'open-settings', section: 'profile' });
    assert.ok(readWorkspace().saved);
    const epoch = continuity(codec.scope);
    assert.equal(epoch.missing(), true);
    const result = await exchangeWorkspace(accountId, {
      read: () => ({ ...readWorkspace(), lostRecords: epoch.missing }),
      async replace(_, next) { accountLocal.setItem('eagle.workspace.v1', JSON.stringify(next)); return true; },
    }, b.store, api, undefined, true, codec);
    assert.equal(result.state, 'synced');
    assert.deepEqual(codec.project(readWorkspace().state), codec.project(a.state));
    assert.equal(history.length, 1);
  });
}

async function setup(t: TestContext, onPull?: (index: number) => Promise<number>, journal = false) {
  const project = 'https://test.invalid';
  setAccountStorageScope(project, accountId);
  // Isolate this channel using pauses saved by an earlier release.
  for (const scope of ['appearance', 'builder', journal ? 'workspace' : 'journal'])
    accountLocal.setItem('eagle.sync.' + scope + '.enabled.v1', '0');
  setAccessTokenProvider(async () => 'test-only', { url: project, key: 'test-only' });
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
  const commands: string[] = [];
  const generation = crypto.randomUUID();
  const remote = initialWorkspace();
  remote.looseDashboards.push({ id: 'my-page', name: 'Research', bookmarked: false });
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, '/api/access');
    assert.equal(init?.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init?.headers.get('X-Eagle-Sync'), journal ? 'journal' : 'workspace');
    const body = JSON.parse(init.body);
    assert.equal(body.accountId, accountId);
    commands.push(body.action);
    if (journal) {
      assert.equal(body.action, 'journalPull');
      return Response.json({ generation, rev: 1, reset: true, changes: {
        'journal.meta': { version: 1 }, 'notes.journal': { entries: ['one'], folders: [] },
        'notes.journal.item.one': { title: 'Private', text: 'Review' },
      } });
    }
    const rev = onPull ? await onPull(commands.length) : 1;
    return Response.json({ generation, rev, reset: true, changes: projectWorkspace(remote) });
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
  if (journal) return { button, waitFor, commands, accountId };
  await waitFor('Use account version');
  assert.ok(readWorkspace().state.folders.some(folder => folder.id === 'keep'));
  return { button, waitFor, commands, accountId };
}

test('automatic workspace sync requires confirmation, keeps a checkpoint and respects per-channel pauses', async t => {
  const { button, waitFor, commands, accountId } = await setup(t);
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

test('journal starts automatically even when dashboard sync was explicitly paused', async t => {
  const { button, waitFor, commands } = await setup(t, undefined, true);
  await waitFor('Journal synced');
  const local = readWorkspace().state;
  assert.equal(local.journalNotebook?.entries.one.text, 'Review');
  assert.ok(local.folders.some(folder => folder.id === 'keep'));
  for (const scope of ['workspace', 'journal'] as const) {
    const store = await openWorkspaceStore(accountId, new AbortController().signal, scope);
    try {
      const previous = await store.recovery();
      if (scope === 'workspace') assert.equal(previous, null);
      else assert.match(previous!, /My folder/);
    } finally { store.close(); }
  }
  await click(button('Pause journal sync'));
  assert.ok(button('Enable journal sync'));
  assert.ok(button('Enable workspace sync'));
  assert.deepEqual(commands, ['journalPull']);
});

async function pollDuringConflict(t: TestContext, newer = false) {
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<void>();
  const ui = await setup(t, async index => {
    if (index === 2) {
      started.resolve();
      await response.promise;
    }
    return newer && index > 1 ? 2 : 1;
  });
  const choice = ui.button('Use account version');
  await act(async () => {
    document.dispatchEvent(new window.Event('visibilitychange'));
    await started.promise;
  });
  assert.equal(ui.button('Use account version'), choice, 'poll must leave the existing prompt mounted');
  await click(choice);
  assert.deepEqual(ui.commands, ['workspacePull', 'workspacePull']);
  return { ...ui, release: () => act(async () => { response.resolve(); }) };
}

test('a single decision made during an automatic refresh survives the poll', { timeout: 8000 }, async t => {
  const { waitFor, commands, release } = await pollDuringConflict(t);
  await release();
  await waitFor('Workspace synced');
  assert.equal(readWorkspace().state.looseDashboards[0].name, 'Research');
  assert.deepEqual(commands, ['workspacePull', 'workspacePull', 'workspacePull']);
});

test('a queued decision does not apply to a newer remote revision', { timeout: 8000 }, async t => {
  const { waitFor, commands, release } = await pollDuringConflict(t, true);
  await release();
  await waitFor('Use account version');
  assert.ok(readWorkspace().state.folders.some(folder => folder.id === 'keep'));
  assert.deepEqual(commands, ['workspacePull', 'workspacePull', 'workspacePull']);
});

test('pausing discards a decision queued during a poll', { timeout: 8000 }, async t => {
  const { button, waitFor, commands, release } = await pollDuringConflict(t);
  await click(button('Pause workspace sync'));
  await release();
  await click(button('Enable workspace sync'));
  await click(button('Sync workspace now'));
  await waitFor('Use account version');
  assert.ok(readWorkspace().state.folders.some(folder => folder.id === 'keep'));
  assert.deepEqual(commands, ['workspacePull', 'workspacePull', 'workspacePull']);
});
