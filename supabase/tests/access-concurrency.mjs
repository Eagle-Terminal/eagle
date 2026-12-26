// Run with node supabase/tests/access-concurrency.mjs on an empty, migrated,
// disposable local database. Set PGDATABASE=eagle_test... and PGPORT.
// The two connections must see committed fixtures. Only remove our own IDs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';

const database = process.env.PGDATABASE;
assert.match(database ?? '', /^eagle_test\w*$/, 'Set PGDATABASE to a disposable eagle_test database');
const options = { database, host: '127.0.0.1', user: process.env.PGUSER || 'postgres', statement_timeout: 10000 };
const blocker = new Client(options);
const waiter = new Client(options);
const owner = randomUUID(), member = randomUUID(), generation = randomUUID();
const ownerSession = randomUUID(), oldSession = randomUUID();
const applicant = randomUUID(), applicantSession = randomUUID();
const people = [owner, member, applicant];

async function setup() {
  await blocker.query('begin');
  const { rows } = await blocker.query(`select exists(select from auth.users) or exists(select from iam.accounts)
    or exists(select from iam.invites) as occupied`);
  assert.equal(rows[0].occupied, false, 'An empty test environment is required');
  for (const id of [owner, member]) {
    const email = id + '@example.invalid';
    await blocker.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [id, email]);
    await blocker.query('insert into auth.sessions(id,user_id,created_at) values ($1,$2,clock_timestamp())',
      [id === owner ? ownerSession : oldSession, id]);
    await blocker.query("insert into iam.accounts(id,status,role,approved_at) values ($1,'active',$2,now())",
      [id, id === owner ? 'owner' : 'admin']);
    await blocker.query("insert into iam.profiles(owner_id,display_name) values ($1,'Original')", [id]);
    await blocker.query('insert into ops.sync_heads(owner_id,generation) values ($1,$2)', [id, id === owner ? randomUUID() : generation]);
  }
  await blocker.query('commit');
}

async function cleanup() {
  await blocker.query('begin');
  for (const table of ['ops.receipts', 'ops.changes', 'ops.sync_heads', 'iam.profiles']) {
    await blocker.query('delete from ' + table + ' where owner_id=any($1)', [people]);
  }
  await blocker.query('delete from ops.audit_events where actor_id=any($1)', [people]);
  await blocker.query('delete from iam.accounts where id=any($1)', [people]);
  await blocker.query('delete from auth.sessions where user_id=any($1)', [people]);
  await blocker.query('delete from auth.users where id=any($1)', [people]);
  await blocker.query('commit');
}

async function login(client, id, session) {
  await client.query('begin isolation level read committed');
  await client.query('set local role eagle_api');
  await client.query("select set_config('eagle.actor_id',$1,true),set_config('eagle.session_id',$2,true)", [id, session]);
}

async function command(client, body) {
  return (await client.query('select iam.command($1) as result', [body])).rows[0].result;
}

async function reinstate(rev) {
  await login(blocker, owner, ownerSession);
  for (const action of ['suspend', 'approve']) {
    await command(blocker, { action, targetId: member, expectedRev: rev++, commandId: randomUUID() });
  }
}

async function expectBlockedThenDenied(body, expected = 'PT401') {
  return expectLockDenial(command(waiter, body), body.action, expected);
}

async function expectLockDenial(operation, action, expected) {
  const pending = operation.then(() => 'allowed', error => error.code);
  // Observe the actual lock wait. A timeout or an immediate rejection is a failure.
  const deadline = Date.now() + 5000;
  for (;;) {
    const { rows } = await blocker.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as blocked', [waiter.processID]);
    if (rows[0].blocked) break;
    assert.ok(Date.now() < deadline, 'Did not observe lock wait for ' + action);
    await delay(10);
  }
  await blocker.query('commit');
  assert.equal(await pending, expected, 'Unexpected result after waiting for ' + action);
  await waiter.query('rollback');
}

async function newLogin() {
  const id = randomUUID();
  await blocker.query('insert into auth.sessions(id,user_id,created_at) values ($1,$2,clock_timestamp())', [id, member]);
  await login(waiter, member, id);
  return id;
}

