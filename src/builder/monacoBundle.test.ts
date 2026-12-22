import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { build, optimizeDeps, resolveConfig } from 'vite';
import { dependencyConfig } from '../../vite.config.mjs';
import pkg from '../../package.json' with { type: 'json' };

const isolated = { configFile: false, envDir: false, envPrefix: [], logLevel: 'error', ...dependencyConfig } as const;

function assertSanitizer(code: string) {
  assert.ok(code.includes(pkg.dependencies.dompurify));
  assert.ok(!code.includes('3.4.17'));
}

test('the compiled Monaco editor uses the installed DOMPurify instead of its embedded copy', async () => {
  const result = await build({
    ...isolated, worker: { format: 'es' },
    build: { write: false, lib: { entry: 'src/builder/sourceMonaco.ts', formats: ['es'] } },
  });
  const chunks = [result].flat().flatMap(output => output.output).filter(item => item.type === 'chunk');
  const modules = chunks.flatMap(chunk => chunk.moduleIds).map(id => id.replaceAll('\\', '/'));
  assert.ok(modules.some(id => id.includes('/node_modules/dompurify/dist/')));
  assert.ok(!modules.some(id => id.includes('/monaco-editor/') && id.includes('/dompurify/')));
  assertSanitizer(chunks.map(chunk => chunk.code).join('\n'));
});

test('the development pre-bundle also resolves the patched sanitizer', async t => {
  const parent = resolve('node_modules');
  const cacheDir = await mkdtemp(join(parent, '.monaco-test-'));
  t.after(async () => {
    assert.equal(dirname(cacheDir), parent);
    await rm(cacheDir, { recursive: true, force: true });
  });
  const config = await resolveConfig({
    ...isolated, cacheDir,
    optimizeDeps: {
      ...dependencyConfig.optimizeDeps, noDiscovery: true, entries: ['src/builder/sourceMonaco.ts'],
      include: ['monaco-editor/editor', 'monaco-editor/features/find/register', 'monaco-editor/features/hover/register'],
    },
  }, 'serve');
  await optimizeDeps(config, true);
  const files = await readdir(cacheDir, { recursive: true });
  const chunks = await Promise.all(files.filter(file => file.endsWith('.js')).map(file => readFile(join(cacheDir, file), 'utf8')));
  assertSanitizer(chunks.join('\n'));
});
