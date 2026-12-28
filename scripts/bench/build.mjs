// node scripts/bench/build.mjs [git-ref ...]: the bench page built from each commit's src with this folder's harness, so every
// version is measured by the same rule. Output: artifacts/bench-<commit>, or artifacts/bench for the working tree (no ref).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..'), artifacts = join(repo, 'artifacts');
const vite = (root, out) => execFileSync(process.execPath, [join(repo, 'node_modules/vite/bin/vite.js'), 'build', '-c', 'scripts/bench/vite.config.mjs', '--logLevel', 'error', '--outDir', out],
  { cwd: root, stdio: 'inherit' });
for (const ref of process.argv.length > 2 ? process.argv.slice(2) : [undefined]) {
  const out = join(artifacts, ref ? 'bench-' + ref : 'bench');
  if (!ref) { vite(repo, out); console.log(out); continue; }
  const name = 'src-' + ref, root = join(artifacts, name);
  mkdirSync(root, { recursive: true });
  // Dependencies resolve upwards to this worktree's node_modules: the lockfile is the same in every version compared.
  execFileSync('git', ['-C', repo, 'archive', '--format=tar', '-o', join(artifacts, name + '.tar'), ref, 'src', 'public', 'server', 'package.json', 'tsconfig.json', 'vite.config.mjs']);
  execFileSync('tar', ['-xf', name + '.tar', '-C', name], { cwd: artifacts });
  cpSync(join(repo, 'scripts/bench'), join(root, 'scripts/bench'), { recursive: true });
  vite(root, out);
  rmSync(root, { recursive: true, force: true });
  rmSync(join(artifacts, name + '.tar'));
  console.log(out);
}
