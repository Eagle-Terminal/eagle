import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace } from '../workspace.ts';
import { pair } from '../../test/syncPair.ts';

test('an empty browser can sign in first without publishing defaults or blocking existing work', async () => {
  const { a, b, history } = pair();
  b.cleared = true;
  assert.equal((await b.run()).state, 'synced');
  b.cleared = false;
  assert.equal((await b.run()).state, 'synced');
  assert.equal(history.length, 0);
  assert.equal((await b.store.load()).rev, 0);
  assert.equal((await a.run()).state, 'synced');
  assert.equal((await b.run()).state, 'synced');
  assert.equal(history.length, 1);
  assert.deepEqual(b.state.looseDashboards, a.state.looseDashboards);
});

test('the first edit after an empty login syncs, as does a deliberate return to defaults', async () => {
  const { b, history } = pair();
  await b.run();
  b.state.looseDashboards.push({ id: 'desk', name: 'Research', bookmarked: false });
  assert.equal((await b.run()).state, 'synced');
  assert.equal(history.length, 1);
  assert.equal(history[0].expectedRev, 0);
  assert.ok(history[0].changes['dashboard.desk']);
  b.state = initialWorkspace();
  assert.equal((await b.run()).state, 'synced');
  assert.equal(history.length, 2);
  assert.equal(history[1].changes['dashboard.desk'], null);
});

test('different edits combine, deletions propagate and missing local storage does not erase the account', async () => {
  const { a, b, history } = pair();
  await a.run();
  await b.run();
  b.state.looseDashboards[0].name = 'Market';
  a.state.favoriteFlags = ['blue'];
  await a.run();
  assert.equal((await b.run()).state, 'synced');
  assert.deepEqual(b.state.favoriteFlags, ['blue']);
  assert.deepEqual(Object.keys(history.at(-1)!.changes), ['dashboard.one']);
  a.state = initialWorkspace();
  a.cleared = true;
  await a.run();
  assert.equal(a.state.looseDashboards[0].name, 'Market');
  a.state.looseDashboards = [];
  await a.run();
  assert.equal(history.at(-1)!.changes['dashboard.one'], null);
  await b.run();
  assert.equal(b.state.looseDashboards.length, 0);
  assert.match((await b.store.recovery())!, /Market/);
});

test('first activation with data on both sides, stale decisions and overlapping edits require confirmation', async () => {
  const { a, b, history } = pair();
  await a.run();
  b.state.favoriteFlags = ['red'];
  const first = await b.run();
  assert.ok(first.state === 'conflict' && first.whole);
  a.state.looseDashboards[0].name = 'New';
  await a.run();
  const retry = await b.run({ collision: first, choice: 'local' });
  assert.equal(retry.state, 'conflict');
  assert.equal(history.length, 2);
  assert.equal((await b.run({ collision: retry, choice: 'remote' })).state, 'synced');
  assert.match((await b.store.recovery())!, /red/);
  b.state.looseDashboards[0].name = 'Mine';
  a.state.looseDashboards[0].name = 'Theirs';
  a.state.favoriteFlags = ['blue'];
  await a.run();
  const collision = await b.run();
  assert.ok(collision.state === 'conflict' && !collision.whole);
  assert.deepEqual(collision.keys, ['dashboard.one']);
  assert.equal((await b.run({ collision, choice: 'local' })).state, 'synced');
  await a.run();
  assert.equal(a.state.looseDashboards[0].name, 'Mine');
  assert.deepEqual(b.state.favoriteFlags, ['blue']);
});

const desk = (id: string, name = id) => ({ id, name, bookmarked: false });

test('two browsers adding dashboards under the same folder converge without confirmation or duplicates', async () => {
  const { a, b, history } = pair();
  a.state.folders.push({ id: 'group', name: 'Group', dashboards: [] });
  await a.run();
  await b.run();
  a.state.folders.at(-1)!.dashboards.push(desk('left'));
  b.state.folders.at(-1)!.dashboards.push(desk('right'));
  a.state.looseDashboards.push(desk('a'));
  b.state.looseDashboards.push(desk('b'));
  await a.run();
  assert.equal((await b.run()).state, 'synced');
  await a.run();
  await b.run();
  for (const { state } of [a, b]) {
    assert.deepEqual(state.looseDashboards.map(item => item.id), ['one', 'a', 'b']);
    assert.deepEqual(state.folders.at(-1)!.dashboards.map(item => item.id), ['left', 'right']);
  }
  assert.equal(history.length, 3);
  assert.deepEqual(Object.keys(history[2].changes).sort(), ['dashboard.b', 'dashboard.right', 'navigation']);
});

for (const choice of ['local', 'remote'] as const) {
  test('one ' + choice + ' choice resolves concurrent renames and retains independent additions', async () => {
    const { a, b } = pair();
    await a.run();
    await b.run();
    a.state.looseDashboards[0].name = 'Chrome';
    b.state.looseDashboards[0].name = 'Edge';
    a.state.looseDashboards.push(desk('a'));
    b.state.looseDashboards.push(desk('b'));
    await a.run();
    const collision = await b.run();
    assert.ok(collision.state === 'conflict' && !collision.whole);
    assert.deepEqual(collision.keys, ['dashboard.one']);
    assert.equal((await b.run({ collision, choice })).state, 'synced');
    assert.equal((await a.run()).state, 'synced');
    for (const { state } of [a, b])
      assert.deepEqual(state.looseDashboards.map(item => item.name), [choice === 'local' ? 'Edge' : 'Chrome', 'a', 'b']);
  });
}

