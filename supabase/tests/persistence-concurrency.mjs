// Only for an empty disposable local database with the Eagle migrations.
// The connections need committed fixtures. Remove only this run's IDs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';

const database = process.env.PGDATABASE;
assert.match(database ?? '', /^eagle_test\w*$/, 'Set PGDATABASE to a disposable eagle_test database');
const options = { database, host: '127.0.0.1', user: process.env.PGUSER || 'postgres', statement_timeout: 10000 };
const blocker = new Client(options);
const waiter = new Client(options);
const accountId = randomUUID(), generation = randomUUID();
const first = randomUUID(), second = randomUUID(), third = randomUUID();
const email = accountId + '@example.invalid';

async function setup() {
  await blocker.query('begin');
  const { rows } = await blocker.query(`select exists(select from auth.users) or exists(select from iam.accounts)
    or exists(select from iam.invites) as occupied`);
  assert.equal(rows[0].occupied, false, 'An empty test environment is required');
  await blocker.query("insert into iam.invites(email_norm,expires_at) values ($1,now()+interval '1 day')", [email]);
  await blocker.query('insert into auth.users(id,email,invited_at,email_confirmed_at,is_anonymous) values ($1,$2,clock_timestamp(),now(),false)', [accountId, email]);
  await blocker.query('insert into auth.sessions(id,user_id,created_at) values ($1,$4,clock_timestamp()), ($2,$4,clock_timestamp()), ($3,$4,clock_timestamp())', [first, second, third, accountId]);
  await blocker.query("insert into iam.accounts(id,status,approved_at) values ($1,'active',now())", [accountId]);
  await blocker.query('insert into ops.sync_heads(owner_id,generation) values ($1,$2)', [accountId, generation]);
  await blocker.query('commit');
}

async function cleanup() {
  await blocker.query('begin');
  for (const table of ['persistence.journal_resources', 'persistence.workspace_resources', 'persistence.documents', 'ops.receipts', 'ops.changes', 'ops.sync_heads']) {
    await blocker.query('delete from ' + table + ' where owner_id=$1', [accountId]);
  }
  await blocker.query('delete from iam.invites where email_norm=$1', [email]);
  await blocker.query('delete from iam.accounts where id=$1', [accountId]);
  await blocker.query('delete from auth.sessions where user_id=$1', [accountId]);
  await blocker.query('delete from auth.users where id=$1', [accountId]);
  await blocker.query('commit');
}

async function login(client, session) {
  await client.query('begin isolation level read committed');
  await client.query('set local role eagle_api');
  await client.query("select set_config('eagle.actor_id',$1,true),set_config('eagle.session_id',$2,true)", [accountId, session]);
}

async function sync(client, body) {
  const sql = body.action.startsWith('workspace')
    ? 'select persistence.workspace($1::jsonb) as result'
    : body.action.startsWith('journal') ? 'select persistence.journal($1::jsonb) as result'
    : 'select persistence.sync($1::jsonb) as result';
  return (await client.query(sql, [body])).rows[0].result;
}

async function race(session, body, expected) {
  await login(waiter, session);
  const pending = sync(waiter, body).catch(error => error.code);
  // A fast rejection or statement timeout does not demonstrate a lock wait.
  const deadline = Date.now() + 5000;
  for (;;) {
    const { rows } = await blocker.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as blocked', [waiter.processID]);
    if (rows[0].blocked) break;
    assert.ok(Date.now() < deadline, 'Did not observe lock wait for ' + body.action);
    await delay(10);
  }
  await blocker.query('commit');
  assert.deepEqual(await pending, expected);
  await waiter.query(typeof expected === 'string' ? 'rollback' : 'commit');
}

