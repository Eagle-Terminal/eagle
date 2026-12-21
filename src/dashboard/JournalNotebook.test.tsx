import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { Activity, act, useState } from 'react';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import { clearAccountStorageScope, pauseAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { readWorkspace, useWorkspace } from '../useWorkspace.ts';
import { JournalNotebookPanel } from './JournalNotebook.tsx';

afterEach(async () => {
  await cleanup();
  clearAccountStorageScope();
  localStorage.clear();
});

test('Journal preserves interrupted autosaves until explicit retry in the same workspace', async t => {
  const unlock = () => setAccountStorageScope('https://test.invalid', 'writer');
  unlock();
  let toggle!: (hidden: boolean) => void;
  function Notebook() {
    const { state, apply } = useWorkspace();
    return <JournalNotebookPanel notebook={state.journalNotebook} apply={apply} />;
  }
  function Workspace() {
    const [hidden, setHidden] = useState(false);
    toggle = setHidden;
    return <Activity mode={hidden ? 'hidden' : 'visible'}><Notebook /></Activity>;
  }
  const { container } = await render(<Workspace />);
  await click(container.querySelector('button.journal-primary'));
  const saved = () => Object.values(readWorkspace().state.journalNotebook!.entries)[0];
  assert.equal(saved().text, '');
  const gate = Promise.withResolvers<void>();
  const locks = t.mock.method(navigator.locks, 'request', async (_key: string, operation: () => void) => {
    await gate.promise;
    return operation();
  });
  const title = byLabel('Note title');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(title, 'Private title');
  await dispatch(title, new window.Event('input', { bubbles: true }));
  const body = byLabel('Note content');
  body.textContent = 'Text still being edited';
  await dispatch(body, new window.Event('input', { bubbles: true }));
  assert.equal(locks.mock.callCount(), 2);
  pauseAccountStorageScope();
  await act(async () => toggle(true));
  await act(async () => gate.resolve());
  unlock();
  await act(async () => toggle(false));
  assert.equal(saved().title, '');
  assert.equal(saved().text, '');
  assert.equal((byLabel('Note title') as HTMLInputElement).value, 'Private title');
  assert.equal(byLabel('Note content').textContent, 'Text still being edited');
  await click([...container.querySelectorAll('button')].find(item => item.textContent === 'Retry save'));
  assert.equal(saved().title, 'Private title');
  assert.equal(saved().text, 'Text still being edited');
  assert.doesNotMatch(container.textContent!, /Unsaved changes/);
});
