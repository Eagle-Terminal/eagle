import test from 'node:test';
import assert from 'node:assert/strict';
import { exchangeAppearance, signature } from './appearanceSync.ts';
import { createSyncEngine } from './engine.ts';
import type { Appearance } from '../appearance.ts';
import type { SyncTransport, WriteRequest, SyncDocument } from './protocol.ts';
import type { Resolution } from './appearanceSync.ts';

const dark = { theme: 'dark', scale: 1 } as const;
const gold = { theme: 'golden-hour', scale: 1.15, appSounds: false } as const;
const white = { theme: 'light', scale: 0.85 } as const;

function setup() {
  let remote: SyncDocument | undefined;
  const writes: WriteRequest[] = [];
  const transport: SyncTransport = {
    async pull(request) {
      return { generation: 'g', cursor: remote?.rev ?? 0, reset: !request.generation, more: false,
        documents: remote && remote.rev > (request.cursor ?? 0) ? [remote] : [] };
    },
    async write(body) {
      assert.equal(body.expectedRev, remote?.rev ?? 0);
      writes.push(body);
      remote = { key: body.key, value: body.value, rev: body.expectedRev + 1 };
      return { rev: remote.rev };
    },
  };
  function browser(value?: Appearance) {
    let baseline: string | null = null;
    let snapshot: string | null = null;
    const engine = createSyncEngine({ accountId: 'owner', transport, lock: operation => operation(),
      storage: { read: () => snapshot, write: data => { snapshot = data; } } });
    const replica = {
      value, current() { return this.value; },
      async replace(expected: string, next: Appearance) {
        if (signature(this.value) !== expected) return false;
        this.value = next;
        return true;
      },
      baseline: () => baseline, remember(data: string) { baseline = data; },
    };
    return { replica, sync: (choice?: Resolution) => exchangeAppearance(engine, replica, choice) };
  }
  return { browser, writes, transport };
}

test('sync sends only global appearance and rehydrates another browser without echo', async () => {
  const { browser, writes } = setup();
  const a = browser({ ...gold, privateNote: 'must stay local' } as Appearance);
  const b = browser();
  await a.sync();
  await b.sync();
  assert.deepEqual(b.replica.value, gold);
  await b.sync();
  await a.sync();
  assert.deepEqual(writes.map(x => x.value), [gold]);
});

test('a fresh login with no appearance anywhere never writes defaults', async () => {
  const { browser, writes } = setup();
  const a = browser();
  assert.equal((await a.sync()).state, 'synced');
  assert.equal((await a.sync()).state, 'synced');
  assert.equal(a.replica.value, undefined);
  assert.equal(writes.length, 0);
});

test('a missing workspace restores the last appearance without sending a reset', async () => {
  const { browser, writes } = setup();
  const a = browser(gold);
  const b = browser();
  await a.sync();
  await b.sync();
  b.replica.value = undefined;
  assert.equal((await b.sync()).state, 'synced');
  assert.deepEqual(b.replica.value, gold);
  assert.deepEqual(writes.map(x => x.value), [gold]);

  // An explicit switch back to the default is still a real user edit.
  b.replica.value = dark;
  await b.sync();
  await a.sync();
  assert.deepEqual(a.replica.value, dark);
  assert.deepEqual(writes.map(x => x.value), [gold, dark]);
});

test('a newer account appearance is restored when local settings are missing', async () => {
  const { browser, writes } = setup();
  const a = browser(gold);
  const b = browser();
  await a.sync();
  await b.sync();
  b.replica.value = undefined;
  a.replica.value = white;
  await a.sync();
  assert.equal((await b.sync()).state, 'synced');
  assert.deepEqual(b.replica.value, white);
  assert.deepEqual(writes.map(x => x.value), [gold, white]);
});

test('a queued offline theme survives loss of the local workspace', async () => {
  const { browser, writes, transport } = setup();
  const a = browser(gold);
  const pull = transport.pull;
  transport.pull = async () => { throw Error('offline'); };
  await assert.rejects(a.sync(), /offline/);
  a.replica.value = undefined;
  transport.pull = pull;
  assert.equal((await a.sync()).state, 'synced');
  assert.deepEqual(a.replica.value, gold);
  assert.deepEqual(writes.map(x => x.value), [gold]);
});

test('a missing workspace preserves both sides of an unresolved appearance conflict', async () => {
  const { browser, writes } = setup();
  const a = browser(gold);
  const b = browser(white);
  await a.sync();
  const conflict = await b.sync();
  assert.equal(conflict.state, 'conflict');
  b.replica.value = undefined;
  assert.deepEqual(await b.sync(), conflict);
  assert.deepEqual(b.replica.value, white);
  assert.equal(writes.length, 1);
  await b.sync({ ...conflict, choice: 'local' });
  assert.deepEqual(writes.map(x => x.value), [gold, white]);
});

for (const choice of ['local', 'remote'] as const) {
  test('existing device must choose before changing appearance: ' + choice, async () => {
    const { browser, writes } = setup();
    const a = browser(gold);
    const b = browser(dark);
    await a.sync();
    const result = await b.sync();
    assert.equal(result.state, 'conflict');
    assert.equal(writes.length, 1);
    assert.deepEqual(b.replica.value, dark);
    await b.sync({ ...result, choice });
    await a.sync();
    assert.deepEqual(a.replica.value, choice === 'local' ? dark : gold);
    assert.deepEqual(b.replica.value, a.replica.value);
    await assert.rejects(b.sync({ ...result, choice }), /Conflict changed/);
  });
}

test('a late download cannot overwrite a concurrent local edit or silently supersede the cloud edit', async () => {
  const { browser, transport, writes } = setup();
  const a = browser(gold);
  const b = browser();
  await a.sync();
  await b.sync();
  a.replica.value = dark;
  await a.sync();
  const pull = transport.pull;
  transport.pull = async request => { b.replica.value = white; return pull(request); };
  assert.equal((await b.sync()).state, 'pending');
  assert.equal((await b.sync()).state, 'conflict');
  assert.deepEqual(b.replica.value, white);
  assert.equal(writes.length, 2);
});

test('reverting an edit during upload persists a new revision', async () => {
  const { browser, transport, writes } = setup();
  const a = browser(gold);
  await a.sync();
  const write = transport.write;
  transport.write = async body => { a.replica.value = gold; return write(body); };
  a.replica.value = dark;
  assert.equal((await a.sync()).state, 'pending');
  assert.equal((await a.sync()).state, 'synced');
  assert.deepEqual(writes.map(w => w.value), [gold, dark, gold]);
});
