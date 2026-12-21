import { createHistoryRoutes, serveHistoryRoute } from '../server/historyProxy.mjs';
import { createAccessGate } from '../server/access.mjs';

// The standalone demo is local only. A deployment missing its configuration
// must never silently expose the market routes.
const access = createAccessGate(process.env, { required: process.env.VERCEL === '1' });
const routes = createHistoryRoutes({
  base: process.env.EAGLE_HISTORY_REMOTE_URL,
  token: process.env.EAGLE_HISTORY_TOKEN,
  log: message => console.warn(message),
});

export default async function handleChartRequest(req, res) {
  const path = req.url?.split('?', 1)[0];
  const route = routes.get(path);
  if (!route && path !== '/api/access') return res.writeHead(404).end();
  // Vercel can append the [route] path segment to the API query.
  // Strip only one matching segment. Leave all client parameters for validation.
  const url = new URL(req.url, 'http://localhost');
  const segments = url.searchParams.getAll('route');
  if (segments.length === 1 && segments[0] === path.slice('/api/'.length)) {
    url.searchParams.delete('route');
    req.url = path + url.search;
  }
  if (path === '/api/access') return access.handle(req, res);
  if (await access.allowData(req, res)) return serveHistoryRoute(route, req, res);
}
