import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ACCESS_MARKER, createAccessGate, validateAccessConfig } from './access.mjs';
import { createWebServer } from './web.mjs';

const PROJECT = 'fbslneizynkxartimtdw';
const ORIGIN = 'https://' + PROJECT + '.supabase.co';
const env = {
  EAGLE_ACCESS_ENV: 'production',
  VITE_EAGLE_SUPABASE_URL: ORIGIN,
  VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  EAGLE_DATABASE_URL: 'postgresql://eagle_api.' + PROJECT + ':example@aws-1-sa-east-1.pooler.supabase.com:6543/postgres',
};
const claims = {
  sub: '00000000-0000-4000-8000-000000000001', session_id: '00000000-0000-4000-8000-000000000002',
  iss: ORIGIN + '/auth/v1', aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600,
};
const headers = { Authorization: 'Bearer example.test.token' };
const command = { action: 'register', commandId: '00000000-0000-4000-8000-000000000003' };
const json = body => ({
  method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

async function listen(t, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

function fixture(settings = env) {
  const state = {
    claims: { ...claims }, user: { id: claims.sub }, result: { account: { id: claims.sub, status: 'pending' } },
    getUserCalls: 0, queries: [], releases: [], role: true, allowed: false,
  };
  const auth = {
    async getClaims(token) {
      assert.equal(token, 'example.test.token');
      return { data: { claims: state.claims }, error: state.authError };
    },
    async getUser(token) {
      assert.equal(token, 'example.test.token');
      state.getUserCalls++;
      return { data: { user: state.user } };
    },
  };
  const client = Object.assign(new EventEmitter(), {
    async query(sql, params) {
      state.queries.push([sql, params]);
      if (sql.startsWith('SELECT set_config')) return { rowCount: Number(state.role) };
      if (sql === 'ROLLBACK' && state.broken) throw new Error('test rollback failure');
      if (sql.includes('iam.') || sql.includes('persistence.sync(') || sql.includes('persistence.workspace(') || sql.includes('persistence.journal(') || sql.includes('persistence.builder(')) {
        if (state.disconnect) client.emit('error', new Error('disconnected'));
        if (state.onRead) state.onRead();
        if (state.error) throw Object.assign(new Error('private database details'), { code: state.error });
        const data = sql.includes('iam.monitor_read(') ? state.samples :
          sql.includes('iam.monitor_record(') ? state.allowed : state.result;
        return { rows: state.role ? [{ data, allowed: state.allowed }] : [] };
      }
    },
    release(discard) { state.releases.push(discard); },
  });
  state.client = client;
  state.access = createAccessGate(settings, {
    createAuth: () => ({ auth }),
    createPool: config => {
      state.config = config;
      return { connect: async () => client, query: client.query, on() {}, end() {} };
    },
  });
  return state;
}

test('monitor reads require an active administrator in addition to the feature flag', async t => {
  const state = fixture({ ...env, EAGLE_MONITOR_ENABLED: '1' });
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/monitor';
  const read = () => fetch(url, {headers});
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url+'?user=someone',{headers})).status,400);
  for (const [status,role] of [['pending','owner'],['suspended','admin'],['active','member']]) {
    Object.assign(state.result.account,{status,role});
    assert.equal((await read()).status,403);
  }
  assert.ok(!state.queries.some(([sql])=>sql.includes('iam.monitor_read(')));
  state.samples = [{source:'auth',panel:'',state:'ok',observed:Date.now()}];
  for (const role of ['owner','admin']) {
    Object.assign(state.result.account,{status:'active',role});
    const result = await read();
    assert.equal(result.status,200);
    assert.match(result.headers.get('cache-control'), /no-store/);
    assert.deepEqual((await result.json()).samples,state.samples);
  }
  const disabled = fixture();
  disabled.result = state.result;
  const off = await listen(t, createWebServer({access:disabled.access}));
  assert.equal((await fetch(off+'/api/monitor',{headers})).status,503);
  assert.ok(!disabled.queries.some(([sql])=>sql.includes('iam.monitor_read(')));
});

