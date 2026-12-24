import { createHistoryRoutes, serveHistoryRoute } from '../server/historyProxy.mjs';
import { createAccessGate } from '../server/access.mjs';

const routes = createHistoryRoutes({
  base: process.env.EAGLE_HISTORY_REMOTE_URL,
  token: process.env.EAGLE_HISTORY_TOKEN,
  log: message => console.warn(message),
});

// A deployed handler always requires identity, even with no system variables.
export default createApiHandler(createAccessGate(process.env, { required: true }));

export function createApiHandler(access) {
  return (req, res) => handleChartRequest(req, res, access);
}

async function handleChartRequest(req, res, access) {
  const path = req.url?.split('?', 1)[0];
  const route = routes.get(path);
  if (!route && path !== '/api/access' && path !== '/api/monitor') return res.writeHead(404).end();
  // Vercel can append the [route] path segment to the API query.
  // Strip only one matching segment. Leave all client parameters for validation.
  const url = new URL(req.url, 'http://localhost');
  const segments = url.searchParams.getAll('route');
  if (segments.length === 1 && segments[0] === path.slice('/api/'.length)) {
    url.searchParams.delete('route');
    req.url = path + url.search;
  }
  if (path === '/api/access') return access.handle(req, res);
  if (path === '/api/monitor') return access.monitor(req, res);
  if (await access.allowData(req, res)) return serveHistoryRoute(route, req, res);
}
