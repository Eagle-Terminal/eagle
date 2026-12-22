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
    return <JournalNotebookPanel notebook={state.journalNotebook} apply={apply} author="@writer" />;
  }
  function Workspace() {
    const [hidden, setHidden] = useState(false);
    toggle = setHidden;
    return <Activity mode={hidden ? 'hidden' : 'visible'}><Notebook /></Activity>;
  }
  const { container } = await render(<Workspace />);
  await click(byLabel('New Note'));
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

test('pinning a note and saving a thesis keep the author and content in the signed-in workspace', async () => {
  const project = 'https://test.invalid';
  setAccountStorageScope(project, 'writer');
  const other = await import('../accountStorage.ts?other-writer');
  other.setAccountStorageScope(project, 'reader');
  function Notebook() {
    const { state, apply } = useWorkspace();
    return <JournalNotebookPanel notebook={state.journalNotebook} apply={apply} author="@writer" theses={state.journalTheses} />;
  }
  const { container } = await render(<Notebook />);
  await click(byLabel('New Note'));
  const title = byLabel('Note title');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(title, 'Private research');
  await dispatch(title, new window.Event('input', { bubbles: true }));
  const body = byLabel('Note content');
  body.textContent = 'Text for a private report';
  await dispatch(body, new window.Event('input', { bubbles: true }));
  await click(byLabel('Pin note Private research'));
  assert.equal(byLabel('Pin note Private research').getAttribute('aria-pressed'), 'true');
  await act(async () => {
    await click([...container.querySelectorAll('button')].find(item => item.textContent === 'Create Thesis'));
    await import('./NotebookTheses.tsx');
  });
  const editor = byLabel('Thesis editor');
  assert.equal((byLabel('Summary', editor) as HTMLTextAreaElement).value, 'Text for a private report');
  await click(editor.querySelector('button[type="submit"]'));
  const state = readWorkspace().state;
  const report = state.journalTheses![0];
  assert.equal(report.audit[0].actor, '@writer');
  assert.equal(report.source.id, Object.keys(state.journalNotebook!.entries)[0]);
  assert.equal(report.body, 'Text for a private report');
  assert.equal(localStorage.getItem('eagle.workspace.v1'), null);
  assert.equal(other.accountLocal.getItem('eagle.workspace.v1'), null);
});
