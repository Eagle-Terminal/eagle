import { validCut, readInputs, researchBatch } from './engine/research/revisions.mjs';
import { resolve } from 'node:path';
import { historySymbolFor, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { collectSecStatements } from './secMetricStatements.mjs';
import { collectNasdaqStatements } from './nasdaqStatements.mjs';

const TICKER = /^[A-Z0-9.-]{1,12}$/;


// A single bounded queue per service shares the issuer index and repeated live requests.
function latestFilings(userAgent, fetch) {
  const cache = new Map(), pending = new Map();
  let index, expires = 0, cooldown, queue = Promise.resolve();
  let nextCall = 0;
  const paced = async (url, init) => {
    if (Date.now() < nextCall) await new Promise(resolve => setTimeout(resolve, nextCall - Date.now()));
    nextCall = Date.now() + 250;
    return fetch(url, init);
  };
  return async symbol => {
    const listed = historySymbolFor(symbol);
    if (!userAgent || !listed || isCryptoSymbol(listed)) return {};
    const ticker = listed.replaceAll('.', '-');
    const cached = cache.get(ticker);
    if (cached?.until > Date.now()) return cached.data;
    if (pending.has(ticker)) return pending.get(ticker);
    if (pending.size >= 6) throw new Error('SEC queue busy');
    const task = queue.then(async () => {
      let data;
      try {
        if (cooldown?.until > Date.now()) throw cooldown.error;
        const fresh = expires <= Date.now();
        const result = await collectSecStatements(ticker, fresh ? undefined : index, { userAgent, fetch: paced });
        if (fresh) { index = result.index; expires = Date.now() + 86_400_000; }
        data = result.snapshot;
      } catch (error) {
        if (![403, 429].includes(error.status)) throw error;
        if (!cooldown || cooldown.until <= Date.now()) cooldown = { until: Date.now() + 600_000, error };
        const snapshot = await collectNasdaqStatements(listed, fetch);
        if (!snapshot) throw error;
        data = { ...snapshot, source: 'Nasdaq', fallback: { dataset: error.dataset, status: error.status } };
      }
      if (cache.size >= 128 && !cache.has(ticker)) cache.delete(cache.keys().next().value);
      cache.set(ticker, { until: Date.now() + 3_600_000, data });
      return data;
    }).finally(() => pending.delete(ticker));
    pending.set(ticker, task);
    queue = task.catch(() => {});
    return task;
  };
}

/** Historical cuts and batches are served exclusively from persisted observations. */
export function createMetricInputsRoute(directory = process.env.EAGLE_METRICS_SNAPSHOT_DIR,
  { userAgent = process.env.SEC_EDGAR_USER_AGENT, fetch = globalThis.fetch } = {}) {
  const root = directory ? resolve(directory) : undefined;
  const latest = latestFilings(userAgent?.trim(), fetch);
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
    if (root) try {
      return reply(200, await readInputs(root, symbol, cut));
    } catch (error) {
      if (error.code !== 'ENOENT') return reply(502, { error: 'Snapshot unavailable' });
    }
    if (cut) return reply(200, {});
    try { return reply(200, await latest(symbol)); }
    catch (error) { return reply(502, { error: 'SEC filings unavailable', dataset: error.dataset, status: error.status }); }
  };
}