test('only active admins may read the warehouse, with fixed origin, pagination and server credentials', async t => {
  let calls = 0;
  const token = 'dummy-warehouse-test'.repeat(2);
  const base = await listen(t, createServer((req, res) => {
    calls++;
    assert.equal(req.url, '/stats/warehouse?offset=50');
    assert.equal(req.headers.authorization, 'Bearer ' + token);
    assert.notEqual(req.headers['x-eagle-environment'], 'spoofed');
    res.end(JSON.stringify({ environment: req.headers['x-eagle-environment'], mode: 'off', rows: [],
      traffic: {}, capacity: {}, token }));
  }));
  const state = fixture({ ...env, EAGLE_MONITOR_ENABLED: '1', EAGLE_HISTORY_REMOTE_URL: base, EAGLE_HISTORY_TOKEN: token });
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/monitor';
  const read = page => fetch(url, { headers: { ...headers, 'X-Eagle-Warehouse-Page': page, 'X-Eagle-Environment': 'spoofed' } });
  Object.assign(state.result.account, { status: 'active', role: 'member' });
  assert.equal((await read('1')).status, 403);
  state.result.account.role = 'admin';
  assert.equal((await read('1&symbol=SPY')).status, 400);
  assert.equal(calls, 0);
  const response = await read('1');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.ok(!(await response.text()).includes(token));
  assert.equal(calls, 1);
});

test('panel submissions cannot impersonate the server, supply raw data or query stored samples', async t => {
  const state = fixture({ ...env, EAGLE_MONITOR_ENABLED: '1' });
  state.allowed = true;
  const url = await listen(t, createWebServer({access:state.access}))+'/api/monitor';
  const event = {source:'stocks',panel:'chart',state:'ok'};
  const send = payload => fetch(url,json(payload));
  for (const bad of [{panel:''},{source:'auth'},{source:'toString'},{state:'fine'},{raw:'token'},{observed:1}]) {
    assert.equal((await send({events:[{...event,...bad}]})).status,400);
  }
  assert.equal((await send({events:Array(97).fill(event)})).status,400);
  assert.equal((await send({events:[event,{...event,state:'partial'}]})).status,204);
  const [sql,args] = state.queries.at(-1);
  assert.match(sql,/iam.monitor_record/);
  assert.deepEqual(args.slice(0,2), [claims.sub,claims.session_id]);
  assert.deepEqual(JSON.parse(args[2]),[{...event,state:'partial',origin:'panel'}]);
  assert.equal((await send({events:[event]})).status,429);
});

test('persistence binds writes to the authenticated actor and retains IAM limits', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const send = body => {
    const request = json(body);
    request.headers['X-Eagle-Sync'] = '1';
    return fetch(url, request);
  };
  const pull = { action: 'syncPull', accountId: claims.sub };
  const write = { ...pull, action: 'syncWrite', commandId: command.commandId, generation: claims.session_id,
    expectedRev: 0, key: 'preferences.appearance', value: { text: 'a'.repeat(20_000) } };
  assert.equal((await send({ ...write, accountId: command.commandId })).status, 403);
  assert.equal((await send({ ...write, expectedRev: -1 })).status, 400);
  assert.equal((await send({ ...write, value: [] })).status, 400);
  assert.equal((await send({ ...command, extra: write.value })).status, 413);
  assert.equal((await send({ ...write, value: { text: 'a'.repeat(70_000) } })).status, 413);
  assert.equal(state.queries.length, 0);
  for (const body of [pull, write]) {
    assert.equal((await send(body)).status, 200);
    assert.deepEqual(state.queries.at(-2), ['SELECT persistence.sync($1::jsonb) AS data', [body]]);
    assert.equal(state.queries.at(-1)[0], 'COMMIT');
  }
  for (const status of [409, 413, 429]) {
    state.error = 'PT' + status;
    const response = await send(write);
    assert.equal(response.status, status);
    if (status === 429) assert.equal(response.headers.get('retry-after'), '60');
    assert.equal(state.queries.at(-1)[0], 'ROLLBACK');
  }
});

