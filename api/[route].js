import { createHistoryRoutes, serveHistoryRoute } from '../server/historyProxy.mjs';

const routes = createHistoryRoutes({
  base: process.env.EAGLE_HISTORY_REMOTE_URL,
  token: process.env.EAGLE_HISTORY_TOKEN,
  log: message => console.warn(message),
});

export default function handleChartRequest(req, res) {
  const path = req.url?.split('?', 1)[0];
  const route = routes.get(path);
  if (!route) return res.writeHead(404).end();
  // Vercel can append the [route] path segment to the API query.
  // Strip only one matching segment. Leave all client parameters for validation.
  const url = new URL(req.url, 'http://localhost');
  const segments = url.searchParams.getAll('route');
  if (segments.length === 1 && segments[0] === path.slice('/api/'.length)) {
    url.searchParams.delete('route');
    req.url = path + url.search;
  }
  return serveHistoryRoute(route, req, res);
}
