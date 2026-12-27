// node scripts/chart-bench/build.mjs [git-ref]: a production build of the benchmark page, from the working tree or, with
// a ref (origin/main), from that commit's src. Output under node_modules/.chart-bench, which git ignores.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
const cache = join(repo, 'node_modules/.chart-bench');

export async function buildBench(ref, { readable = false } = {}) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  const name = ref ? git('rev-parse', '--short', ref) : 'work';
  let root = repo;
  if (ref) {
    // Dependencies resolve upwards to this worktree's node_modules.
    root = join(cache, 'src-' + name);
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
    execFileSync('git', ['-C', repo, 'archive', '--format=tar', '-o', join(cache, name + '.tar'), ref, 'src', 'public', 'package.json', 'tsconfig.json']);
    execFileSync('tar', ['-xf', name + '.tar', '-C', 'src-' + name], { cwd: cache });
    cpSync(join(repo, 'scripts/chart-bench'), join(root, 'scripts/chart-bench'), { recursive: true });
  }
  const outDir = join(cache, 'dist-' + name + (readable ? '-readable' : ''));
  await build({
    root, configFile: false, logLevel: 'warn', envDir: false, publicDir: join(root, 'public'),
    // EAGLE_HISTORY_PILOT is for older refs, which only draw the history chart with it.
    define: { 'import.meta.env.EAGLE_HISTORY_PILOT': 'true', 'import.meta.env.EAGLE_ACCESS_ENV': '"local"' },
    worker: { format: 'es' }, resolve: { alias: { './dompurify/dompurify.js': 'dompurify' } },
    build: { outDir, emptyOutDir: true, minify: !readable, target: 'esnext', chunkSizeWarningLimit: 1e5, rolldownOptions: { input: join(root, 'scripts/chart-bench/index.html') } },
  });
  return { name, outDir };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await buildBench(process.argv[2])).outDir);
