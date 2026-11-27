import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { applyWorkspaceAction, readWorkspace } from './useWorkspace.ts';
import { initialWorkspace } from './workspace.ts';

const storageKey = 'eagle.workspace.v1';
const createFolder = { type: 'create-folder', id: 'ideas', name: 'Ideias' } as const;

function mockStorage(t: TestContext, saved: string | null, blockWrites = false) {
  const entries = new Map(saved === null ? [] : [[storageKey, saved]]);
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: t.mock.fn((key: string, value: string) => {
      if (blockWrites) throw new Error('Storage quota exceeded');
      entries.set(key, value);
    }),
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return storage;
}

for (const [description, saved] of [
  ['malformed JSON', '{invalid'],
  ['a newer format', JSON.stringify({ ...initialWorkspace(), version: 3 })],
]) {
  test(`an edit preserves saved data with ${description}`, t => {
    const storage = mockStorage(t, saved);
    const loaded = readWorkspace();
    assert.match(loaded.warning, /foram preservadas/);

    const result = applyWorkspaceAction(loaded, createFolder);

    assert.equal(result.state.activeFolderId, 'ideas');
    assert.equal(result.warning, loaded.warning);
    assert.equal(storage.setItem.mock.callCount(), 0);
    assert.equal(storage.getItem(storageKey), saved);
  });
}

test('an edit is saved when storage is available', t => {
  const storage = mockStorage(t, null);
  const result = applyWorkspaceAction(readWorkspace(), createFolder);

  assert.equal(result.warning, '');
  assert.equal(storage.setItem.mock.callCount(), 1);
  assert.equal(storage.getItem(storageKey), JSON.stringify(result.state));
  assert.deepEqual(readWorkspace().state, result.state);
});

test('a write failure keeps the warning and the saved data while edits continue in the tab', t => {
  const saved = JSON.stringify(initialWorkspace());
  const storage = mockStorage(t, saved, true);
  const result = applyWorkspaceAction(readWorkspace(), createFolder);
  assert.match(result.warning, /salvar com segurança/);
  assert.equal(result.state.activeFolderId, 'ideas');

  const next = applyWorkspaceAction(result, { type: 'rename-folder', id: 'ideas', name: 'Radar' });

  assert.equal(next.state.folders.find(folder => folder.id === 'ideas')?.name, 'Radar');
  assert.equal(next.warning, result.warning);
  assert.equal(storage.setItem.mock.callCount(), 1);
  assert.equal(storage.getItem(storageKey), saved);
});
