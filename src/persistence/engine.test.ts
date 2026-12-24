import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSyncEngine, StaleEditError } from './engine.ts';
import type { PullRequest, SyncTransport, WriteRequest } from './protocol.ts';

const key = 'preferences.appearance';
const dark = { theme: 'dark' };
const light = { theme: 'light' };
const http = (status: number) => Object.assign(new Error('HTTP ' + status), { status });

function fixture() {
  let raw: string | null = null;
  let queue = Promise.resolve();
  const storage = {
    read: () => raw,
    write: (data: string) => { raw = data; },
  };
  function lock<T>(fn: () => Promise<T>) {
    const result = queue.then(fn);
    queue = result.then(() => {}, () => {});
    return result;
  }
  const writes: WriteRequest[] = [];
  const pulls: PullRequest[] = [];
  const transport: SyncTransport = {
    async pull(request) {
      pulls.push(request);
      return { generation: 'g1', cursor: request.cursor ?? 0, reset: !request.generation, more: false, documents: [] };
    },
    async write(body) {
      writes.push(body);
      return { rev: body.expectedRev + 1 };
    },
  };
  const tab = (accountId = 'alice') => createSyncEngine({ accountId, storage, transport, lock });
  return { tab, storage, transport, writes, pulls };
}

test('offline edits coalesce durably and paged bootstrap completes before writes', async () => {
  const { tab, transport, writes, pulls } = fixture();
  const first = tab();
  await first.stage(key, dark);
  const draft = { ...light };
  const save = first.stage(key, draft, first.read(key)?.version);
  draft.theme = 'changed after stage';
  await save;
  const online = transport.pull;
  transport.pull = async () => { throw http(503); };
  await assert.rejects(first.flush(), /503/);
  const next = tab();
  assert.deepEqual(next.read(key)?.value, light);
  transport.pull = async body => {
    assert.equal(writes.length, 0);
    const page = await online(body);
    return body.cursor === 0
      ? { ...page, cursor: 9, more: true, documents: [{ key: 'other', rev: 1, value: dark }] }
      : { ...page, cursor: 12, documents: [{ key: 'deleted', rev: 4, value: null }] };
  };
  await next.flush();
  assert.deepEqual(pulls.map(p => [p.generation, p.cursor]), [[undefined, 0], ['g1', 9]]);
  assert.deepEqual(writes, [{ action: 'syncWrite', accountId: 'alice', generation: 'g1', key,
    expectedRev: 0, commandId: writes[0].commandId, value: light }]);
  assert.equal(first.read('deleted')?.value, null);
  assert.equal(next.read(key)?.rev, 1);
  assert.equal(next.status().pending, 0);
  transport.pull = online;
  await next.stage('deleted', dark, next.read('deleted')?.version);
  await next.stage(key, null, next.read(key)?.version);
  await next.flush();
  assert.equal(pulls.at(-1)?.cursor, 12);
  assert.deepEqual(writes.slice(1).map(w => [w.key, w.expectedRev, w.value]), [[key, 1, null], ['deleted', 4, dark]]);
});

test('lost acknowledgement replays the original command before pulling, then sends the latest edit', async () => {
  const { tab, transport, writes } = fixture();
  const a = tab();
  const b = tab();
  await a.stage(key, light);
  const sent = Promise.withResolvers<void>();
  const response = Promise.withResolvers<never>();
  const deliver = transport.write;
  transport.write = async body => {
    await deliver(body);
    sent.resolve();
    return response.promise;
  };
  const flushing = a.flush();
  await sent.promise;
  await b.stage(key, dark, b.read(key)?.version);
  response.reject(new Error('offline'));
  await assert.rejects(flushing, /offline/);
  transport.write = async body => { await deliver(body); throw http(429); };
  await assert.rejects(tab().flush(), /429/);
  transport.write = deliver;
  transport.pull = async () => {
    assert.equal(writes.length, 3);
    return { generation: 'g1', cursor: 1, reset: false, more: false, documents: [{ key, rev: 1, value: light }] };
  };
  await tab().flush();
  assert.deepEqual(writes[1], writes[0]);
  assert.deepEqual(writes[2], writes[0]);
  assert.notEqual(writes[3].commandId, writes[0].commandId);
  assert.deepEqual(writes[3].value, dark);
  assert.equal(writes[3].expectedRev, 1);
  assert.equal(a.read(key)?.rev, 2);
  assert.equal(a.status().pending, 0);
});

