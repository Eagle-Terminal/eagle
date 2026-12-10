import { defineConfig } from 'vite';
import { createHistoryPilot } from './server/historyPilot.mjs';
import { historyLiveResponse, historyResponse } from './server/historyRoute.mjs';
import { createHistoryProxy } from './server/historyProxy.mjs';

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

// Remote mode: the dev server forwards /api/chart-history to the history-pilot service and adds the token itself.
function chartHistoryRemote(base, token) {
  let logger;
  // Created with the config, so a missing token or an invalid address stops the server from starting.
  const proxy = createHistoryProxy({ base, token, log: message => logger?.warn(message) });
  const liveProxy = createHistoryProxy({ base, token, log: message => logger?.warn(message), live: true });
  const noticeProxy = createHistoryProxy({ base, token, log: message => logger?.warn(message), notice: true });
  return {
    name: 'eagle-remote-chart-history',
    configureServer(server) {
      logger = server.config.logger;
      server.middlewares.use('/api/chart-history', proxy);
      server.middlewares.use('/api/chart-live', liveProxy);
      server.middlewares.use('/api/chart-notice', noticeProxy);
      server.config.logger.info('Chart history: forwarding /api/chart-history to ' + new URL(base).origin);
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  const enabled = command === 'serve' && !isPreview && process.env.EAGLE_HISTORY_PILOT === '1';
  // EAGLE_HISTORY_REMOTE_URL selects the remote mode explicitly; without it the pilot calls Alpaca locally.
  const remote = enabled ? process.env.EAGLE_HISTORY_REMOTE_URL : undefined;
  let plugin;
  if (remote) {
    plugin = chartHistoryRemote(remote, process.env.EAGLE_HISTORY_TOKEN);
  } else if (enabled) {
    const key = process.env.ALPACA_API_KEY_ID;
    const secret = process.env.ALPACA_API_SECRET;
    if (!key || !secret) throw new Error('The chart pilot requires Alpaca credentials in the server environment');
    plugin = chartHistoryPilot({ 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret });
  }
  return {
    define: { 'import.meta.env.EAGLE_HISTORY_PILOT': JSON.stringify(enabled) },
    plugins: plugin ? [plugin] : [],
  };
});
