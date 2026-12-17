import { createHash } from 'node:crypto';

const limit = 3_900_000;
const refused = { error: 'Private workspace unavailable' };
export function privateOwners(raw) {
  const keys = new Map();
  for (const [owner, digest] of Object.entries(JSON.parse(raw))) {
    if (!/^[\w-]{1,80}$/.test(owner) || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) || keys.has(digest))
      throw new Error('Invalid private owner configuration');
    keys.set(digest, owner);
  }
  if (!keys.size) throw new Error('No private owners configured');
  return keys;
}

export function createPrivateRoute({ store, keys, origin, token, fetcher = globalThis.fetch }) {
  return async (req, res) => {
    const reply = (code, data) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(data));
    if (!['GET','POST'].includes(req.method) || ['cross-site','same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, refused);
    const secret = req.headers['x-eagle-private'];
    if (typeof secret !== 'string' || !/^[a-zA-Z0-9_-]{32,128}$/.test(secret)) return reply(401, refused);
    const owner = keys?.get(createHash('sha256').update(secret).digest('hex'));
    if (store && !owner) return reply(401, refused);
    const after = new URL(req.url, 'http://localhost').searchParams.get('after');
    if (after !== null && (!/^\d{1,15}$/.test(after) || req.method !== 'GET')) return reply(400, refused);
    let bytes;
    if (req.method === 'POST') {
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415, refused);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += Buffer.byteLength(chunk);
        if (size > limit) return reply(413, refused);
        chunks.push(Buffer.from(chunk));
      }
      bytes = Buffer.concat(chunks);
      if (!bytes.length && req.body !== undefined) {
        bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
        if (bytes.length > limit) return reply(413, refused);
      }
    }
    if (!store) {
      if (!origin || !token) return reply(503, refused);
      try {
        const url = new URL('/api/private-workspace', origin);
        if (after !== null) url.searchParams.set('after', after);
        const remote = await fetcher(url, { method: req.method, headers: { Authorization: 'Bearer ' + token,
          'X-Eagle-Private': secret, 'Content-Type': 'application/json' }, body: bytes, signal: AbortSignal.timeout(20000), redirect: 'error' });
        return reply(remote.status, remote.ok ? await remote.json() : refused);
      } catch { return reply(502, refused); }
    }
    if (after !== null) return reply(200, { events: store.events(owner, Number(after)) });
    if (!bytes) return reply(200, store.read(owner));
    let input;
    try { input = JSON.parse(bytes.toString('utf8')); } catch { return reply(400, refused); }
    const result = store.save(owner, input?.rev, input?.workspace);
    return reply(result.status, result.status === 200 ? result : refused);
  };
}
