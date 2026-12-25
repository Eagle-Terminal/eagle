// Run on a disposable local database that has Supabase Auth and NO Eagle
// migrations. Seeds an installation as it was before open registration, applies
// the new migration and compares every private row. Set PGDATABASE=eagle_test...
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { Client } from 'pg';

const database = process.env.PGDATABASE;
assert.match(database ?? '', /^eagle_test\w*$/, 'Set PGDATABASE to a disposable eagle_test database');
const migrations = new URL('../migrations/', import.meta.url);
const files = (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort();
const target = files.findIndex(name => name.endsWith('_open_registration.sql'));
assert.equal(target, 11, 'Eleven earlier migrations are expected');

const db = new Client({ database, host: '127.0.0.1', user: process.env.PGUSER || 'postgres', statement_timeout: 20000 });
await db.connect();
const apply = async name => {
  await db.query('begin');
  await db.query(await readFile(new URL(name, migrations), 'utf8'));
  await db.query('commit');
};

async function as(person, run) {
  await db.query('begin isolation level read committed');
  await db.query('set local role eagle_api');
  await db.query("select set_config('eagle.actor_id',$1,true),set_config('eagle.session_id',$2,true)", [person.id, person.session]);
  try {
    const result = await run(async (fn, body) => (await db.query(`select ${fn}($1::jsonb) as data`, [body])).rows[0].data);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}
const command = (person, action, extra) => as(person, call => call('iam.command', { action, commandId: randomUUID(), ...extra }));
const state = person => as(person, async () => (await db.query('select iam.access_state() as data')).rows[0].data);

async function invited(name) {
  const person = { name, id: randomUUID(), session: randomUUID(), email: name + '@example.invalid' };
  await db.query('begin');
  await db.query('insert into auth.users(id,email,email_confirmed_at,is_anonymous) values ($1,$2,now(),false)', [person.id, person.email]);
  await db.query('update auth.users set invited_at=clock_timestamp(),encrypted_password=$2 where id=$1', [person.id, 'hash of ' + name]);
  await db.query('commit');
  await db.query('insert into auth.sessions(id,user_id,created_at) values ($1,$2,clock_timestamp())', [person.session, person.id]);
  await command(person, 'acceptInvite');
  return person;
}

async function snapshot() {
  const { rows } = await db.query(`select n.nspname||'.'||c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='r' and (n.nspname in ('iam','ops','persistence','eagle_team','eagle_private','auth')
      or (n.nspname='public' and c.relname like 'library_%')) order by 1`);
  const all = {};
  for (const { name } of rows) {
    all[name] = (await db.query(`select to_jsonb(t) as row from ${name} t order by to_jsonb(t)::text`)).rows.map(item => item.row);
  }
  return all;
}

try {
  assert.equal((await db.query("select to_regnamespace('iam') as found")).rows[0].found, null, 'Use a database without Eagle migrations');
  for (const name of files.slice(0, target)) await apply(name);

  await db.query("select iam.bootstrap_invite('owner@example.invalid')");
  const owner = await invited('owner');
  await db.query('select iam.bootstrap_owner($1)', [owner.id]);
  const people = { owner };
  for (const name of ['admin', 'member', 'suspended', 'revoked', 'pending']) {
    await command(owner, 'invite', { email: name + '@example.invalid' });
    people[name] = await invited(name);
    if (name !== 'pending') await command(owner, 'approve', { targetId: people[name].id, expectedRev: 1 });
  }
  await command(owner, 'setRole', { role: 'admin', targetId: people.admin.id, expectedRev: 2 });
  await command(owner, 'suspend', { targetId: people.suspended.id, expectedRev: 2 });
  await command(owner, 'revoke', { targetId: people.revoked.id, expectedRev: 2 });
  await command(owner, 'invite', { email: 'reserved@example.invalid' });

  const writes = [
    ['persistence.sync', 'sync', { key: 'preferences.theme', value: { dark: true } }],
    ['persistence.workspace', 'workspace', { changes: { layout: { tabs: ['a'] }, watchlist: { symbols: ['X'] } } }],
    ['persistence.journal', 'journal', { changes: { 'journal.trade:1': { title: 'trade' }, 'notes.1': { text: 'note' } } }],
    ['persistence.builder', 'builder', { changes: { 'builder.script:1': { title: 'private script' } } }],
  ];
  for (const person of [owner, people.member]) {
    const { sync } = await state(person);
    for (const [fn, prefix, body] of writes) {
      await as(person, call => call(fn, { action: prefix + 'Write', accountId: person.id, commandId: randomUUID(),
        generation: sync.generation, expectedRev: 0, ...body }));
    }
  }
  await db.query('begin');
  await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: owner.id, role: 'authenticated', session_id: owner.session })]);
  await db.query('set local role authenticated');
  await db.query("select public.eagle_team_set_username('owner.name')");
  await db.query(`select * from public.library_publish('p','Indicator',false,0,'{"name":"N","section":"TOOLS","description":"d"}','source')`);
  await db.query('commit');

  const before = await snapshot();
  const states = {};
  for (const [name, person] of Object.entries(people)) states[name] = await state(person);
  assert.ok(Object.values(before).flat().length > 60, 'The fixture must contain data in every area');

  await apply(files[target]);

  assert.deepEqual(await snapshot(), before, 'The migration must not change any row');
  for (const [name, person] of Object.entries(people)) assert.deepEqual(await state(person), states[name], name + ' keeps the same access');
  for (const person of [owner, people.member]) {
    const { sync } = await state(person);
    const pulled = await as(person, call => call('persistence.journal', { action: 'journalPull', accountId: person.id, generation: sync.generation, afterRev: 0 }));
    assert.equal(Object.keys(pulled.changes).length, 2);
  }
  const roster = await command(people.admin, 'listAccounts');
  assert.deepEqual(roster.map(item => [item.email, item.invitedEmail, item.role, item.status]), [
    ['owner', 'owner', 'active'], ['admin', 'admin', 'active'], ['member', 'member', 'active'],
    ['suspended', 'member', 'suspended'], ['revoked', 'member', 'revoked'], ['pending', 'member', 'pending'],
  ].map(([name, role, status]) => [name + '@example.invalid', name + '@example.invalid', role, status]));
  assert.equal(roster[0].username, 'owner.name');

  // Requests still sent by the client that was live before the migration.
  assert.equal((await as(owner, call => call('iam.command', { action: 'listInvites' }))).length, 1);
  await assert.rejects(command(people.member, 'acceptInvite'), { code: 'PT409' });
  await command(owner, 'approve', { targetId: people.pending.id, expectedRev: 1 });
  assert.equal((await state(people.pending)).account.status, 'active');

  // Existing members keep their password after ordinary Auth updates.
  await db.query("update auth.users set raw_app_meta_data='{}'");
  assert.deepEqual((await db.query('select encrypted_password as kept from auth.users order by 1')).rows.map(row => row.kept),
    Object.keys(people).map(name => 'hash of ' + name).sort());

  // Someone with neither an invitation nor a reservation.
  const fresh = { id: randomUUID(), session: randomUUID() };
  await db.query("insert into auth.users(id,email,email_confirmed_at,is_anonymous) values ($1,'fresh@example.invalid',now(),false)", [fresh.id]);
  await db.query('insert into auth.sessions(id,user_id,created_at) values ($1,$2,clock_timestamp())', [fresh.session, fresh.id]);
  assert.equal((await command(fresh, 'acceptInvite')).status, 'pending');
} finally {
  await db.end();
}
console.log('Passed upgrade with existing accounts, roles, invitations and synchronized data.');
