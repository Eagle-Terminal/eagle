import { defineConfig } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { ACCESS_MARKER, createAccessGate, validateAccessConfig } from './server/access.mjs';
import { createHistoryPilot } from './server/historyPilot.mjs';
import { historyLiveResponse, historyResponse } from './server/historyRoute.mjs';
import { createHistoryRoutes } from './server/historyProxy.mjs';
import { createMetricInputsRoute } from './server/metricInputsRoute.mjs';
import { createAssetNamesRoute } from './server/assetNamesRoute.mjs';
import { createCotRoute } from './server/cotRoute.mjs';
import { createNewsRoute } from './server/newsRoute.mjs';
import { createResearchRoute } from './server/researchRoute.mjs';
import { createMarketCloseRoute } from './server/marketCloseRoute.mjs';
import { createDexTradesRoute } from './server/dexTradesRoute.mjs';
import { createFmpResearchRoute } from './server/fmpResearchRoute.mjs';

// Local mode: the dev server runs the history service in process and calls Alpaca itself.
function chartHistoryPilot(headers) {
  let logger;
  // EAGLE_HISTORY_INITIAL_BARS (for example 1D=300) shortens the first answer, to test views it does not cover.
  const initialBars = Object.fromEntries((process.env.EAGLE_HISTORY_INITIAL_BARS ?? '').split(',').filter(Boolean).map(item => {
    const [interval, bars] = item.split('=');
    if (!['1D', '1h', '1m', '5m', '30m'].includes(interval) || !/^\d+$/.test(bars) || +bars < 1 || +bars > 10_000) throw new Error('Invalid EAGLE_HISTORY_INITIAL_BARS');
    return [interval, Number(bars)];
  }));
  const pilot = createHistoryPilot({ headers, initialBars, log: message => logger?.warn(message) });
  return {
    name: 'eagle-local-chart-history',
    configureServer(server) {
      logger = server.config.logger;
      server.middlewares.use('/api/metric-inputs', createMetricInputsRoute());
      server.middlewares.use('/api/asset-names', createAssetNamesRoute());
      server.middlewares.use('/api/cot', createCotRoute());
      server.middlewares.use('/api/news', createNewsRoute());
      server.middlewares.use('/api/research', createResearchRoute());
      server.middlewares.use('/api/market-close', createMarketCloseRoute());
      server.middlewares.use('/api/dex-trades', createDexTradesRoute());
      server.middlewares.use('/api/fmp-research', createFmpResearchRoute());
      for (const [path, respond] of [['/api/chart-history', historyResponse], ['/api/chart-live', historyLiveResponse]]) {
        server.middlewares.use(path, async (req, res) => {
          const reply = (code, body, headers = {}) => {
            for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
            res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(body);
          };
          if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
            return reply(403, '{"error":"Request refused"}');
          }
          const { status, body, headers } = await respond(pilot, new URL(req.url, 'http://localhost').searchParams);
          reply(status, body, headers);
        });
      }
      // Without the service's SQLite the local mode keeps no notices: they are accepted and dropped.
      server.middlewares.use('/api/chart-notice', (req, res) => {
        res.writeHead(req.method === 'POST' ? 204 : 403, { 'Cache-Control': 'no-store' });
        res.end();
      });
    },
  };
}

// Same-origin proxy in Vite development and preview; the built site uses server/web.mjs.
function chartHistoryRemote(base, token) {
  let logger;
  const routes = createHistoryRoutes({ base, token, log: message => logger?.warn(message) });
  function mount(server) {
    logger = server.config.logger;
    for (const [path, middleware] of routes) server.middlewares.use(path, middleware);
  }
  return { name: 'eagle-remote-chart-history', configureServer: mount, configurePreviewServer: mount };
}

