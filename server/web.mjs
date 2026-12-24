import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHistoryRoutes, serveHistoryRoute } from './historyProxy.mjs';
import { createAccessGate } from './access.mjs';

const BUILD_DIR = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export function createWebServer({
  distDir = BUILD_DIR, base, token, env = process.env,
  access = createAccessGate(env, { required: true }),
} = {}) {
  const routes = createHistoryRoutes({ base, token, log: message => console.warn(message) });
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const pathname = req.url?.split('?', 1)[0];
    if (pathname === '/api/access') return access.handle(req, res);
    if (pathname === '/api/monitor') return access.monitor(req,res);
    const api = routes.get(pathname);
    if (api) {
      if (await access.allowData(req, res)) return serveHistoryRoute(api, req, res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();

    const index = pathname === '/' || pathname === '/index.html' || pathname === '/admin/monitor';
    const file = index ? 'index.html' : /^\/assets\/[a-z\d][a-z\d._-]*$/i.test(pathname) ? pathname.slice(1) : '';
    const type = TYPES[extname(file)];
    if (!type) return res.writeHead(404).end();

    try {
      const body = await readFile(join(distDir, file));
      const immutable = !index && /-[\w-]{8}\.(css|js)$/.test(file);
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': body.length,
        'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Unable to serve built Eagle assets:', error.code);
      return res.writeHead(index ? 503 : 404).end();
    }
  });
  server.once('close', () => access.close());
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4173);
  const host = process.env.HOST ?? '127.0.0.1';
  await readFile(join(BUILD_DIR, 'index.html'));
  const server = createWebServer({
    base: process.env.EAGLE_HISTORY_REMOTE_URL,
    token: process.env.EAGLE_HISTORY_TOKEN,
  });
  server.listen(port, host, () => console.log('Eagle web listening on port ' + port));
}
