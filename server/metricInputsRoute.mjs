import { validCut, readInputs, researchBatch } from './engine/research/revisions.mjs';
import { resolve } from 'node:path';

const TICKER = /^[A-Z0-9.-]{1,12}$/;


/** Publishes generated per-symbol snapshots. Provider keys are used only by the importer. */
export function createMetricInputsRoute(directory = process.env.EAGLE_METRICS_SNAPSHOT_DIR) {
  const root = directory ? resolve(directory) : undefined;
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const symbol = params.get('symbol');
    const cut = params.get('asOf');
    if (cut !== null && !validCut(cut)) return reply(400, { error: 'Invalid cutoff' });
    if (params.has('symbols')) {
      const members = researchBatch(params);
      if (!members) return reply(400, {});
      const rows = {};
      let bytes = 0;
      for (const ticker of members) {
        try {
          const value = root ? await readInputs(root, ticker, cut) : {};
          bytes += Buffer.byteLength(JSON.stringify(value));
          if (bytes > 3_900_000) return reply(413, {});
          rows[ticker] = value;
        } catch (e) { rows[ticker] = e.code === 'ENOENT' ? {} : null; }
      }
      return reply(200, { asOf: cut, rows });
    }
    if (!symbol || !TICKER.test(symbol) || !/[A-Z0-9]/.test(symbol)) return reply(400, { error: 'Invalid symbol' });
    if (!root) return reply(200, {});
    try {
      return reply(200, await readInputs(root, symbol, cut));
    } catch (error) {
      return error.code === 'ENOENT' ? reply(200, {}) : reply(502, { error: 'Snapshot unavailable' });
    }
  };
}
