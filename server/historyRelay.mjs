// Per proxy instance, after access.allowData. Only closed-session market bars
// shared by the service itself, never identities, entitlements, live bars or ranges.
import { HISTORY_INITIAL_BARS, isIntradayBase } from '../src/chart/historyUniverse.ts';

const MAX_HEAD_BARS = 5000; // MAX_RANGE_BARS of the service.
const HEAD_BARS_PARAMS = 'headBars,interval,symbol';
const MAX_HOLD_MS = 90_000;

/**
 * The size of a larger intraday head (?headBars=), checked alike by the proxy and the service: undefined when not
 * asked, null when invalid. Only one series' head takes it, above its default size.
 */
export function headBarsQuery(params) {
  if (!params.has('headBars')) return undefined;
  const value = params.get('headBars');
  const interval = params.get('interval');
  const bars = Number(value);
  // Exactly these parameters, once each.
  if ([...params.keys()].sort().join() !== HEAD_BARS_PARAMS || !/^[1-9]\d{0,3}$/.test(value) || !isIntradayBase(interval) ||
      bars <= HISTORY_INITIAL_BARS[interval] || bars > MAX_HEAD_BARS) return null;
  return bars;
}

export function createHistoryRelay({ now = Date.now, limit = 12 * 1024 * 1024 } = {}) {
  const entries = new Map();
  // The newest adjustment seen per series, kept for as long as any older answer could still be held.
  const newest = new Map();
  let bytes = 0;
  function remove(key) {
    const old = entries.get(key);
    if (old) { bytes -= old.size; entries.delete(key); }
  }
  return {
    read(key) {
      const row = entries.get(key);
      if (!row) return;
      const at = now();
      if (at < row.start || at >= row.until) { remove(key); return; }
      entries.delete(key);
      entries.set(key, row);
      return {
        body: row.body,
        headers: { ...row.headers, 'X-Eagle-History-TTL': String(row.expires - at) },
      };
    },
    save(key, params, headers, body, start) {
      const value = name => headers.get('X-Eagle-History-' + name);
      let data;
      try { data = JSON.parse(body); } catch { return; }
      if (data?.symbol !== params.get('symbol') || data.interval !== params.get('interval')) return;
      const revision = data.revision ?? 0;
      if (!Number.isSafeInteger(revision) || revision < 0) return;
      // The plain and sized heads of a series never outlive a newer adjustment seen on either of them, also on an answer
      // that is not held itself.
      const series = data.symbol + '|' + data.interval;
      const at = now();
      const seen = newest.get(series);
      if (seen && at < seen.until && seen.revision > revision) return;
      newest.delete(series);
      newest.set(series, { revision, until: at + MAX_HOLD_MS });
      if (newest.size > 1024) newest.delete(newest.keys().next().value);
      for (const [other, row] of entries) {
        if (at >= row.until || row.series === series && row.revision < revision) remove(other);
      }
      const ttl = Number(value('TTL'));
      const until = start + Math.min(ttl - 1000, MAX_HOLD_MS);
      if (!Number.isSafeInteger(ttl) || ttl <= 1000 || until <= at || at < start ||
          !['hit', 'miss', 'joined'].includes(value('Cache')) || value('Complete') !== 'true' ||
          value('Symbol') !== params.get('symbol') || value('Interval') !== params.get('interval') ||
          !value('Session') || !(Number(value('Bars')) > 0)) return;
      const size = Buffer.byteLength(body);
      if (!size || size > Math.min(524288, limit)) return;
      if (!data.complete || data.session !== value('Session') || !Array.isArray(data.bars) ||
          data.bars.length !== Number(value('Bars'))) return;
      // A sized answer is held only when it covers its size or the whole history: not a partial one, nor the smaller head
      // of a fallback or of a service that ignores headBars.
      if (params.has('headBars') && !(data.bars.length >= Number(params.get('headBars'))) && data.reachedStart !== true) return;
      const saved = { 'X-Eagle-History-Cache': 'hit', 'X-Eagle-Alpaca-Pages': '0' };
      for (const name of ['Session', 'Complete', 'Symbol', 'Interval', 'Bars', 'Attempts']) {
        if (value(name) !== null) saved['X-Eagle-History-' + name] = value(name);
      }
      remove(key);
      while (entries.size && (bytes + size > limit || entries.size >= 128)) remove(entries.keys().next().value);
      entries.set(key, { body, headers: saved, size, start, until, expires: start + ttl, series, revision });
      bytes += size;
    },
  };
}
