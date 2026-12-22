import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import viteConfig from '../vite.config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = join(root, 'vite.config.mjs');
const project = 's'.repeat(20);
const settings = {
  EAGLE_ACCESS_ENV: 'staging',
  EAGLE_STAGING_PROJECT_REF: project,
  VITE_EAGLE_SUPABASE_URL: 'https://' + project + '.supabase.co',
  VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fake',
  EAGLE_DATABASE_URL: 'postgresql://eagle_api:privatePasswordMarker@db.' + project + '.supabase.co/postgres',
  EAGLE_DATABASE_CA: 'privateCertificateMarker',
  EAGLE_HISTORY_TOKEN: 'privateHistoryMarker',
  VITE_UNRELATED: 'privateUnrelatedMarker',
};

// Run a real Vite build in an isolated cwd. The test inherits neither local
// credentials nor any of the developer's .env files, even with DEBUG enabled.
async function fixture(t) {
  const cwd = await mkdtemp(join(root, '.eagle-access-test-'));
  const entry = join(cwd, 'entry.js');
  const envFile = join(cwd, '.env.local');
  t.after(async () => { await unlink(entry); await unlink(envFile); await rmdir(cwd); });
  await writeFile(entry, 'globalThis.config = [import.meta.env, import.meta.env.VITE_EAGLE_SUPABASE_URL, import.meta.env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY];');
  await writeFile(envFile, '');
  const build = (env = {}) => {
    const script = [
      "import { build } from 'vite';",
      'const result = await build({configFile:' + JSON.stringify(config) + ', build: {write:false, rolldownOptions:{input:"entry.js"}}});',
      'for (const file of result.output) console.log(file.fileName, file.code ?? file.source);',
    ].join('\n');
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
      cwd, env: { SystemRoot: process.env.SystemRoot, ...env }, encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.doesNotMatch(output, /private(?:Password|Certificate|History|Unrelated)Marker/);
    return { status: result.status, output };
  };
  return { build, envFile, cwd };
}

test('only the development server can use the local terminal and it must bind to loopback', async t => {
  const { cwd } = await fixture(t);
  const previous = process.cwd();
  const saved = process.env;
  const dev = { command: 'serve', mode: 'development' };
  try {
    process.chdir(cwd);
    process.env = { NODE_ENV: 'development' };
    const config = viteConfig(dev);
    assert.equal(config.define['import.meta.env.EAGLE_ACCESS_ENV'], '"local"');
    const plugin = config.plugins.find(item => item.name === 'eagle-access');
    assert.throws(() => plugin.configureServer({ config: { server: { host: '0.0.0.0' } } }), /loopback/);
    assert.throws(() => viteConfig({ ...dev, isPreview: true }), /Eagle access/);
    assert.throws(() => viteConfig({ ...dev, mode: 'production' }), /Eagle access/);
    process.env.VERCEL = '1';
    assert.throws(() => viteConfig(dev), /Eagle access/);
  } finally {
    process.chdir(previous);
    process.env = saved;
  }
});

test('normal and debug Vite builds keep private file and process values out of logs and client code', async t => {
  const { build, envFile } = await fixture(t);
  const lines = Object.entries(settings).map(([key, value]) => key + '=' + value);
  await writeFile(envFile, lines.join('\n'));
  for (const env of [{}, { DEBUG: 'vite:env' }, { ...settings, DEBUG: 'vite:env', VERCEL_ENV: 'preview' }]) {
    const { status, output } = build(env);
    assert.equal(status, 0, output);
    if (env.DEBUG) assert.match(output, /vite:env/);
    assert.match(output, /eagle-access\.required/);
    assert.match(output, /sb_publishable_fake/);
    assert.ok(output.includes(settings.VITE_EAGLE_SUPABASE_URL));
  }
});

test('a build with missing, malformed or publicly exposed access settings always fails closed', async t => {
  const { build } = await fixture(t);
  for (const env of [
    {}, { EAGLE_ACCESS_ENV: 'local', NODE_ENV: 'development' },
    { ...settings, VITE_EAGLE_DATABASE_URL: settings.EAGLE_DATABASE_URL },
    { ...settings, EAGLE_DATABASE_URL: 'privatePasswordMarker' },
  ]) {
    const { status, output } = build({ ...env, DEBUG: 'vite:env' });
    assert.notEqual(status, 0);
    assert.match(output, /Eagle access/);
  }
});
