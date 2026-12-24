import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { accountLocal, accountSession, accountStorageKey, clearAccountStorageScope,
  pauseAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { emptyLibrary, libraryKey, serializeLibrary } from '../builder/library/libraryStore.ts';
import { newScript, projectKey, sessionKey } from '../builder/scripts.ts';
import { builderCreation, continuity } from './continuity.ts';
import { WATCH_FLAG_IDS } from '../dashboard/marketData.ts';
import { initialWorkspace } from '../workspace.ts';
import { captureCheckpoint, currentBackupIdentity, exportLocalBackup, inspectLocalBackup, restoreLocalBackup } from './backup.ts';

const owner = { project: 'https://test.invalid', actorId: 'account:a' };
const signIn = () => setAccountStorageScope(owner.project, owner.actorId);
const workspace = 'eagle.workspace.v1';
const defaults = 'eagle.chart.defaults.v1';
const charts = 'eagle.builder.charts.dashboard:1.panel:1';
const links = 'eagle.builder.links.v1.dashboard:1';
const recovery = 'eagle.builder.failed-save.v1.';
const saved = JSON.stringify(initialWorkspace());

afterEach(() => {
  clearAccountStorageScope();
  localStorage.clear();
  window.sessionStorage.clear();
});

test('exporting the previous workspace is read-only and uses current preferences', async () => {
  signIn();
  accountLocal.setItem(workspace, saved);
  accountLocal.setItem(defaults, '{"priceAxis":"right"}');
  const earlier = JSON.stringify({ ...initialWorkspace(), profile: { username: 'Earlier' } });
  const json = await exportLocalBackup(owner, earlier);
  assert.match(json, /Earlier/);
  assert.match(json, /priceAxis/);
  assert.equal(accountLocal.getItem(workspace), saved);
  assert.equal(inspectLocalBackup(owner, json).canRestore, false);
});

test('previous workspace restores the matching script revision and rejects a mixed backup', async () => {
  signIn();
  const file = newScript('Panel', [], 'function Panel() { return <div>A</div> }');
  const raw = JSON.stringify({ ...initialWorkspace(), catalogApps: [{ kind: 'custom:' + file.id, section: file.section,
    name: file.name, source: file.source, engine: 'jsx' }] });
  accountLocal.setItem(projectKey, JSON.stringify([file]));
  const checkpoint = captureCheckpoint(raw);
  const newer = JSON.stringify([{ ...file, source: 'function Panel() { return <div>B</div> }' }]);
  accountLocal.setItem(projectKey, newer);
  const coherent = await exportLocalBackup(owner, undefined, checkpoint);
  const mixed = JSON.parse(coherent);
  mixed.entries.find((item: {key: string}) => item.key === projectKey).value = newer;
  accountLocal.removeItem(projectKey);
  assert.throws(() => inspectLocalBackup(owner, JSON.stringify(mixed)), /incompatible/);
  await restoreLocalBackup(owner, coherent);
  assert.equal(accountLocal.getItem(projectKey), checkpoint.projects);
  assert.equal(accountLocal.getItem(workspace), raw);
});

test('a scripts-only recovery cannot pass as a deletion of prior scripts', async () => {
  signIn();
  continuity('builder').confirm();
  accountLocal.setItem(projectKey, JSON.stringify([newScript('Metric', [], 'PRICE * 2')]));
  const json = await exportLocalBackup(owner);
  accountLocal.removeItem(projectKey);
  await restoreLocalBackup(owner, json);
  assert.equal(builderCreation(projectKey).pending(), true);
  assert.equal(builderCreation(libraryKey).pending(), false);
});

test('standalone, paused and signed-out contexts cannot use account backups', async () => {
  localStorage.setItem(workspace, saved);
  assert.equal(currentBackupIdentity(), undefined);
  await assert.rejects(exportLocalBackup(owner), /active account/);
  signIn();
  assert.deepEqual(currentBackupIdentity(), owner);
  const empty = await exportLocalBackup(owner);
  assert.equal(inspectLocalBackup(owner, empty).entries, 0);
  assert.equal(inspectLocalBackup(owner, empty).canRestore, false);
  await assert.rejects(restoreLocalBackup(owner, empty), /no data/);
  pauseAccountStorageScope();
  assert.equal(currentBackupIdentity(), undefined);
  assert.throws(() => inspectLocalBackup(owner, empty), /active account/);
  clearAccountStorageScope();
  await assert.rejects(restoreLocalBackup(owner, empty), /active account/);
  assert.equal(localStorage.getItem(workspace), saved);
});

test('only explicitly supported account stores round-trip, without normalizing or publishing', async t => {
  signIn();
  const script = newScript('Indicator', [], 'saved source');
  const draft = { ...script, baseline: script.source, source: 'unsaved edit', pinned: true };
  const group = { filters: { volume: 100 }, period: 'D', alerts: [{ symbol: 'ABC', condition: 'above', price: 2 }] };
  const values = new Map([
    [workspace, JSON.stringify({ ...initialWorkspace(), profile: { username: 'Mine' } }, null, 2)],
    [projectKey, JSON.stringify([script])],
    [libraryKey, serializeLibrary(emptyLibrary())],
    [defaults, '{"priceAxis":"right"}'],
    [charts, '{"main":{"zoom":true}}'],
    [links, JSON.stringify({ groups: { [WATCH_FLAG_IDS[0]]: group }, panels: { panel: { zoom: 2 } } })],
    [recovery + script.id, JSON.stringify(draft)],
  ]);
  for (const [key, value] of values) accountLocal.setItem(key, value);
  localStorage.setItem('sb-test-auth-token', 'excluded');
  localStorage.setItem(workspace, 'excluded');
  localStorage.setItem('eagle.account.v1:other:actor:' + workspace, 'excluded');
  accountSession.setItem(sessionKey, 'excluded');
  for (const key of [sessionKey, 'eagle.signed-out', 'eagle.sync.queue', 'eagle.chart.defaults.v2',
    'eagle.builder.failed-save.v10.script', 'eagle.workspace.v1.copy', 'sb-test-auth-token']) {
    accountLocal.setItem(key, 'excluded');
  }
  const locks = t.mock.method(navigator.locks, 'request', async (name: string, callback: () => void) => {
    assert.equal(name, accountStorageKey(workspace));
    return callback();
  });
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected request'); });
  const json = await exportLocalBackup(owner);
  assert.doesNotMatch(json, /excluded/);
  const plan = inspectLocalBackup(owner, json);
  assert.deepEqual(plan, { createdAt: JSON.parse(json).createdAt, workspace: true, scripts: 1, library: true,
    preferences: 3, recovery: 1, entries: 7, conflicts: 7, canRestore: false });
  for (const key of values.keys()) accountLocal.removeItem(key);
  const preview = inspectLocalBackup(owner, json);
  assert.deepEqual(preview, { ...plan, conflicts: 0, canRestore: true });
  for (const key of values.keys()) assert.equal(accountLocal.getItem(key), null);
  assert.deepEqual(await restoreLocalBackup(owner, json), preview);
  for (const [key, value] of values) assert.equal(accountLocal.getItem(key), value);
  assert.equal(locks.mock.callCount(), 2);
  assert.equal(network.mock.callCount(), 0);
  assert.equal(localStorage.getItem(workspace), 'excluded');
  assert.equal(accountSession.getItem(sessionKey), 'excluded');
  assert.equal(accountLocal.getItem('eagle.sync.queue'), 'excluded');
});

test('both caller and file must match this project and account', async () => {
  signIn();
  accountLocal.setItem(workspace, saved);
  const json = await exportLocalBackup(owner);
  accountLocal.removeItem(workspace);
  for (const mismatch of [{ ...owner, actorId: 'b' }, { ...owner, project: 'other' }]) {
    const foreign = JSON.stringify({ ...JSON.parse(json), ...mismatch });
    await assert.rejects(exportLocalBackup(mismatch));
    assert.throws(() => inspectLocalBackup(owner, foreign));
    await assert.rejects(restoreLocalBackup(owner, foreign));
    await assert.rejects(restoreLocalBackup(mismatch, foreign));
  }
  assert.equal(localStorage.length, 0);
});

test('malformed, unsupported, duplicated and credential-bearing records fail before any write', async () => {
  signIn();
  accountLocal.setItem(defaults, '{}');
  const data = JSON.parse(await exportLocalBackup(owner));
  accountLocal.removeItem(defaults);
  const file = newScript('Panel', []);
  const cases = [
    { version: 2 }, { createdAt: 'bad' }, { auth: {} }, { format: 'other' }, { entries: null },
    ...[
      [defaults, '{}'], ['sb-test-auth-token', '{}'], [sessionKey, '{}'], [accountStorageKey(workspace), saved],
      [workspace, '{}'], [workspace, JSON.stringify({ ...initialWorkspace(), access_token: 'private' })],
      [projectKey, JSON.stringify([file, file])], [libraryKey, '{"schema":2}'],
      [charts, '{"main":{"zoom":2}}'], [links, '{"groups":{},"panels":{"a":{"apiKey":"private"}}}'],
      [links, '{"groups":{},"panels":{"a":{"__proto__":{}}}}'], [recovery + 'wrong-id', JSON.stringify(file)],
      [recovery + file.id, JSON.stringify({ ...file, baseline: 123 })], [charts + '/other', '{}'],
    ].map(([key, value]) => ({ entries: [...data.entries, { key, value }] })),
  ];
  for (const patch of cases) {
    const json = JSON.stringify({ ...data, ...patch });
    assert.throws(() => inspectLocalBackup(owner, json));
    await assert.rejects(restoreLocalBackup(owner, json));
    assert.equal(localStorage.length, 0);
  }
  accountLocal.setItem(links, '{"groups":{},"panels":{"a":{"refresh_token":"private"}}}');
  await assert.rejects(exportLocalBackup(owner), /unsafe/);
  assert.ok(accountLocal.getItem(links));
});

async function ready() {
  signIn();
  accountLocal.setItem(workspace, saved);
  accountLocal.setItem(defaults, '{}');
  const json = await exportLocalBackup(owner);
  localStorage.clear();
  assert.equal(inspectLocalBackup(owner, json).canRestore, true);
  return json;
}

test('rechecks conflicts inside the lock, including unreadable or empty strings', async t => {
  const json = await ready();
  t.mock.method(navigator.locks, 'request', async (_name: string, callback: () => void) => {
    accountLocal.setItem(workspace, '');
    return callback();
  });
  await assert.rejects(restoreLocalBackup(owner, json), /already exists/);
  assert.equal(accountLocal.getItem(workspace), '');
  assert.equal(accountLocal.getItem(defaults), null);
});

test('sign-out and sign-in while waiting for the lock invalidate pending operations', async t => {
  const json = await ready();
  t.mock.method(navigator.locks, 'request', async (_name: string, callback: () => void) => {
    clearAccountStorageScope();
    signIn();
    return callback();
  });
  await assert.rejects(restoreLocalBackup(owner, json), /session changed/);
  await assert.rejects(exportLocalBackup(owner), /session changed/);
  assert.equal(localStorage.length, 0);
});

test('missing Web Locks cannot bypass the workspace lock', async () => {
  const json = await ready();
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'locks')!;
  Object.defineProperty(navigator, 'locks', { value: undefined });
  try {
    assert.equal(inspectLocalBackup(owner, json).canRestore, false);
    await assert.rejects(restoreLocalBackup(owner, json), /Web Locks/);
    assert.equal(localStorage.length, 0);
  } finally { Object.defineProperty(navigator, 'locks', descriptor); }
});