test('only the authenticated workspace channel accepts large delta writes', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const send = body => {
    const request = json(body);
    request.headers['X-Eagle-Sync'] = 'workspace';
    return fetch(url, request);
  };
  const pull = { action: 'workspacePull', accountId: claims.sub };
  const write = { ...pull, action: 'workspaceWrite', commandId: command.commandId, generation: claims.session_id,
    expectedRev: 0, changes: { layout: { text: 'a'.repeat(90_000) } } };
  assert.equal((await send({ ...write, accountId: command.commandId })).status, 403);
  assert.equal((await send({ ...write, changes: { '../x': {} } })).status, 400);
  assert.equal((await send({ ...write, changes: { key: [] } })).status, 400);
  assert.equal((await send({ ...pull, afterRev: -1 })).status, 400);
  assert.equal((await send({ ...command, extra: write.changes })).status, 413);
  assert.equal((await send({ ...write, action: 'syncWrite' })).status, 413);
  assert.equal((await fetch(url, json(write))).status, 413);
  assert.equal(state.queries.length, 0);
  for (const body of [pull, write, { ...write, changes: { layout: null } }]) {
    assert.equal((await send(body)).status, 200);
    assert.deepEqual(state.queries.at(-2), ['SELECT persistence.workspace($1::jsonb) AS data', [body]]);
    assert.equal(state.queries.at(-1)[0], 'COMMIT');
  }
});

test('private builder writes never accept foreign keys, channels or owners', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const send = (body, channel = 'builder') => {
    const request = json(body);
    request.headers['X-Eagle-Sync'] = channel;
    return fetch(url, request);
  };
  const pull = { action: 'builderPull', accountId: claims.sub };
  const write = { ...pull, action: 'builderWrite', commandId: command.commandId, generation: claims.session_id,
    expectedRev: 0, changes: { 'builder.projects.x': { source: 'a'.repeat(90_000) }, 'builder.apps.y': null } };
  assert.equal((await send({ ...write, accountId: command.commandId })).status, 403);
  for (const key of ['notes.x', 'journal.x', 'navigation', 'builder.'])
    assert.equal((await send({ ...write, changes: { [key]: {} } })).status, 400);
  for (const channel of ['workspace', 'journal']) {
    assert.equal((await send(write, channel)).status, 400);
    assert.equal((await send({ ...write, action: channel + 'Write' }, channel)).status, 400);
  }
  assert.equal((await send(command)).status, 400);
  for (const body of [pull, write]) {
    assert.equal((await send(body)).status, 200);
    assert.deepEqual(state.queries.at(-2), ['SELECT persistence.builder($1::jsonb) AS data', [body]]);
  }
});

test('private journal commands are restricted to the matching account, channel and key space', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const send = (body, channel = 'journal') => {
    const request = json(body);
    request.headers['X-Eagle-Sync'] = channel;
    return fetch(url, request);
  };
  const pull = { action: 'journalPull', accountId: claims.sub };
  const write = { ...pull, action: 'journalWrite', commandId: command.commandId, generation: claims.session_id,
    expectedRev: 0, changes: { 'journal.trades.x': { text: 'a'.repeat(90_000) }, 'notes.journal': null } };
  assert.equal((await send({ ...write, accountId: command.commandId })).status, 403);
  for (const key of ['notes.', 'journal.']) assert.equal((await send({ ...write, changes: { [key]: {} } })).status, 400);
  assert.equal((await send({ ...write, changes: { navigation: {} } })).status, 400);
  assert.equal((await send(write, 'workspace')).status, 400);
  assert.equal((await send({ ...write, action: 'workspaceWrite' }, 'workspace')).status, 400);
  assert.equal((await send({ ...pull, afterRev: -1 })).status, 400);
  assert.equal((await send(command)).status, 400);
  for (const body of [pull, write]) {
    assert.equal((await send(body)).status, 200);
    assert.deepEqual(state.queries.at(-2), ['SELECT persistence.journal($1::jsonb) AS data', [body]]);
  }
});

