import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { matchesGlob, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('Vercel ships every TypeScript dependency required to start the API', async () => {
  const root = new URL('../', import.meta.url);
  const config = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
  const files = config.functions['api/*.js'].includeFiles;
  assert.ok(files.length <= 256, 'Vercel includeFiles limit');
  const required = new Set(['server/researchSnapshots.json']);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (result.url.startsWith(root.href) && result.url.endsWith('.ts')) {
        required.add(relative(fileURLToPath(root), fileURLToPath(result.url)).split(sep).join('/'));
      }
      return result;
    },
  });
  try {
    await import('../api/[route].js');
  } finally {
    hooks.deregister();
  }
  assert.ok(required.has('src/chart/historyUniverse.ts'));
  assert.deepEqual([...required].filter(path => !matchesGlob(path, files)), []);
});
