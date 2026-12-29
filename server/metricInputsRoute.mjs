import { open, opendir, readFile } from 'node:fs/promises';
import { sourceHeader } from './metricHealth.mjs';
import { resolve } from 'node:path';

const TICKER = /^[A-Z0-9.-]{1,12}$/;
const limit = 2_000_000;
const directoryTtl = 5 * 60_000;
const directoryLimit = 5_000;
// The four GICS levels, then the index flags. Group and sub-industry have no provider
// field: they arrive through `supplied`, which the importer keeps across refreshes.
const levels = ['sector', 'industryGroup', 'industry', 'subIndustry'];
const classifications = [
  ['sector', 'LAB-20', 'Sector'], ['industryGroup', 'LAB-29', 'Group'],
  ['industry', 'LAB-21', 'Industry'], ['subIndustry', 'LAB-30', 'Sub-Industry'],
  ['sp500', 'LAB-10009', 'S&P 500'], ['nasdaq100', 'LAB-10010', 'Nasdaq 100'],
  ['dowJones', 'LAB-20019', 'Dow Jones'], ['russell2000', 'LAB-20020', 'Russell 2000'],
];

// Keep only explicit classifications. An absent flag is not a negative answer.
function classify({ profile, supplied }) {
  const row = {};
  for (const [field, id, name] of classifications) {
    const value = supplied?.[id] ?? profile?.[field] ?? profile?.[name];
    if (levels.includes(field)) {
      if (typeof value === 'string' && value.trim() && value.length <= 128) row[field] = value.trim();
    } else if (typeof value === 'boolean' || value === 0 || value === 1) row[field] = Number(value);
  }
  return row;
}

async function readDirectory(root) {
  const rows = Object.create(null);
  let count = 0;
  const batch = [];
  async function add(symbol) {
    try {
      const file = await open(resolve(root, symbol + '.json'), 'r');
      try {
        // Check the open descriptor before allocating. The importer replaces files atomically.
        if ((await file.stat()).size > limit) return;
        const data = JSON.parse(await file.readFile('utf8'));
        if (data.symbol !== symbol) return;
        const row = classify(data);
        if (Object.keys(row).length) rows[symbol] = row;
      } finally { await file.close(); }
    } catch { /* A missing or malformed file leaves this ticker unclassified. */ }
  }
  for await (const entry of await opendir(root)) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const symbol = entry.name.slice(0, -5);
    if (!TICKER.test(symbol) || !/[A-Z0-9]/.test(symbol)) continue;
    batch.push(add(symbol));
    if (batch.length === 4) await Promise.all(batch.splice(0));
    if (++count === directoryLimit) break;
  }
  await Promise.all(batch);
  return rows;
}

/** Publishes generated per-symbol snapshots. Provider keys are used only by the importer. */
export function createMetricInputsRoute(directory = process.env.EAGLE_METRICS_SNAPSHOT_DIR) {
  const root = directory ? resolve(directory) : undefined;
  let universe, until = 0;
  return async (req, res) => {
    const reply = (status, data, headers) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...headers,
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    if (params.has('universe')) {
      if (params.get('universe') !== '1' || params.size !== 1) return reply(400, { error: 'Invalid universe' });
      const directoryReply = rows => reply(200, rows, {
        'X-Eagle-History-TTL': String(root ? Math.max(0, until - Date.now()) : directoryTtl),
      });
      if (!root) return directoryReply({});
      if (!universe || Date.now() >= until) {
        until = Infinity;
        universe = readDirectory(root).finally(() => { until = Date.now() + directoryTtl; });
      }
      try { return directoryReply(await universe); }
      catch (error) {
        return error.code === 'ENOENT' ? directoryReply({}) : reply(502, { error: 'Snapshot directory unavailable' });
      }
    }
    const symbol = params.get('symbol');
    if (!symbol || !TICKER.test(symbol) || !/[A-Z0-9]/.test(symbol)) return reply(400, { error: 'Invalid symbol' });
    if (!root) return reply(200, {});
    try {
      // The importer rejects path components in symbols and writes files atomically.
      const file = await readFile(resolve(root, symbol + '.json'));
      if (file.length > limit) return reply(502, { error: 'Snapshot too large' });
      const data = JSON.parse(file);
      if (data.symbol !== symbol) return reply(502, { error: 'Invalid snapshot' });
      const tags = sourceHeader(data);
      if (tags) res.setHeader('X-Eagle-Metric-Sources',tags);
      const { profile, quarter, annual, estimates, guidance, earnings, dividends, ownership, shortInterest, supplied, benchmark,
        historyFromListing, optionMoves } = data;
      return reply(200, { profile, quarter, annual, estimates, guidance, earnings, dividends, ownership, shortInterest, supplied, benchmark,
        historyFromListing, optionMoves });
    } catch (error) {
      return error.code === 'ENOENT' ? reply(200, {}) : reply(502, { error: 'Snapshot unavailable' });
    }
  };
}
