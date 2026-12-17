import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validDepthBook } from '../../../src/dashboard/liquidityDepth.ts';
import { WHALE_TIERS } from '../../../src/dashboard/whaleFlow.ts';
import { networks } from '../../dexTradesRoute.mjs';
import { readDepth, readTransfers } from './publicChain.mjs';

export function normalizeChain(input, token, kind, tier, now) {
  const { network, source, pool } = input;
  if (input.token !== token || input.kind !== kind || ![network, source].every(s => typeof s === 'string' && s.trim() && s.length <= 120))
    throw new Error('Invalid identity');
  if (kind === 'depth') {
    const { book } = input;
    if (!validDepthBook(book) || book.token !== token || !book.steps.length || typeof pool !== 'string' || !pool || pool.length > 120 ||
        Date.parse(book.at) > now || new Set(book.steps.map(s => s.bps)).size !== book.steps.length) throw new Error('Invalid depth');
    return { kind, token, network, pool, source, book, end: book.at, stale: now - Date.parse(book.at) > 300_000 };
  }
  const threshold = WHALE_TIERS.find(t => t.id === tier)?.over;
  if (!threshold || !Array.isArray(input.events) || input.events.length > 50000) throw new Error('Invalid transfers');
  const unique = new Map(), hours = new Map();
  let start = Infinity, end = -Infinity;
  for (const { id, at, usd, direction } of input.events) {
    const t = Date.parse(at);
    if (typeof id !== 'string' || !id || id.length > 200 || !Number.isFinite(t) || t > now || !Number.isFinite(usd) || usd <= 0 ||
        !['toExchange', 'fromExchange', 'between'].includes(direction)) throw new Error('Invalid transfer');
    const key = JSON.stringify([t, usd, direction]);
    if (unique.has(id) && unique.get(id) !== key) throw new Error('Conflicting transfer');
    if (unique.has(id)) continue;
    unique.set(id, key);
    start = Math.min(start, t); end = Math.max(end, t);
    if (usd < threshold) continue;
    const hour = new Date(Math.floor(t / 3600000) * 3600000).toISOString();
    const row = hours.get(hour) ?? { at: hour, count: 0, toExchange: 0, fromExchange: 0, between: 0 };
    row.count++; row[direction] += usd; hours.set(hour, row);
  }
  if (hours.size > 4000) throw new Error('Window too large');
  return { kind, token, network, source, tier, start: unique.size ? new Date(start).toISOString() : undefined,
    end: unique.size ? new Date(end).toISOString() : undefined, stale: now - end > 3600000,
    transfers: [...hours.values()].sort((a, b) => a.at.localeCompare(b.at)) };
}

export function createChainRoute(root = process.env.EAGLE_CHAIN_DIR, now = Date.now, fetch = globalThis.fetch) {
  const pending = new Map(), cache = new Map();
  return async (req, res) => {
    const reply = (code, body) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }).end(JSON.stringify(body));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const q = new URL(req.url, 'http://localhost').searchParams;
    const kind = q.get('kind'), token = q.get('token'), tier = q.get('tier') ?? '100K';
    if (!['depth', 'transfers'].includes(kind) || !/^[A-Z0-9]{2,10}$/.test(token) ||
        (kind === 'transfers' && !WHALE_TIERS.some(t => t.id === tier))) return reply(400, {});
    if (!root) {
      if (!networks.has(token) || (kind === 'transfers' && token === 'SOL')) return reply(503, { error: 'No public feed for this network' });
      const key = [token, kind, kind === 'transfers' ? tier : ''].join(':');
      const saved = cache.get(key);
      if (saved && saved.until > now()) return reply(200, saved.body);
      if (!pending.has(key)) {
        const request = kind === 'depth' ? readDepth(fetch, token, now) : readTransfers(fetch, token, tier);
        pending.set(key, request.then(input => {
          const body = normalizeChain(input, token, kind, tier, now());
          if (kind === 'transfers') body.sample = true;
          cache.set(key, { body, until: now() + (kind === 'depth' ? 60_000 : 180_000) });
          return body;
        }).finally(() => pending.delete(key)));
      }
      try { return reply(200, await pending.get(key)); }
      catch {
        return saved && now() - saved.until < 300_000 ? reply(200, { ...saved.body, stale: true })
          : reply(502, { error: 'Chain feed unavailable' });
      }
    }
    try {
      const file = await readFile(join(root, token + '.' + kind + '.json'));
      if (file.length > 8_000_000) return reply(413, {});
      return reply(200, normalizeChain(JSON.parse(file), token, kind, tier, now()));
    } catch (e) { return reply(e.code === 'ENOENT' ? 404 : 502, { error: 'Chain feed unavailable' }); }
  };
}
