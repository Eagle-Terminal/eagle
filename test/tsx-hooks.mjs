import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { transformWithOxc } from 'vite';

// Vite replaces import.meta.env at build time. Under `node --test` a test may set the same flags on
// globalThis.__EAGLE_TEST_ENV__ before the modules load (test/historyPilotEnv.mjs); without it the flags stay unset.
const ENV = /import\.meta\.env\b/g;

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && new URL(url).pathname.endsWith('.css')) {
    return { format: 'module', source: 'export default {};', shortCircuit: true };
  }
  if (!url.startsWith('file:')) return nextLoad(url, context);
  const path = fileURLToPath(url);
  const tsx = path.endsWith('.tsx');
  if (!tsx && !path.endsWith('.ts')) return nextLoad(url, context);
  let source = await readFile(path, 'utf8');
  if (!tsx && !source.includes('import.meta.env')) return nextLoad(url, context);
  source = source.replace(ENV, '(globalThis.__EAGLE_TEST_ENV__ ?? import.meta.env ?? {})');
  const { code } = await transformWithOxc(source, path, tsx ? { jsx: { runtime: 'automatic' } } : {});
  return { format: 'module', source: code, shortCircuit: true };
}