let ready = false;
try {
  await blocker.connect();
  await waiter.connect();
  await setup();
  ready = true;
  const profile = { action: 'updateProfile', commandId: randomUUID(), generation, expectedRev: 1, displayName: 'Saved' };
  await reinstate(1);
  await login(waiter, member, oldSession);
  await expectBlockedThenDenied(profile);
  const nextSession = await newLogin();
  assert.equal((await command(waiter, profile)).rev, 2);
  await waiter.query('commit');

  await reinstate(3);
  await login(waiter, member, nextSession);
  await expectBlockedThenDenied({ action: 'listAccounts' });
  await newLogin();
  assert.equal((await command(waiter, { action: 'listAccounts' })).length, 2);
  await waiter.query('commit');

  // Two tabs register the same new person at once. Only one account is created.
  await blocker.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [applicant, applicant + '@example.invalid']);
  await blocker.query('insert into auth.sessions(id,user_id,created_at) values ($1,$2,clock_timestamp())', [applicantSession, applicant]);
  await login(blocker, applicant, applicantSession);
  assert.equal((await command(blocker, { action: 'register', commandId: randomUUID() })).status, 'pending');
  await login(waiter, applicant, applicantSession);
  await expectBlockedThenDenied({ action: 'register', commandId: randomUUID() }, 'PT409');

  // Two owners demote each other at once. The second is no longer an owner
  // when its turn comes, so the last owner always remains.
  const memberSession = await newLogin();
  await waiter.query('rollback');
  await login(blocker, owner, ownerSession);
  await command(blocker, { action: 'setRole', role: 'owner', targetId: member, expectedRev: 5, commandId: randomUUID() });
  await blocker.query('commit');
  await login(blocker, owner, ownerSession);
  await command(blocker, { action: 'setRole', role: 'admin', targetId: member, expectedRev: 6, commandId: randomUUID() });
  await login(waiter, member, memberSession);
  await expectBlockedThenDenied({ action: 'setRole', role: 'member', targetId: owner, expectedRev: 1, commandId: randomUUID() }, '42501');
  assert.deepEqual((await blocker.query("select id from iam.accounts where role='owner' and status='active'")).rows, [{ id: owner }]);

  // This wait happens after authorizing the administrator and locking their own head.
  await blocker.query('begin');
  await blocker.query('select from ops.sync_heads where owner_id=$1 for update', [member]);
  await blocker.query('delete from auth.sessions where id=$1', [ownerSession]);
  await login(waiter, owner, ownerSession);
  await expectBlockedThenDenied({ action: 'suspend', targetId: member, expectedRev: 7, commandId: randomUUID() });
  assert.equal((await blocker.query('select status from iam.accounts where id=$1', [member])).rows[0].status, 'active');

  // A Journal publication that started before revocation must revalidate after the lock.
  const team = randomUUID(), activeSession = randomUUID();
  await blocker.query('insert into auth.sessions(id,user_id,created_at) values ($1,$2,clock_timestamp())', [activeSession, owner]);
  await login(blocker, owner, activeSession);
  await command(blocker, { action: 'approve', targetId: applicant, expectedRev: 1, commandId: randomUUID() });
  await blocker.query('commit');
  await blocker.query("insert into eagle_team.profiles values ($1,'manager'),($2,'successor')", [member, applicant]);
  await blocker.query("insert into eagle_team.teams values ($1,'Research',$2)", [team, member]);
  await blocker.query("insert into eagle_team.members values ($1,$2,'Manager'),($1,$3,'Analyst')", [team, member, applicant]);
  await login(blocker, owner, activeSession);
  await command(blocker, { action: 'revoke', targetId: member, expectedRev: 7, commandId: randomUUID() });
  await waiter.query('begin isolation level read committed');
  await waiter.query('set local role authenticated');
  await waiter.query("select set_config('request.jwt.claims',$1,true)", [
    { sub: member, session_id: memberSession, role: 'authenticated' },
  ]);
  await expectLockDenial(waiter.query("select public.eagle_team_journal_shares('publish',$1,null,$2,'source')",
    [team, { name: 'Report', theme: 'dark', panels: [], data: {} }]), 'publish', '42501');

  // Two simultaneous confirmations must transfer the team exactly once.
  const recover = client => client.query('select iam.team_recovery($1) as result', [{
    action: 'recoverTeam', teamId: team, previousOwnerId: member, targetId: applicant, expectedRev: 2, commandId: randomUUID(),
  }]);
  await login(blocker, owner, activeSession);
  await login(waiter, owner, activeSession);
  assert.equal((await recover(blocker)).rows[0].result.managerId, applicant);
  await expectLockDenial(recover(waiter), 'recoverTeam', 'PT409');
  assert.equal((await blocker.query("select from ops.audit_events where action='recoverTeam' and target_id=$1", [applicant])).rowCount, 1);
} finally {
  try {
    if (blocker.processID) await blocker.query('rollback');
    if (waiter.processID) await waiter.query('rollback');
    if (ready) await cleanup();
  } finally {
    await Promise.all([blocker.end(), waiter.end()]);
  }
}
console.log('Passed concurrent profile, registration, last owner, administrative, target lock, Journal and Team checks.');