let ready = false;
try {
  await blocker.connect();
  await waiter.connect();
  await setup();
  ready = true;

  const create = { action: 'syncWrite', commandId: randomUUID(), accountId, generation, key: 'chart', expectedRev: 0, value: { x: 1 } };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, create), { rev: 1 });
  await race(second, { ...create, commandId: randomUUID(), value: { x: 9 } }, 'PT409');

  const update = { ...create, commandId: randomUUID(), expectedRev: 1, value: { x: 2 } };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, update), { rev: 2 });
  await race(second, update, { rev: 2 });

  // Block the upsert after it has advanced the head, then revoke the session.
  await blocker.query('begin');
  await blocker.query('select from persistence.documents where owner_id=$1 for update', [accountId]);
  await blocker.query('delete from auth.sessions where id=$1', [second]);
  await race(second, { ...update, commandId: randomUUID(), expectedRev: 2, value: null }, 'PT401');

  const { rows } = await blocker.query(`select d.value, d.rev::integer, h.cursor::integer,
      (select count(*)::integer from ops.receipts where owner_id=$1) as receipts,
      (select count(*)::integer from ops.changes where owner_id=$1) as changes
    from persistence.documents d join ops.sync_heads h using (owner_id) where owner_id=$1`, [accountId]);
  assert.deepEqual(rows, [{ value: { x: 2 }, rev: 2, cursor: 2, receipts: 2, changes: 2 }]);

  // Even disjoint edits must compare against the same workspace revision.
  const layout = { action: 'workspaceWrite', commandId: randomUUID(), accountId, generation,
    expectedRev: 0, changes: { layout: { tabs: ['a'] }, 'panel.a': { x: 1 } } };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, layout), { rev: 1 });
  await race(third, { ...layout, commandId: randomUUID(), changes: { stale: {} } }, 'PT409');

  const edit = { ...layout, commandId: randomUUID(), expectedRev: 1, changes: { 'panel.a': { x: 2 } } };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, edit), { rev: 2 });
  await race(third, edit, { rev: 2 });

  // A pull waiting for a tab replacement sees both the tombstone and the new tab.
  const replace = { ...layout, commandId: randomUUID(), expectedRev: 2,
    changes: { layout: { tabs: ['b'] }, 'panel.a': null, 'panel.b': { x: 3 } } };
  const pull = { action: 'workspacePull', accountId, generation, afterRev: 2 };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, replace), { rev: 3 });
  await race(third, pull, { generation, rev: 3, reset: false, changes: replace.changes });

  // The journal shares the account lock but has its own optimistic revision.
  const journal = { action: 'journalWrite', commandId: randomUUID(), accountId, generation,
    expectedRev: 0, changes: { 'journal.meta': { version: 1 }, 'notes.journal': { entries: [], folders: [] } } };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, journal), { rev: 1 });
  await race(third, { ...journal, commandId: randomUUID() }, 'PT409');
  const remove = { ...journal, commandId: randomUUID(), expectedRev: 1, changes: { 'notes.journal': null } };
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, remove), { rev: 2 });
  await race(third, remove, { rev: 2 });
  await login(blocker, first);
  assert.deepEqual(await sync(blocker, { ...pull, action: 'journalPull', afterRev: 1 }),
    { generation, rev: 2, reset: false, changes: remove.changes });
  await blocker.query('commit');

  // Revoke while a multi-row write waits for a resource, after its initial session check.
  await blocker.query('begin');
  await blocker.query("select from persistence.workspace_resources where owner_id=$1 and key='panel.b' for update", [accountId]);
  await blocker.query('delete from auth.sessions where id=$1', [third]);
  await race(third, { ...layout, commandId: randomUUID(), expectedRev: 3,
    changes: { layout: { tabs: [] }, 'panel.b': null } }, 'PT401');

  await login(blocker, first);
  assert.deepEqual(await sync(blocker, { ...pull, afterRev: 0 }),
    { generation, rev: 3, reset: false, changes: replace.changes });
  await blocker.query('commit');
  const head = await blocker.query(`select cursor::integer,
      (select count(*)::integer from ops.receipts where owner_id=$1) as receipts,
      (select count(*)::integer from ops.changes where owner_id=$1) as changes
    from ops.sync_heads where owner_id=$1`, [accountId]);
  assert.deepEqual(head.rows, [{ cursor: 7, receipts: 7, changes: 7 }]);

  await blocker.query('begin');
  await blocker.query('select from ops.sync_heads where owner_id=$1 for update', [accountId]);
  await blocker.query("update iam.accounts set status='suspended' where id=$1", [accountId]);
  await race(first, { action: 'syncPull', accountId }, '42501');
} finally {
  try {
    if (blocker.processID) await blocker.query('rollback');
    if (waiter.processID) await waiter.query('rollback');
    if (ready) await cleanup();
  } finally {
    await Promise.all([blocker.end(), waiter.end()]);
  }
}
console.log('Passed concurrent document, workspace and journal revision, replay, revocation and suspension checks.');