test('identity preview allows account commands but never serves market data', async t => {
  const ref = 's'.repeat(20);
  const state = fixture({
    ...env, EAGLE_ACCESS_ENV: 'staging', EAGLE_STAGING_PROJECT_REF: ref, EAGLE_ACCESS_PREVIEW_ONLY: '1',
    VITE_EAGLE_SUPABASE_URL: ORIGIN.replace(PROJECT, ref),
    EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL.replace(PROJECT, ref),
  });
  state.claims.iss = claims.iss.replace(PROJECT, ref);
  const base = await listen(t, createWebServer({ access: state.access }));
  assert.equal((await fetch(base + '/api/access', json(command))).status, 200);
  assert.equal((await fetch(base + '/api/research')).status, 401);
  assert.equal((await fetch(base + '/api/research', { headers })).status, 403);
  state.allowed = true;
  assert.equal((await fetch(base + '/api/research', { headers })).status, 503);
  assert.equal((await fetch(base + '/api/chart-history', { headers })).status, 503);
  assert.equal((await fetch(base + '/api/access', { headers })).status, 200);
});

test('Vercel cannot downgrade to anonymous market access with all settings missing', async t => {
  const saved = process.env;
  t.mock.method(console, 'error', () => {});
  let handler;
  try {
    process.env = { VERCEL: '1' };
    handler = (await import('../api/[route].js?missing-config')).default;
  } finally { process.env = saved; }
  const root = await listen(t, createServer(handler));
  for (const route of ['/api/asset-names', '/api/access', '/api/chart-history']) {
    assert.equal((await fetch(root + route)).status, 503);
  }
});

test('access is opt-in and all partially configured or mismatched deployments fail closed', async t => {
  t.mock.method(console, 'error', () => {});
  assert.equal(validateAccessConfig(env), true);
  assert.equal(validateAccessConfig({}), false);
  const disabled = fixture({ EAGLE_ACCESS_ENV: 'local' });
  const local = await listen(t, createWebServer({ access: disabled.access }));
  assert.equal((await fetch(local + '/api/access')).status, 404);
  for (const settings of [
    { EAGLE_DATABASE_URL: '' }, { EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL },
    { VITE_EAGLE_SUPABASE_URL: ORIGIN }, { EAGLE_DATABASE_CA: '' },
    { VITE_EAGLE_SUPABASE_SERVICE_ROLE_KEY: 'forbidden' }, { VITE_EAGLE_DATABASE_URL: 'forbidden' },
    { ...env, VITE_EAGLE_SUPABASE_URL: 'https://other.supabase.co' },
    { ...env, VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_forbidden' },
    { ...env, EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL.replace('eagle_api', 'postgres') },
    { ...env, EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL.replace(PROJECT, 'other') },
    { ...env, EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL + '?sslmode=disable' },
    { ...env, EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL.replace('.com', '.com.example.org') },
  ]) {
    assert.throws(() => validateAccessConfig(settings), /^(Error: )?(Unsupported public Eagle access variable|Incomplete or invalid Eagle access configuration)$/);
    const state = fixture(settings);
    const base = await listen(t, createWebServer({ access: state.access }));
    for (const route of ['/api/access', '/api/cot']) {
      const response = await fetch(base + route, { headers });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'unavailable' });
    }
    assert.equal(state.config, undefined);
  }
});

test('a protected build cannot silently downgrade its API when the runtime environment is absent', async t => {
  t.mock.method(console, 'error', () => {});
  const dir = await mkdtemp(join(tmpdir(), 'eagle-access-'));
  const marker = join(dir, ACCESS_MARKER);
  await writeFile(marker, 'required');
  t.after(async () => { await unlink(marker); await rmdir(dir); });
  const base = await listen(t, createWebServer({ distDir: dir, env: {} }));
  for (const route of ['/api/access', '/api/cot']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'unavailable' });
  }
});

