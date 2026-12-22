import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyReleaseEnvironment } from '../scripts/verify-release-environment.mjs';

const core = 'fbslneizynkxartimtdw';
const stagingRef = 's'.repeat(20);
const project = ref => ({
  VITE_EAGLE_SUPABASE_URL: 'https://' + ref + '.supabase.co',
  EAGLE_DATABASE_URL: 'postgresql://eagle_api:dbMarker123@db.' + ref + '.supabase.co/postgres',
});
const production = Object.freeze({
  EAGLE_ACCESS_ENV: 'production', VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'production',
  ...project(core),
  VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_publicMarker',
  EAGLE_DATABASE_CA: 'caMarker123',
  EAGLE_HISTORY_REMOTE_URL: 'https://history.test',
  EAGLE_HISTORY_TOKEN: 'historyMarker-0123456789abcdef012345',
  EAGLE_METRICS_REMOTE_URL: 'https://metrics.test/',
  EAGLE_METRICS_REMOTE_TOKEN: 'metricsMarker-0123456789abcdef012345',
});
const staging = Object.freeze({
  ...production, ...project(stagingRef),
  EAGLE_ACCESS_ENV: 'staging', EAGLE_STAGING_PROJECT_REF: stagingRef,
  VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'staging', VITE_VERCEL_ENV: 'preview',
  EAGLE_DATABASE_URL: 'postgresql://eagle_api.' + stagingRef + ':dbMarker123@aws-1-sa-east-1.pooler.supabase.com:6543/postgres',
});

test('the deployed build uses the platform environment and fails closed before building the wrong client', () => {
  for (const env of [production, staging]) {
    assert.equal(verifyReleaseEnvironment('vercel', env).ok, true);
    for (const VERCEL_ENV of [undefined, 'development', env === production ? 'preview' : 'production']) {
      assert.equal(verifyReleaseEnvironment('vercel', { ...env, VERCEL_ENV }).ok, false);
    }
  }
});

test('release preflight is offline and accepts the API’s direct and pooled configurations', t => {
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected request'));
  for (const env of [staging, production, { ...staging, VERCEL_ENV: undefined, VERCEL_TARGET_ENV: undefined }]) {
    assert.deepEqual(verifyReleaseEnvironment(env.EAGLE_ACCESS_ENV, env), { ok: true, issues: [] });
  }
  assert.equal(request.mock.callCount(), 0);
});

test('the intended release must agree with Eagle, Vercel, Auth and the database', () => {
  for (const [target, env] of [
    ['staging', production], ['production', staging], ['local', staging], [undefined, production],
    ['production', {}], ['staging', { ...staging, EAGLE_ACCESS_ENV: 'local' }],
    ['production', { ...production, VERCEL_ENV: 'preview' }],
    ['staging', { ...staging, VERCEL_TARGET_ENV: 'production' }],
    ['production', { ...production, EAGLE_STAGING_PROJECT_REF: stagingRef }],
    ['staging', { ...staging, ...project(core), EAGLE_STAGING_PROJECT_REF: core }],
    ['staging', { ...staging, EAGLE_DATABASE_URL: production.EAGLE_DATABASE_URL }],
    ['production', { ...production, VITE_EAGLE_SUPABASE_URL: staging.VITE_EAGLE_SUPABASE_URL }],
    ['production', { ...production, EAGLE_DATABASE_URL: production.EAGLE_DATABASE_URL.replace('eagle_api', 'postgres') }],
  ]) assert.equal(verifyReleaseEnvironment(target, env).ok, false);
});

test('only known Vercel build metadata is permitted and credentials are still blocked', () => {
  for (const key of ['VITE_VERCEL_HASH_SALT', 'VITE_VERCEL_PROJECT_ID', 'VITE_VERCEL_DEPLOYMENT_ID',
    ...['VITE', 'REACT_APP', 'PUBLIC', 'NEXT_PUBLIC'].map(prefix => prefix + '_VERCEL_OBSERVABILITY_CLIENT_CONFIG')]) {
    const check = value => verifyReleaseEnvironment('vercel', { ...staging, [key]: value }).ok;
    assert.equal(check('buildMetadata'), true);
    assert.equal(check('dbMarker123'), false);
    assert.equal(check(staging.EAGLE_HISTORY_TOKEN), false);
  }
  const report = verifyReleaseEnvironment('vercel', { ...staging, VITE_VERCEL_UNKNOWN: 'valueMarker' });
  assert.equal(report.ok, false);
  assert.match(report.issues[0], /VITE_VERCEL_UNKNOWN/);
  assert.doesNotMatch(report.issues[0], /valueMarker/);
});