test('quota failure rolls back only this attempt, preserving unrelated or newly edited data', async t => {
  const json = await ready();
  const write = accountLocal.setItem;
  write('unrelated', 'before');
  let concurrent = false;
  t.mock.method(accountLocal, 'setItem', (key: string, value: string) => {
    if (key !== workspace) return write(key, value);
    assert.equal(accountLocal.getItem(defaults), '{}');
    if (concurrent) write(defaults, '{"grid":false}');
    throw Error('quota');
  });
  await assert.rejects(restoreLocalBackup(owner, json), /rolled back/);
  assert.equal(accountLocal.getItem(defaults), null);
  concurrent = true;
  await assert.rejects(restoreLocalBackup(owner, json), /rolled back/);
  assert.equal(accountLocal.getItem(defaults), '{"grid":false}');
  assert.equal(accountLocal.getItem(workspace), null);
  assert.equal(accountLocal.getItem('unrelated'), 'before');
});

test('only an exact navigation-only workspace is replaceable', async () => {
  const json = await ready();
  const fresh = { ...initialWorkspace(), settingsSection: 'profile' };
  accountLocal.setItem(workspace, JSON.stringify(fresh));
  assert.equal(inspectLocalBackup(owner, json).canRestore, true);
  for (const extra of [{ appearance: { theme: 'dark', scale: 1 } }, { futureData: 'unknown' },
    { profile: {} }, { settingsSection: 'unknown' }, { journalSetup: 3 }]) {
    const current = JSON.stringify({ ...fresh, ...extra });
    accountLocal.setItem(workspace, current);
    assert.equal(inspectLocalBackup(owner, json).canRestore, false);
    await assert.rejects(restoreLocalBackup(owner, json), /already exists/);
    assert.equal(accountLocal.getItem(workspace), current);
    assert.equal(accountLocal.getItem(defaults), null);
  }
});