test('access checks session and user, binds the actor to this transaction, and returns the account unchanged', async t => {
  const state = fixture({ ...env, EAGLE_DATABASE_CA: 'ca\\ntext', EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL + '?sslmode=require' });
  assert.equal(state.config.connectionString, undefined);
  assert.deepEqual(state.config.ssl, { rejectUnauthorized: true, ca: 'ca\ntext' });
  const base = await listen(t, createWebServer({ access: state.access }));
  const response = await fetch(base + '/api/access', { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await response.json(), state.result);
  assert.equal(state.getUserCalls, 1);
  assert.equal(state.queries.length, 1);
  const [context] = state.queries;
  assert.match(context[0], /^WITH actor AS MATERIALIZED/);
  assert.match(context[0], /current_user = 'eagle_api'.*session_user = current_user.*NOT rolsuper AND NOT rolbypassrls/);
  assert.match(context[0], /set_config\('eagle\.actor_id', \$1, true\)/);
  assert.match(context[0], /set_config\('eagle\.session_id', \$2, true\)/);
  assert.deepEqual(context[1], [claims.sub, claims.session_id]);
  assert.match(context[0], /SELECT iam\.access_state\(\) AS data FROM actor$/);
  assert.deepEqual(state.releases, []);
});

test('signed claims from another project, stale sessions and server-side user mismatch never reach SQL', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  assert.equal((await fetch(url)).status, 401);
  for (const patch of [
    { iss: ORIGIN + '/other' }, { aud: 'other' }, { role: 'service_role' }, { exp: 0 },
    { session_id: null }, { sub: 'unknown' }, { is_anonymous: true },
  ]) {
    state.claims = { ...claims, ...patch };
    assert.equal((await fetch(url, { headers })).status, 401);
  }
  state.claims = claims;
  state.authError = { status: 401 };
  assert.equal((await fetch(url, { headers })).status, 401);
  state.authError = { status: 503 };
  assert.equal((await fetch(url, { headers })).status, 503);
  state.authError = null;
  state.user = { id: 'mismatch' };
  assert.equal((await fetch(url, { headers })).status, 401);
  assert.deepEqual(state.queries, []);
});

test('JSON writes require a stable command ID, query actions do not, and repeated commands reach the receipt lookup', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  assert.equal((await fetch(url + '?token=forbidden', { headers })).status, 400);
  assert.equal((await fetch(url, { headers, method: 'PUT' })).status, 405);
  assert.equal((await fetch(url, { headers, method: 'POST', body: 'invalid' })).status, 415);
  assert.equal((await fetch(url, { ...json(command), body: '{invalid' })).status, 400);
  assert.equal((await fetch(url, json({ ...command, extra: 'x'.repeat(16_384) }))).status, 413);
  for (const invalid of [null, [], { action: 'approve' }, { ...command, action: 'unknown' }]) {
    assert.equal((await fetch(url, json(invalid))).status, 400);
  }
  assert.deepEqual(state.queries, []);
  const commands = [command, command, { ...command, action: 'acceptInvite' }, { action: 'listAccounts' }];
  for (const item of commands) assert.equal((await fetch(url, json(item))).status, 200);
  assert.equal(state.queries[0][0], 'BEGIN ISOLATION LEVEL READ COMMITTED');
  assert.match(state.queries[1][0], /set_config\('statement_timeout', '5000', true\)/);
  assert.deepEqual(state.queries.filter(([sql]) => sql.includes('iam.')),
    commands.map(item => ['SELECT iam.command($1::jsonb) AS data', [item]]));
});

test('team succession validates identity fields and uses only the restricted recovery command', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const transfer = { ...command, action: 'recoverTeam', teamId: claims.sub, previousOwnerId: claims.session_id,
    targetId: command.commandId, expectedRev: 2 };
  for (const key of Object.keys(transfer).filter(key => key !== 'action')) {
    assert.equal((await fetch(url, json({ ...transfer, [key]: null }))).status, 400);
  }
  assert.equal(state.queries.length, 0);
  assert.equal((await fetch(url, json({ action:'listAccounts', includeRecovery:true }))).status, 200);
  assert.equal((await fetch(url, json(transfer))).status, 200);
  assert.equal(state.queries.filter(([sql]) => sql.includes('iam.team_recovery(')).length, 2);
  state.error = '42501';
  assert.equal((await fetch(url, json(transfer))).status, 403);
  assert.equal(state.queries.at(-1)[0], 'ROLLBACK');
});

