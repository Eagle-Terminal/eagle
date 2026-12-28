// node scripts/chart-bench/serve.mjs [--base=b7c3bd4] [--latency=120]
// Serves two builds of the terminal over synthetic data, to compare them by hand: the base and the working tree.
import { buildBench } from './build.mjs';
import { serveBench } from './server.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, value = true] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const base = String(args.base ?? 'b7c3bd4');
for (const ref of [base, undefined]) {
  const { outDir } = await buildBench(ref);
  const { url } = await serveBench(outDir, { latencyMs: Number(args.latency ?? 120) });
  console.log((ref ?? 'work').padEnd(12), url + '/?indicators=5');
}
