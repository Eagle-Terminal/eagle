import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const TICKER = /^[A-Z0-9.-]{1,12}$/;
const limit = 2_000_000;

/** Publishes generated per-symbol snapshots. Provider keys are used only by the importer. */
export function createMetricInputsRoute(directory = process.env.EAGLE_METRICS_SNAPSHOT_DIR) {
  const root = directory ? resolve(directory) : undefined;
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const symbol = new URL(req.url ?? '/', 'http://localhost').searchParams.get('symbol');
    if (!symbol || !TICKER.test(symbol) || !/[A-Z0-9]/.test(symbol)) return reply(400, { error: 'Invalid symbol' });
    if (!root) return reply(200, {});
    try {
      // The importer rejects path components in symbols and writes files atomically.
      const file = await readFile(resolve(root, symbol + '.json'));
      if (file.length > limit) return reply(502, { error: 'Snapshot too large' });
      const data = JSON.parse(file);
      if (data.symbol !== symbol) return reply(502, { error: 'Invalid snapshot' });
      const { profile, quarter, annual, estimates, guidance, earnings, dividends, ownership, shortInterest, supplied, benchmark,
        historyFromListing, optionMoves } = data;
      return reply(200, { profile, quarter, annual, estimates, guidance, earnings, dividends, ownership, shortInterest, supplied, benchmark,
        historyFromListing, optionMoves });
    } catch (error) {
      return error.code === 'ENOENT' ? reply(200, {}) : reply(502, { error: 'Snapshot unavailable' });
    }
  };
}