test('a failed SQL operation rolls back and never exposes database errors or reuses a broken client', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  for (const [code, status] of Object.entries({
    PT401: 401, '42501': 403, '22023': 400, '22P02': 400, '40001': 409, '23505': 409, PT409: 409, X: 503,
  })) {
    state.error = code;
    state.broken = code === 'X';
    const response = await fetch(url, json(command));
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /private database details/);
    assert.equal(state.queries.at(-1)[0], 'ROLLBACK');
    assert.equal(state.releases.at(-1), state.broken);
  }
  state.role = false;
  state.error = null;
  assert.equal((await fetch(url, { headers })).status, 503);
  assert.equal((await fetch(url, json(command))).status, 503);
  assert.equal(state.queries.at(-1)[0], 'ROLLBACK');
  assert.equal(state.releases.at(-1), true);
});

test('a disconnect during a command discards the connection and removes its error listener', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  state.disconnect = true;
  assert.equal((await fetch(url, json(command))).status, 503);
  assert.deepEqual(state.releases, [true]);
  assert.equal(state.queries.some(([sql]) => sql === 'COMMIT'), false);
  assert.equal(state.client.listenerCount('error'), 0);
});

test('an aborted market request never starts an upstream call even if authorization succeeds', async () => {
  const state = fixture();
  state.allowed = true;
  const req = { headers: { authorization: headers.Authorization } };
  const res = {};
  state.onRead = () => { res.destroyed = true; };
  assert.equal(await state.access.allowData(req, res), false);
  assert.equal(await state.access.allowData(req, res), false);
  assert.equal(state.queries.length, 1);
  assert.equal(req.eaglePrivate, undefined);
});