test('concurrent tabs reject stale edits, and a late duplicate receipt cannot roll back newer work', async () => {
  const { tab, transport, writes } = fixture();
  const a = tab();
  const b = tab();
  await Promise.all([a.stage(key, dark), b.stage('constructor', light)]);
  await assert.rejects(b.stage(key, light), StaleEditError);
  const sent = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<{ rev: number }>();
  const deliver = transport.write;
  transport.write = async body => {
    await deliver(body);
    sent.resolve();
    return delayed.promise;
  };
  const flushing = a.flush();
  await sent.promise;
  transport.write = deliver;
  await b.stage(key, light, b.read(key)?.version);
  await b.flush();
  delayed.resolve({ rev: 1 });
  await flushing;
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(a.read(key)?.rev, 2);
  assert.deepEqual(a.read(key)?.value, light);
  assert.equal(a.read('constructor')?.rev, 1);
  assert.equal(writes.length, 4);
});

test('409 keeps both versions across reloads until an explicit, current choice', async () => {
  const { tab, transport, writes } = fixture();
  const a = tab();
  await a.stage(key, dark);
  const deliver = transport.write;
  let remote = { key, rev: 1, value: light as Record<string, unknown> | null };
  transport.write = async () => {
    transport.pull = async body => ({ generation: 'g1', cursor: remote.rev, reset: false, more: false,
      documents: body.cursor === remote.rev ? [] : [remote] });
    throw http(409);
  };
  await a.flush();
  const b = tab();
  assert.deepEqual(b.status(), { pending: 0, conflicts: [key] });
  assert.deepEqual(b.read(key)?.value, dark);
  assert.deepEqual(b.read(key)?.conflict, remote);
  const old = b.read(key)!.version;
  remote = { key, rev: 2, value: null };
  await b.flush();
  await assert.rejects(a.resolve(key, 'local', old), StaleEditError);
  assert.deepEqual(a.read(key)?.conflict, remote);
  await a.resolve(key, 'local', a.read(key)!.version);
  transport.write = deliver;
  await b.flush();
  assert.equal(writes[0].expectedRev, 2);
  assert.deepEqual(writes[0].value, dark);
  await a.stage(key, light, a.read(key)?.version);
  remote = { key, rev: 4, value: null };
  await b.flush();
  await a.resolve(key, 'remote', a.read(key)!.version);
  await a.flush();
  assert.equal(writes.length, 1);
  assert.equal(b.read(key)?.value, null);
  assert.equal(b.read(key)?.rev, 4);
  assert.deepEqual(b.status(), { pending: 0, conflicts: [] });
});

test('generation reset replaces clean documents but preserves edits even for removed keys', async () => {
  const { tab, transport, writes } = fixture();
  const a = tab();
  await a.stage('unchanged', light);
  await a.stage(key, dark);
  await a.flush();
  await a.stage(key, light, a.read(key)?.version);
  await a.stage('removed', light);
  transport.pull = async () => ({ generation: 'g2', cursor: 1, reset: true, more: false, documents: [{ key, rev: 1, value: dark }] });
  await a.flush();
  assert.equal(a.read('unchanged'), undefined);
  assert.deepEqual(a.read(key)?.value, light);
  assert.equal(a.read(key)?.conflict?.rev, 1);
  assert.deepEqual(a.read('removed')?.conflict, { key: 'removed', rev: 0, value: null });
  await a.resolve('removed', 'remote', a.read('removed')!.version);
  assert.equal(a.read('removed'), undefined);
  assert.equal(writes.length, 2);
});

