import { fileURLToPath } from 'node:url';
import { dependencyConfig } from '../../vite.config.mjs';

const path = relative => fileURLToPath(new URL(relative, import.meta.url));
export default {
  root: path('.'), publicDir: path('../../public'), envDir: false, envPrefix: [],
  define: { 'import.meta.env.EAGLE_HISTORY_PILOT': 'true' },
  worker: { format: 'es' }, ...dependencyConfig,
  build: { minify: process.env.NOMINIFY ? false : undefined, outDir: path('../../artifacts/bench'), emptyOutDir: true, reportCompressedSize: false },
};
