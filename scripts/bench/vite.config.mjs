import { fileURLToPath } from 'node:url';
import { dependencyConfig } from '../../vite.config.mjs';

const path = relative => fileURLToPath(new URL(relative, import.meta.url));
export default {
  root: path('.'), publicDir: path('../../public'), envDir: false, envPrefix: [],
  // Kept to benchmark older commits, which only draw the history chart with this flag.
  define: { 'import.meta.env.EAGLE_HISTORY_PILOT': 'true' },
  worker: { format: 'es' }, ...dependencyConfig,
  build: { minify: process.env.NOMINIFY ? false : undefined, outDir: path('../../artifacts/bench'), emptyOutDir: true, reportCompressedSize: false },
};
