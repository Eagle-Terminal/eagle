import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { act, Activity, useState } from 'react';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import {
  accountLocal, accountSession, clearAccountStorageScope, pauseAccountStorageScope, setAccountStorageScope,
} from '../accountStorage.ts';
import { Builder } from './Builder.tsx';
import { newScript, sessionKey } from './scripts.ts';
import { libraryKey } from './library/libraryStore.ts';

const unlock = () => setAccountStorageScope('https://test.invalid', 'author');
const file = newScript('Panel', [], 'function Panel() { return null }');

beforeEach(() => {
  unlock();
  accountSession.setItem(sessionKey, JSON.stringify({ active: file.id, files: [file] }));
});
afterEach(async () => {
  await cleanup();
  clearAccountStorageScope();
  localStorage.clear();
  sessionStorage.clear();
});

for (const action of ['save', 'delete']) {
  test('a remote edit invalidates an already open ' + action + ' dialog', async t => {
    const operation = t.mock.fn(async () => {});
    let update!: () => void;
    const saved = { ...file, source: file.baseline };
    function Studio() {
      const [projects, setProjects] = useState([saved]);
      update = () => setProjects([{ ...saved, source: 'function Panel(){ return <div>New</div> }' }]);
      return <Builder projects={projects} storageError={false} onSave={operation} onDelete={operation} />;
    }
    accountSession.setItem(sessionKey, JSON.stringify({ active: file.id, files: [saved] }));
    const { container } = await render(<Studio />);
    if (action === 'save') await click(byLabel('Save'));
    else {
      await click(byLabel('Script options for ' + file.name));
      await click(byLabel('Script actions for ' + file.name).querySelector('.menu-delete'));
    }
    await act(async () => update());
    await click(action === 'save' ? byLabel('Save script').querySelector('[type=submit]') : container.querySelector('.eb-discard'));
    assert.equal(operation.mock.callCount(), 0);
    assert.match(container.textContent!, /changed while the dialog was open/);
  });
}

for (const action of ['failed save', 'successful save', 'delete']) {
  test('a late ' + action + ' cannot overwrite or remove newer recovery data', async t => {
    const pending = Promise.withResolvers<void>();
    const operation = t.mock.fn(() => pending.promise);
    const { container, unmount } = await render(<Builder projects={[{ ...file, source: file.baseline }]}
      storageError={false} onSave={operation} onDelete={operation} />);
    if (action === 'delete') {
      await click(byLabel('Script options for ' + file.name));
      await click(byLabel('Script actions for ' + file.name).querySelector('.menu-delete'));
      await click(container.querySelector('.eb-discard'));
    } else {
      await click(byLabel('Save'));
      await click(byLabel('Save script').querySelector('[type=submit]'));
    }
    assert.equal(operation.mock.callCount(), 1);
    clearAccountStorageScope();
    await unmount();
    unlock();
    const key = 'eagle.builder.failed-save.v1.' + file.id;
    const newer = JSON.stringify({ ...file, source: file.source + '\n' });
    accountLocal.setItem(key, newer);
    await act(async () => {
      if (action === 'failed save') pending.reject(new Error('Interrupted'));
      else pending.resolve();
    });
    assert.equal(accountLocal.getItem(key), newer);
  });
}

test('a same-account retry restores the publication form, its image and editor source', async t => {
  const publish = t.mock.fn(async () => '1.0.0');
  let toggle!: (hidden: boolean) => void;
  function Workspace() {
    const [hidden, setHidden] = useState(false);
    toggle = setHidden;
    return <Activity mode={hidden ? 'hidden' : 'visible'}>
      <Builder projects={[]} storageError={false} onSave={async () => {}} onPublish={publish} />
    </Activity>;
  }
  const { container } = await render(<Workspace />);
  await click(byLabel('Publish'));
  const image = byLabel('Custom thumbnail');
  Object.defineProperty(image, 'files', { value: [new File([], 'cover.png', { type: 'image/png' })] });
  await dispatch(image, new window.Event('change', { bubbles: true }));
  const preview = () => container.querySelector<HTMLImageElement>('.eb-thumbnail-image img')?.src;
  const original = preview();
  assert.ok(original?.startsWith('blob:'));
  await click([...container.querySelectorAll('[role=tab]')].find(item => item.textContent === 'Overview'));
  const description = byLabel('Description');
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(description, 'My overview');
  await dispatch(description, new window.Event('input', { bubbles: true }));
  pauseAccountStorageScope();
  await act(async () => toggle(true));
  unlock();
  await act(async () => toggle(false));
  assert.equal((byLabel('Description') as HTMLTextAreaElement).value, 'My overview');
  assert.equal((byLabel('Source code') as HTMLTextAreaElement).value, file.source);
  assert.ok(preview()?.startsWith('blob:'));
  assert.notEqual(preview(), original);
  assert.equal(publish.mock.callCount(), 0);
  assert.equal(accountLocal.getItem(libraryKey), null);
});