test('public aliases, provider credentials and private values in public settings block release', () => {
  for (const patch of [
    { VITE_EAGLE_DATABASE_URL: staging.EAGLE_DATABASE_URL },
    { VITE_SUPABASE_SERVICE_ROLE_KEY: 'serviceMarker' },
    { VITE_ALPACA_API_SECRET: 'providerMarker' }, { NEXT_PUBLIC_EAGLE_HISTORY_TOKEN: 'providerMarker' },
    { VITE_eagle_metrics_remote_token: staging.EAGLE_METRICS_REMOTE_TOKEN },
    { VITE_VERCEL_TOKEN: 'vercelMarker' }, { VITE_VERCEL_URL: staging.EAGLE_HISTORY_TOKEN },
    { VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_credentialMarker' },
    { VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_dbMarker123' },
  ]) assert.equal(verifyReleaseEnvironment('staging', { ...staging, ...patch }).ok, false);
});

test('only an explicit staging preview can run without market credentials and forbids mixed configuration', () => {
  const preview = { ...staging, EAGLE_ACCESS_PREVIEW_ONLY: '1' };
  for (const key of Object.keys(preview)) if (/^EAGLE_(HISTORY|METRICS)_/.test(key)) delete preview[key];
  assert.equal(verifyReleaseEnvironment('vercel', preview).ok, true);
  for (const patch of [
    { EAGLE_HISTORY_TOKEN: production.EAGLE_HISTORY_TOKEN }, { ALPACA_API_KEY_ID: 'test' },
    { EAGLE_ACCESS_PREVIEW_ONLY: '0' }, { EAGLE_DATABASE_URL: production.EAGLE_DATABASE_URL },
    { VERCEL_ENV: 'production' }, { VITE_SUPABASE_URL: 'https://other.invalid' },
  ]) assert.equal(verifyReleaseEnvironment('vercel', { ...preview, ...patch }).ok, false);
  assert.equal(verifyReleaseEnvironment('production', { ...production, EAGLE_ACCESS_PREVIEW_ONLY: '1' }).ok, false);
});

test('both market services require separate remote HTTPS origins and strong Bearer credentials', () => {
  for (const [url, token] of [
    ['EAGLE_HISTORY_REMOTE_URL', 'EAGLE_HISTORY_TOKEN'],
    ['EAGLE_METRICS_REMOTE_URL', 'EAGLE_METRICS_REMOTE_TOKEN'],
  ]) {
    for (const value of [
      undefined, '', 'not-a-url', 'http://remote.test', 'http://localhost:8787', 'https://localhost',
      'https://127.1', 'https://[::1]', 'https://10.0.0.1', 'https://metrics.railway.internal',
      'https://user:pass@remote.test', 'https://remote.test/api', 'https://remote.test?token=x', 'https://remote.test#',
    ]) assert.equal(verifyReleaseEnvironment('staging', { ...staging, [url]: value }).ok, false);
    for (const value of [
      undefined, '', staging[token].slice(0, 31), 'x'.repeat(40), ' '.repeat(40),
      'Bearer ' + staging[token], staging[token] + '\n', 'sb_secret_' + staging[token],
    ]) assert.equal(verifyReleaseEnvironment('staging', { ...staging, [token]: value }).ok, false);
  }
  for (const patch of [
    { EAGLE_METRICS_REMOTE_URL: 'https://HISTORY.test:443/' },
    { EAGLE_HISTORY_REMOTE_URL: staging.VITE_EAGLE_SUPABASE_URL },
    { EAGLE_METRICS_REMOTE_TOKEN: staging.EAGLE_HISTORY_TOKEN },
    { EAGLE_DATABASE_URL: staging.EAGLE_DATABASE_URL.replace('dbMarker123', staging.EAGLE_HISTORY_TOKEN) },
    { EAGLE_METRICS_REMOTE: '1', EAGLE_METRICS_REMOTE_URL: undefined, EAGLE_METRICS_REMOTE_TOKEN: undefined },
    { EAGLE_HISTORY_PILOT: '1', EAGLE_HISTORY_REMOTE_URL: undefined, EAGLE_HISTORY_TOKEN: undefined },
  ]) assert.equal(verifyReleaseEnvironment('staging', { ...staging, ...patch }).ok, false);
});

test('the CLI rejects extra arguments, returns a failing status and never echoes inputs', () => {
  const script = fileURLToPath(new URL('../scripts/verify-release-environment.mjs', import.meta.url));
  for (const [args, patch, status] of [
    [['staging'], {}, 0], [[], {}, 1], [['argMarker'], {}, 1], [['staging', 'argMarker'], {}, 1],
    [['staging'], {
      EAGLE_DATABASE_URL: 'invalid-dbMarker', EAGLE_HISTORY_REMOTE_URL: 'https://urlMarker@history.test',
      VITE_privateMarker: 'valueMarker', EAGLE_METRICS_REMOTE_TOKEN: 'weakMarker',
    }, 1],
  ]) {
    const result = spawnSync(process.execPath, [script, ...args], {
      env: { SystemRoot: process.env.SystemRoot, ...staging, ...patch }, encoding: 'utf8', timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /marker|\.supabase\.co|\.test|pooler/i);
    assert.equal(result.status, status);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, status === 0);
    assert.equal(report.issues.length === 0, report.ok);
  }
});
