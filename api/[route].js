import { createHistoryRoutes, serveHistoryRoute } from '../server/historyProxy.mjs';

const routes = createHistoryRoutes({
  base: process.env.EAGLE_HISTORY_REMOTE_URL,
  token: process.env.EAGLE_HISTORY_TOKEN,
  log: message => console.warn(message),
});

export default function handleChartRequest(req, res) {
  const route = routes.get(req.url?.split('?', 1)[0]);
  if (!route) return res.writeHead(404).end();
  return serveHistoryRoute(route, req, res);
}