function accessRoutes(env) {
  function mount(server) {
    if (env.EAGLE_ACCESS_ENV === 'local' && ![undefined, false, 'localhost', '127.0.0.1', '::1'].includes(server.config.server.host)) {
      throw new Error('Local Eagle development requires a loopback host');
    }
    // Keep service credentials inside the server middleware, outside Vite's environment and client defines.
    const access = createAccessGate({ ...env, EAGLE_HISTORY_REMOTE_URL: process.env.EAGLE_HISTORY_REMOTE_URL,
      EAGLE_HISTORY_TOKEN: process.env.EAGLE_HISTORY_TOKEN });
    server.httpServer?.once('close', () => access.close());
    server.middlewares.use('/api', async (req, res, next) => {
      if (req.url?.split('?', 1)[0] === '/access') return access.handle(req, res);
      if (req.url?.split('?', 1)[0] === '/monitor') {
        return access.monitor ? access.monitor(req,res) : res.writeHead(403).end();
      }
      if (await access.allowData(req, res)) next();
    });
  }
  return { name: 'eagle-access', configureServer: mount, configurePreviewServer: mount };
}

// Monaco 0.58 embeds a separate copy that npm overrides cannot replace.
// The development pre-bundler resolves relative imports independently of Vite.
const editorAlias = { './dompurify/dompurify.js': 'dompurify' };
export const dependencyConfig = {
  resolve: { alias: editorAlias },
  optimizeDeps: {
    include: ['sucrase', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'],
    rolldownOptions: { resolve: { alias: editorAlias } },
  },
};

// Vite's environment diagnostics can print both parsed files and resolved
// values. Keep both inputs out of its loader, including server-side .env.local.
// Node parses values literally, without interpolating secrets into public keys.
function readAccessEnv(mode) {
  const env = {};
  function merge(source) {
    for (const key of Object.keys(source)) {
      if (/^(VITE_EAGLE_|EAGLE_DATABASE_|EAGLE_ACCESS_ENV$|EAGLE_MONITOR_ENABLED$|EAGLE_ACCESS_PREVIEW_ONLY$|EAGLE_STAGING_PROJECT_REF$|VERCEL(?:_ENV|_TARGET_ENV)?$|NODE_ENV$)/.test(key)) {
        env[key] = source[key];
      }
    }
  }
  for (const file of ['.env', '.env.local', '.env.' + mode, '.env.' + mode + '.local']) {
    if (existsSync(file)) merge(parseEnv(readFileSync(file, 'utf8')));
  }
  merge(process.env);
  return env;
}

export default defineConfig(({ command, isPreview, mode }) => {
  const env = readAccessEnv(mode);
  if (!validateAccessConfig(env)) {
    if (command !== 'serve' || isPreview || mode !== 'development') throw new Error('Eagle access is required');
    env.EAGLE_ACCESS_ENV = 'local';
  }
  // A real-data chart is the only mode in every served or built version of Eagle.
  const define = { 'import.meta.env.EAGLE_HISTORY_PILOT': 'true' };
  for (const key of ['VITE_EAGLE_SUPABASE_URL', 'VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY', 'EAGLE_ACCESS_ENV', 'EAGLE_STAGING_PROJECT_REF']) {
    if (env[key] !== undefined) define['import.meta.env.' + key] = JSON.stringify(env[key]);
  }
  const config = {
    envDir: false, envPrefix: [],
    define, worker: { format: 'es' },
    ...dependencyConfig,
  };
  if (command === 'build') {
    // The standalone Node server may run without Vite's .env files. Do not
    // silently downgrade a protected bundle when runtime variables are absent.
    config.plugins = [{
      name: 'eagle-access-required',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: ACCESS_MARKER, source: 'required' });
      },
    }];
    return config;
  }

  const remote = process.env.EAGLE_HISTORY_REMOTE_URL;
  if (!remote && !isPreview && process.env.EAGLE_HISTORY_PILOT === '1') {
    const key = process.env.ALPACA_API_KEY_ID;
    const secret = process.env.ALPACA_API_SECRET;
    if (!key || !secret) throw new Error('The local chart history requires Alpaca credentials in the server environment');
    return { ...config, plugins: [accessRoutes(env), chartHistoryPilot({ 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret })] };
  }
  return { ...config, plugins: [accessRoutes(env), chartHistoryRemote(remote, process.env.EAGLE_HISTORY_TOKEN)] };
});
