import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, matchesGlob, relative } from 'node:path';
import test from 'node:test';

const root = dirname(import.meta.dirname);
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const include = config.functions['api/*.js'].includeFiles;

test('the Vercel API file pattern fits the deployment schema', () => {
  assert.equal(typeof include, 'string');
  assert.ok(include.length <= 256, 'vercel.json: includeFiles exceeds 256 characters');
});

test('the packaged API starts and requires login without the rest of the source tree', t => {
  // Keep dependency resolution through node_modules, but isolate relative imports.
  // Model the JS server modules and only the extra files selected by includeFiles.
  const dir = mkdtempSync(join(root, '.eagle-api-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = ['package.json', 'api/[route].js'];
  for (const file of globSync(['server/**/*', 'src/**/*'], { cwd: root, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const name = relative(root, join(file.parentPath, file.name));
    const serverModule = matchesGlob(name, 'server/**/*.mjs') && !name.endsWith('.test.mjs');
    if (serverModule || matchesGlob(name, include)) files.push(name);
  }
  for (const file of files) {
    const target = join(dir, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, file), target);
  }

  // Fresh Node process, no test loader, .env, real credentials or network requests.
  const probe = `
    import assert from 'node:assert/strict';
    import { ServerResponse } from 'node:http';
    globalThis.fetch = () => assert.fail('Unexpected outbound request');
    const { default: handler } = await import('./api/[route].js');
    for (const route of ['access', 'chart-history', 'metric-inputs', 'monitor']) {
      const req = { method: 'GET', url: '/api/' + route, headers: {} };
      const res = new ServerResponse(req);
      await handler(req, res);
      assert.equal(res.statusCode, 401, req.url + ' should reject anonymous requests');
      assert.ok(res.writableEnded, req.url + ' did not finish');
    }
  `;
  const ref = 'fbslneizynkxartimtdw'; // Public project ref required by the production configuration.
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', probe], {
    cwd: dir, encoding: 'utf8', timeout: 15_000,
    env: {
      SystemRoot: process.env.SystemRoot, NODE_ENV: 'production',
      VERCEL: '1', VERCEL_ENV: 'production', EAGLE_ACCESS_ENV: 'production',
      VITE_EAGLE_SUPABASE_URL: 'https://' + ref + '.supabase.co',
      VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
      EAGLE_DATABASE_URL: 'postgresql://eagle_api:fixture@db.' + ref + '.supabase.co/postgres',
    },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, 'Check vercel.json includeFiles and the API entry point.\n' + result.stderr);
});