test('failed local receipt persistence and invalid responses never acknowledge the edit', async () => {
  const { tab, storage, transport, writes } = fixture();
  const a = tab();
  await a.stage(key, dark);
  const persist = storage.write;
  const deliver = transport.write;
  transport.write = async body => {
    storage.write = () => { throw new Error('storage locked'); };
    return deliver(body);
  };
  await assert.rejects(a.flush(), /storage locked/);
  storage.write = persist;
  transport.write = async () => ({ rev: 8 });
  await assert.rejects(a.flush(), /receipt/);
  transport.write = deliver;
  await tab().flush();
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(a.read(key)?.pending, false);
});

test('malformed input or a different account cannot overwrite stored data', async () => {
  const { tab, storage, transport } = fixture();
  const a = tab();
  await a.stage(key, dark);
  const original = storage.read();
  await assert.rejects(tab('bob').flush(), /snapshot/);
  await assert.rejects(a.stage('__proto__', null), /key/);
  await assert.rejects(a.stage('large', { data: 'ü'.repeat(32768) }), /size/);
  transport.pull = async () => ({ generation: 'g1', reset: true, cursor: 0, more: true, documents: [] });
  await assert.rejects(a.flush(), /cursor/);
  assert.equal(storage.read(), original);
  storage.write('{');
  await assert.rejects(a.stage('other', light), SyntaxError);
  assert.equal(storage.read(), '{');
});

test('invalid persisted commands or local documents fail before any replay', async () => {
  const { tab, storage, transport, writes } = fixture();
  const a = tab();
  await a.stage(key, dark);
  const deliver = transport.write;
  transport.write = async () => { throw http(503); };
  await assert.rejects(a.flush(), /503/);
  transport.write = deliver;
  const original = JSON.parse(storage.read()!);
  for (const invalid of [
    { ...original, documents: {} },
    { ...original, documents: { [key]: { ...original.documents[key], rev: -1 } } },
    { ...original, generation: 'foreign' },
    { ...original, flight: { ...original.flight, body: { ...original.flight.body, accountId: 'bob' } } },
    { ...original, flight: { ...original.flight, body: { ...original.flight.body, value: light } } },
  ]) {
    const raw = JSON.stringify(invalid);
    storage.write(raw);
    await assert.rejects(tab().flush(), /snapshot/);
    assert.equal(storage.read(), raw);
  }
  assert.equal(writes.length, 0);
});

test('a malformed page cannot advance the cursor or partially clear the snapshot', async () => {
  const { tab, storage, transport } = fixture();
  const a = tab();
  await a.stage(key, light);
  await a.flush();
  const original = storage.read();
  transport.pull = async () => ({
    generation: 'g2', reset: true, cursor: 9, more: false,
    documents: [{ key: 'valid', rev: 1, value: dark }, { key, rev: 0, value: light }],
  });
  await assert.rejects(a.flush(), /document/);
  assert.equal(storage.read(), original);
});

test('a definitively rejected value can be corrected without replaying it', async () => {
  const { tab, transport, writes } = fixture();
  const a = tab();
  const deliver = transport.write;
  transport.write = async () => { throw http(413); };
  await a.stage(key, dark);
  await assert.rejects(a.flush(), /413/);
  assert.equal(a.status().pending, 1);
  await a.stage(key, light, a.read(key)?.version);
  transport.write = deliver;
  await a.flush();
  assert.deepEqual(writes.map(w => w.value), [light]);
});

test('a late bootstrap cannot reset a newer cursor or erase edits made during pull', async () => {
  const { tab, transport, pulls, writes } = fixture();
  const a = tab();
  const b = tab();
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const pull = transport.pull;
  transport.pull = async request => {
    const page = await pull(request);
    if (pulls.length === 1) {
      started.resolve();
      await resume.promise;
      return page;
    }
    if (request.generation) return page;
    return { ...page, cursor: 15, documents: [{ key, rev: 7, value: light }] };
  };
  const late = a.flush();
  await started.promise;
  await b.stage(key, dark);
  await b.flush();
  resume.resolve();
  await late;
  assert.equal(pulls.at(-1)?.cursor, 15);
  assert.deepEqual(a.read(key)?.value, dark);
  assert.deepEqual(a.read(key)?.conflict, { key, rev: 7, value: light });
  assert.equal(writes.length, 0);
});
