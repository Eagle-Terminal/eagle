import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { act, useState } from 'react';
import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import {
  accountLocal, accountSession, clearAccountStorageScope, setAccountStorageScope,
} from '../accountStorage.ts';
import { Builder } from './Builder.tsx';
import { newScript, sessionKey } from './scripts.ts';
import { newPublishDraft } from './publishDraft.ts';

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

test('Publish sends the current revision once, without a form or a private save', async t => {
  const request = Promise.withResolvers<string>();
  const publish = t.mock.fn(async () => request.promise);
  const save = t.mock.fn(async () => {});
  const { container } = await render(<Builder projects={[]} storageError={false} onSave={save} onPublish={publish} />);
  await click(byLabel('Publish'));
  assert.equal(container.querySelector('dialog'), null);
  assert.equal((byLabel('Publish') as HTMLButtonElement).disabled, true);
  assert.equal(publish.mock.callCount(), 1);
  assert.equal(save.mock.callCount(), 0);
  await act(async () => request.resolve('1.0.0'));
  assert.match(container.textContent!, /Published v1.0.0/);
});

test('one-click updates preserve protected access and the original publication details', async t => {
  const draft = { ...newPublishDraft(file), description: 'Original', protected: true };
  const publish = t.mock.fn(async (_input: unknown) => '1.0.1');
  const published = new Map([[file.id, { draft, version: '1.0.0' }]]);
  await render(<Builder projects={[]} storageError={false} onSave={async () => {}} onPublish={publish} published={published}/>);
  await click(byLabel('Publish'));
  assert.equal(publish.mock.callCount(), 1);
  assert.deepEqual(publish.mock.calls[0].arguments[0], {
    file: { id: file.id, name: file.name, type: file.type, source: file.source, section: file.section },
    draft, expectedVersion: '1.0.0', thumbnail: undefined,
  });
});