test('same names in the same folder cannot be merged, and a partial choice cannot authorize a whole replacement', async () => {
  const { a, b, history } = pair();
  await a.run();
  await b.run();
  a.state.looseDashboards.push(desk('new', 'research'));
  b.state.looseDashboards.push(desk('other', 'Research'));
  await a.run();
  const collision = await b.run();
  assert.ok(collision.state === 'conflict' && collision.whole);
  const stale = { ...collision, whole: false, keys: ['navigation'] };
  assert.deepEqual(await b.run({ collision: stale, choice: 'local' }), collision);
  assert.equal(history.length, 2);
  assert.equal((await b.run({ collision, choice: 'remote' })).state, 'synced');
  assert.equal(b.state.looseDashboards[1].id, 'new');
  assert.match((await b.store.recovery())!, /other/);
});

test('deletion versus rename asks for a full choice up front instead of creating orphan documents', async () => {
  const { a, b } = pair();
  await a.run();
  await b.run();
  a.state.looseDashboards = [];
  b.state.looseDashboards[0].name = 'Updated';
  await a.run();
  const collision = await b.run();
  assert.ok(collision.state === 'conflict' && collision.whole);
  assert.equal((await b.run({ collision, choice: 'local' })).state, 'synced');
  await a.run();
  assert.equal(a.state.looseDashboards[0].name, 'Updated');
});

test('a concurrent write between pull and push combines all additions after the server rejects a stale revision', async () => {
  const { a, b, api, history } = pair();
  await a.run();
  await b.run();
  a.state.looseDashboards.push(desk('a'));
  b.state.looseDashboards.push(desk('b'));
  await a.run();
  const write = api.write;
  api.write = async () => {
    api.write = write;
    a.state.looseDashboards.push(desk('c'));
    await a.run();
    throw Object.assign(Error(), { status: 409 });
  };
  assert.equal((await b.run()).state, 'pending');
  assert.equal((await b.run()).state, 'synced');
  await a.run();
  assert.deepEqual(a.state.looseDashboards.map(item => item.id), ['one', 'a', 'b', 'c']);
  assert.deepEqual(a.state.looseDashboards, b.state.looseDashboards);
  assert.equal(history.length, 4);
});

test('a lost receipt is retried once with the same command before newer edits', async () => {
  const { a, b, history, disconnect } = pair();
  disconnect();
  await assert.rejects(a.run(), /Disconnected/);
  assert.ok((await a.store.load()).flight);
  a.state.favoriteFlags = ['red'];
  await a.run();
  await b.run();
  assert.equal(history.length, 2);
  assert.equal((await a.store.load()).flight, undefined);
  assert.deepEqual(b.state.favoriteFlags, ['red']);
});

test('rejects a stale local replacement and never advances the baseline on checkpoint failure', async () => {
  const { a, b } = pair();
  await a.run();
  const save = b.store.checkpoint;
  b.store.checkpoint = async () => { b.state.favoriteFlags = ['red']; };
  assert.equal((await b.run()).state, 'pending');
  assert.equal((await b.store.load()).rev, 0);
  b.state = initialWorkspace();
  b.store.checkpoint = async () => { throw Error('Disk full'); };
  await assert.rejects(b.run(), /Disk full/);
  assert.equal(b.state.looseDashboards.length, 0);
  assert.equal((await b.store.load()).rev, 0);
  b.store.checkpoint = save;
  assert.equal((await b.run()).state, 'synced');
});

test('deleting a dashboard cannot orphan a private local panel', async () => {
  const { a, b } = pair();
  await a.run();
  await b.run();
  b.state.looseDashboards[0].panels = [{ kind: 'custom:private', id: 'own', x: 0, y: 0, w: 8, h: 8 }];
  a.state.looseDashboards = [];
  await a.run();
  const blocked = await b.run();
  assert.equal(blocked.state, 'protected');
  assert.equal(b.state.looseDashboards[0].panels[0].id, 'own');
  assert.equal((await b.store.load()).rev, 1);
  assert.equal((await b.run({ collision: blocked.collision, choice: 'local' })).state, 'synced');
  await a.run();
  assert.equal(a.state.looseDashboards[0].name, 'Desk');
  assert.equal(a.state.looseDashboards[0].panels, undefined);
});

test('stale server revision retries from the accepted baseline and malformed downloads cannot replace local data', async () => {
  const { a, api } = pair();
  const send = api.write;
  api.write = async () => { throw Object.assign(Error(), { status: 409 }); };
  assert.equal((await a.run()).state, 'pending');
  assert.equal((await a.store.load()).flight, undefined);
  api.write = send;
  await a.run();
  const pull = api.pull;
  api.pull = async cmd => ({ ...await pull(cmd), rev: 2, changes: { navigation: null } });
  await assert.rejects(a.run());
  assert.equal((await a.store.load()).rev, 1);
  assert.equal(a.state.looseDashboards[0].name, 'Desk');
});