test('a failed verification after writing restores the pristine navigation record exactly', async t => {
  const json = await ready();
  const original = JSON.stringify({ ...initialWorkspace(), settingsSection: 'profile' });
  accountLocal.setItem(workspace, original);
  const read = accountLocal.getItem;
  let fail = true;
  t.mock.method(accountLocal, 'getItem', (key: string) => {
    if (fail && key === defaults && read(workspace) === saved) {
      fail = false;
      throw Error('Read failed');
    }
    return read(key);
  });
  await assert.rejects(restoreLocalBackup(owner, json), /rolled back/);
  assert.equal(read(workspace), original);
  assert.equal(read(defaults), null);
});

test('market token and session settings survive while panel credential fields stop export', async () => {
  signIn();
  const state = initialWorkspace();
  state.looseDashboards.push({ id: 'tool', name: 'Tool', bookmarked: false, panels: [
    { id: 'm', kind: 'top-movers', x: 0, y: 0, w: 12, h: 12, topMovers: { session: 'Regular', sort: 'change-desc' } },
    { id: 'd', kind: 'dex-volume', x: 12, y: 0, w: 12, h: 12, dexFlow: { token: 'WETH', window: '7D' } },
  ] });
  accountLocal.setItem(workspace, JSON.stringify(state));
  const json = await exportLocalBackup(owner);
  assert.match(json, /WETH/);
  assert.match(json, /Regular/);
  for (const field of ['api.key', 'token', 'secret_key', 'authToken', 'refresh_token', 'session']) {
    accountLocal.setItem(links, JSON.stringify({ groups: {}, panels: { panel: { [field]: 'SECRET' } } }));
    await assert.rejects(exportLocalBackup(owner), /unsafe/);
  }
});
