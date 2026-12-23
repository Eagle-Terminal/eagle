import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { applyWorkspaceAction, readWorkspace } from '../useWorkspace.ts';
import { initialWorkspace } from '../workspace.ts';
import { exportLocalBackup, maxBackupBytes } from './backup.ts';
import { LocalBackup } from './LocalBackup.tsx';

const owner = { project: 'https://test.invalid', actorId: 'owner' };
const key = 'eagle.workspace.v1';
const saved = JSON.stringify({ ...initialWorkspace(), profile: { username: 'Backup' } });
const button = (text: string) => {
  const match = [...document.querySelectorAll('button')].find(item => item.textContent === text);
  assert.ok(match);
  return match;
};

async function visit() {
  setAccountStorageScope(owner.project, owner.actorId);
  accountLocal.setItem(key, saved);
  const json = await exportLocalBackup(owner);
  accountLocal.removeItem(key);
  applyWorkspaceAction(readWorkspace(), { type: 'open-settings', section: 'profile' });
  assert.equal(readWorkspace().state.settingsSection, 'profile');
  const { container } = await render(<LocalBackup />);
  return { json, container, fresh: accountLocal.getItem(key) };
}

async function choose(json: string, size = json.length) {
  const input = byLabel('Backup file');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ size, text: async () => json }] });
  await dispatch(input, new window.Event('change', { bubbles: true }));
}

afterEach(async () => {
  await cleanup();
  clearAccountStorageScope();
  localStorage.clear();
});

test('backup controls are hidden without an active account', async () => {
  const { container } = await render(<LocalBackup />);
  assert.equal(container.textContent, '');
});

test('a fresh browser can navigate to Profile, review, cancel and explicitly restore', async () => {
  const { json, container, fresh } = await visit();
  assert.match(container.textContent!, /Keep the file private/);
  await choose(json);
  assert.match(container.textContent!, /Workspace included/);
  assert.equal(accountLocal.getItem(key), fresh);
  await click(button('Cancel'));
  assert.equal(accountLocal.getItem(key), fresh);
  await choose(json);
  await click(button('Confirm restore'));
  assert.equal(accountLocal.getItem(key), saved);
  assert.match(container.textContent!, /Backup restored/);
  assert.ok(button('Reload Eagle'));
});

test('rejects invalid files, oversized files and conflicts without offering confirmation', async () => {
  const { json, container } = await visit();
  await choose('invalid');
  assert.match(container.textContent!, /valid Eagle backup/);
  await choose(json, maxBackupBytes + 1);
  assert.match(container.textContent!, /24 MB/);
  const edited = applyWorkspaceAction(readWorkspace(), { type: 'update-profile', changes: { name: 'Local' } });
  await choose(json);
  assert.match(container.textContent!, /Local data already exists/);
  assert.doesNotMatch(container.textContent!, /Confirm restore/);
  assert.equal(accountLocal.getItem(key), edited.saved);
});

test('local edits between preview and confirmation take priority', async () => {
  const { json, container } = await visit();
  await choose(json);
  const edited = applyWorkspaceAction(readWorkspace(), { type: 'create-folder', name: 'Local', id: 'my-folder' });
  await click(button('Confirm restore'));
  assert.match(container.textContent!, /Local data already exists/);
  assert.equal(accountLocal.getItem(key), edited.saved);
});

test('same account signing back in must review the file again', async () => {
  const { json, container, fresh } = await visit();
  await choose(json);
  clearAccountStorageScope();
  setAccountStorageScope(owner.project, owner.actorId);
  await click(button('Confirm restore'));
  assert.match(container.textContent!, /session changed/);
  assert.equal(accountLocal.getItem(key), fresh);
});

test('download uses a local JSON file with no account details in its name', async t => {
  const { fresh } = await visit();
  const link = t.mock.method(window.HTMLAnchorElement.prototype, 'click', function(this: HTMLAnchorElement) {
    assert.match(this.download, /^eagle-backup-\d{4}-\d{2}-\d{2}\.json$/);
    assert.match(this.href, /^blob:/);
  });
  await click(button('Download backup'));
  assert.equal(link.mock.callCount(), 1);
  assert.equal(accountLocal.getItem(key), fresh);
});
