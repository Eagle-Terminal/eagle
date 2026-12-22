import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { accessConfig as browserConfig } from '../src/access/configuration.ts';
import { createAccessGate, validateAccessConfig } from './access.mjs';
import { createWebServer } from './web.mjs';

const core = 'fbslneizynkxartimtdw';
const stagingRef = 's'.repeat(20);
const key = 'sb_publishable_fake';
const origin = ref => 'https://' + ref + '.supabase.co';
const direct = ref => 'postgresql://eagle_api:example@db.' + ref + '.supabase.co:5432/postgres';
const pooler = ref => 'postgresql://eagle_api.' + ref + ':example@aws-1-sa-east-1.pooler.supabase.com:6543/postgres';
const production = {
  EAGLE_ACCESS_ENV: 'production',
  VITE_EAGLE_SUPABASE_URL: origin(core),
  VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: key,
  EAGLE_DATABASE_URL: direct(core),
};
const staging = {
  ...production,
  EAGLE_ACCESS_ENV: 'staging',
  EAGLE_STAGING_PROJECT_REF: stagingRef,
  VITE_EAGLE_SUPABASE_URL: origin(stagingRef),
  EAGLE_DATABASE_URL: pooler(stagingRef),
};

test('the browser and API require an independent staging ref and exclude production and legacy projects', () => {
  assert.equal(browserConfig(undefined, undefined, 'local'), 'local');
  assert.deepEqual(browserConfig(origin(stagingRef) + '/', key, 'staging', stagingRef), { url: origin(stagingRef), key });
  assert.equal(browserConfig(origin(stagingRef), key, 'production'), 'invalid');
  assert.equal(browserConfig(origin(stagingRef), key, 'staging'), 'invalid');
  assert.equal(browserConfig(origin(core), key, 'local'), 'invalid');
  for (const ref of [core, 'tvrkpoulnyyjlhfgraeh', 'skiyoymazgsedmpprfar', '*', 'short', stagingRef + ',' + core]) {
    assert.equal(browserConfig(origin(ref), key, 'staging', ref), 'invalid');
    assert.throws(() => validateAccessConfig({
      ...staging, EAGLE_STAGING_PROJECT_REF: ref, VITE_EAGLE_SUPABASE_URL: origin(ref), EAGLE_DATABASE_URL: direct(ref),
    }), /invalid Eagle access/);
  }
});

test('Auth, direct connections and the pooler must all belong to the allowed deployment', () => {
  for (const env of [
    production, staging, { ...production, VERCEL_ENV: 'production' },
    { ...staging, VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'staging', EAGLE_DATABASE_URL: direct(stagingRef) },
  ]) assert.equal(validateAccessConfig(env), true);
  for (const env of [
    { ...production, VERCEL_ENV: 'preview' }, { ...production, EAGLE_ACCESS_ENV: undefined },
    { ...production, EAGLE_STAGING_PROJECT_REF: stagingRef },
    { ...production, EAGLE_DATABASE_URL: pooler(stagingRef) },
    { ...staging, VERCEL_ENV: 'production' }, { ...staging, VERCEL_TARGET_ENV: 'production' },
    { ...staging, VERCEL_ENV: 'unknown' }, { ...staging, EAGLE_STAGING_PROJECT_REF: undefined },
    { ...staging, EAGLE_STAGING_PROJECT_REF: 'a'.repeat(20) },
    { ...staging, EAGLE_DATABASE_URL: direct(core) }, { ...staging, EAGLE_DATABASE_URL: pooler(core) },
    { ...staging, EAGLE_DATABASE_URL: 'redacted-invalid-password' },
    { EAGLE_ACCESS_ENV: 'local', VERCEL: '1' }, { EAGLE_ACCESS_ENV: 'local', NODE_ENV: 'production' },
  ]) assert.throws(() => validateAccessConfig(env), { message: 'Incomplete or invalid Eagle access configuration' });
});

async function listen(t, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('a staging gate checks the staging issuer before using the database', async t => {
  let url, pg;
  const claims = {
    sub: '00000000-0000-4000-8000-000000000001', session_id: '00000000-0000-4000-8000-000000000002',
    iss: origin(core) + '/auth/v1', aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const access = createAccessGate(staging, {
    createAuth: value => {
      url = value;
      return { auth: { getClaims: () => ({ data: { claims } }) } };
    },
    createPool: value => {
      pg = value;
      return { on() {}, end() {}, query: () => ({ rows: [{ allowed: false }] }) };
    },
  });
  assert.equal(url, origin(stagingRef));
  assert.equal(pg.user, 'eagle_api.' + stagingRef);
  assert.equal(pg.query_timeout, 7_000);
  const root = await listen(t, createWebServer({ access }));
  const request = () => fetch(root + '/api/cot', { headers: { Authorization: 'Bearer a.b.c' } });
  assert.equal((await fetch(root + '/api/cot')).status, 401);
  assert.equal((await request()).status, 401);
  claims.iss = origin(stagingRef) + '/auth/v1';
  assert.equal((await request()).status, 403);
});

test('standalone and function APIs require login even without a bundle marker or VERCEL flag', async t => {
  t.mock.method(console, 'error', () => {});
  for (const env of [{}, { EAGLE_ACCESS_ENV: 'local' }]) {
    const saved = process.env;
    let handler;
    try {
      process.env = env;
      handler = (await import('../api/[route].js?mode=' + env.EAGLE_ACCESS_ENV)).default;
    } finally { process.env = saved; }
    for (const server of [createServer(handler), createWebServer({ env, distDir: 'missing-dist' })]) {
      const root = await listen(t, server);
      for (const route of ['/api/access', '/api/cot', '/api/chart-history']) {
        assert.equal((await fetch(root + route)).status, 503);
      }
    }
  }
});

test('development access is restricted to local sockets and local host headers', () => {
  const access = createAccessGate({ EAGLE_ACCESS_ENV: 'local' });
  const res = { writeHead(status) { assert.equal(status, 403); return this; }, end() {} };
  const allowed = (remoteAddress, host) => access.allowData({ socket: { remoteAddress }, headers: { host } }, res);
  assert.equal(allowed('127.0.0.1', 'localhost:5173'), true);
  assert.equal(allowed('::1', '[::1]'), true);
  assert.equal(allowed('203.0.113.1', 'localhost'), false);
  assert.equal(allowed('127.0.0.1', 'example.com'), false);
});