test('market routes recheck account access on each call and never send the user token upstream', async t => {
  const requests = [];
  const service = await listen(t, createServer((req, res) => {
    requests.push([req.url, req.headers.authorization]);
    res.end('{}');
  }));
  const state = fixture();
  const token = 's'.repeat(48);
  const base = await listen(t, createWebServer({ access: state.access, base: service, token }));
  for (const route of ['cot', 'asset-names', 'chart-history', 'chart-live', 'chart-notice', 'metric-inputs',
    'research', 'dex-trades', 'fmp-research', 'market-close', 'news']) {
    assert.equal((await fetch(base + '/api/' + route)).status, 401);
  }
  const url = base + '/api/asset-names';
  assert.equal((await fetch(url, { headers })).status, 403);
  state.allowed = true;
  const response = await fetch(url, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  state.allowed = false;
  assert.equal((await fetch(url, { headers })).status, 403);
  assert.deepEqual(requests, [['/api/asset-names', 'Bearer ' + token]]);
  assert.equal(state.getUserCalls, 0);
  assert.equal(state.queries.length, 3);
  for (const [sql, params] of state.queries) {
    assert.match(sql, /^WITH actor AS MATERIALIZED .* SELECT iam\.can_access\(\) AS allowed FROM actor$/);
    assert.deepEqual(params, [claims.sub, claims.session_id]);
  }
  state.role = false;
  assert.equal((await fetch(url, { headers })).status, 503);
  assert.equal(requests.length, 1);
});

test('username login forwards only credentials to Auth and returns only session tokens', async t => {
  const calls = [];
  let email = 'owner@example.test';
  let allowed = true;
  let authStatus = 200;
  const pool = {
    on() {},
    end() {},
    async query(sql, params) {
      assert.match(sql, /eagle_login\.username_candidate/);
      assert.match(sql, /session_user = current_user/);
      assert.deepEqual(params, ['Trader.1', '127.0.0.1']);
      return { rows: [{ email, allowed }] };
    },
  };
  const gate = createAccessGate(env, {
    createAuth: () => ({ auth: {} }),
    createPool: () => pool,
    fetchPassword: async (target, options) => {
      calls.push(JSON.parse(options.body));
      assert.equal(target, ORIGIN + '/auth/v1/token?grant_type=password');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.apikey, env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY);
      return Response.json({ access_token: 'access', refresh_token: 'refresh', user: { email } }, { status: authStatus });
    },
  });
  const origin = await listen(t, createWebServer({ access: gate }));
  const send = (headers = {}, body = { username: '@Trader.1', password: 'a-password' }) =>
    fetch(origin + '/api/access', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Eagle-Sign-In': 'username', ...headers },
      body: JSON.stringify(body),
    });

  assert.equal((await send({ Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await send({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await send({}, { username: 'Trader.1', password: '' })).status, 400);
  assert.equal((await send({}, { username: 'Trader.1', password: 'a'.repeat(3072) })).status, 413);
  assert.equal(calls.length, 0);

  const success = await send();
  assert.equal(success.status, 200);
  assert.match(success.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await success.json(), { access_token: 'access', refresh_token: 'refresh' });
  assert.deepEqual(calls[0], { email: 'owner@example.test', password: 'a-password' });

  authStatus = 400;
  const wrongPassword = await send();
  assert.equal(wrongPassword.status, 401);
  email = null;
  const unknown = await send();
  assert.equal(unknown.status, 401);
  assert.deepEqual(await unknown.json(), await wrongPassword.json());
  assert.match(calls[2].email, /@signin\.invalid$/);

  allowed = false;
  const limited = await send();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.equal(calls.length, 3);
});

test('opening combines profile only for an active authenticated user and fails back to the usual read', async t => {
  const state = fixture();
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const original = globalThis.fetch;
  const read = async (opening = true) => {
    const response = await original(url, { headers: opening ? { ...headers, 'X-Eagle-Opening': '1' } : headers });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('server-timing'), null);
    return response.json();
  };
  let reply = { id: claims.sub, username: 'test', other: 'ignored' };
  const rpc = t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, ORIGIN + '/rest/v1/rpc/eagle_team_profile');
    assert.equal(init.headers.Authorization, headers.Authorization);
    assert.equal(init.headers.apikey, env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY);
    assert.equal(init.redirect, 'error');
    return reply === undefined ? new Response(null, { status: 503 }) : Response.json(reply);
  });
  for (const status of ['pending', 'suspended', 'revoked', 'expired']) {
    state.result.account.status = status;
    assert.equal('openingProfile' in await read(), false);
  }
  state.result.account.status = 'active';
  assert.equal('openingProfile' in await read(false), false);
  assert.equal(rpc.mock.callCount(), 0);
  assert.deepEqual((await read()).openingProfile, { id: claims.sub, username: 'test' });
  reply = null;
  assert.equal((await read()).openingProfile, null);
  reply = { id: 'another', username: 'bad' };
  assert.equal('openingProfile' in await read(), false);
  reply = undefined;
  assert.equal('openingProfile' in await read(), false);
});

test('staging distinguishes authentication and account read only for an active opening', async t => {
  const ref = 's'.repeat(20);
  const state = fixture({
    ...env, EAGLE_ACCESS_ENV: 'staging', EAGLE_STAGING_PROJECT_REF: ref,
    VITE_EAGLE_SUPABASE_URL: ORIGIN.replace(PROJECT, ref),
    EAGLE_DATABASE_URL: env.EAGLE_DATABASE_URL.replace(PROJECT, ref),
  });
  state.claims.iss = claims.iss.replace(PROJECT, ref);
  const url = await listen(t, createWebServer({ access: state.access })) + '/api/access';
  const original = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async () => Response.json(null));
  const read = async () => (await original(url, { headers: { ...headers, 'X-Eagle-Opening': '1' } })).headers.get('server-timing');
  assert.equal(await read(), null);
  state.result.account.status = 'active';
  assert.match(await read(), /^access;dur=\d+\.\d, profile;dur=\d+\.\d, auth;dur=\d+\.\d, account;dur=\d+\.\d$/);
});
