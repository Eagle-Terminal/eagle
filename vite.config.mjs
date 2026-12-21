import { defineConfig, loadEnv } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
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
            res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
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

function accessRoutes(env, isPreview) {
  function mount(server) {
    const required = isPreview && existsSync(resolve(server.config.root, server.config.build.outDir, ACCESS_MARKER));
    const access = createAccessGate(env, { required });
    server.httpServer?.once('close', () => access.close());
    server.middlewares.use('/api', async (req, res, next) => {
      if (req.url?.split('?', 1)[0] === '/access') return access.handle(req, res);
      if (await access.allowData(req, res)) next();
    });
  }
  return { name: 'eagle-access', configureServer: mount, configurePreviewServer: mount };
}

export default defineConfig(({ command, isPreview, mode }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_EAGLE_SUPABASE_', 'VITE_EAGLE_DATABASE_', 'EAGLE_DATABASE_']);
  const required = validateAccessConfig(env);
  if (!required && process.env.VERCEL === '1') throw new Error('Eagle access is required on Vercel');
  // A real-data chart is the only mode in every served or built version of Eagle.
  const define = { 'import.meta.env.EAGLE_HISTORY_PILOT': 'true' };
  const config = {
    define, worker: { format: 'es' },
    optimizeDeps: { include: ['sucrase', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'] },
  };
  if (command === 'build') {
    // The standalone Node server may run without Vite's .env files. Do not
    // silently downgrade a protected bundle when runtime variables are absent.
    if (required) config.plugins = [{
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
    return { ...config, plugins: [accessRoutes(env, isPreview), chartHistoryPilot({ 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret })] };
  }
  return { ...config, plugins: [accessRoutes(env, isPreview), chartHistoryRemote(remote, process.env.EAGLE_HISTORY_TOKEN)] };
});
