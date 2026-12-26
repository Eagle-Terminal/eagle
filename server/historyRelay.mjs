// Per proxy instance, after access.allowData. Only closed-session market bars
// shared by the service itself, never identities, entitlements, live bars or ranges.
export function createHistoryRelay({ now = Date.now, limit = 12 * 1024 * 1024 } = {}) {
  const entries = new Map();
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
      const ttl = Number(value('TTL'));
      const at = now();
      const until = start + Math.min(ttl - 1000, 90_000);
      if (!Number.isSafeInteger(ttl) || ttl <= 1000 || until <= at || at < start ||
          !['hit', 'miss', 'joined'].includes(value('Cache')) || value('Complete') !== 'true' ||
          value('Symbol') !== params.get('symbol') || value('Interval') !== params.get('interval') ||
          !value('Session') || !(Number(value('Bars')) > 0)) return;
      const size = Buffer.byteLength(body);
      if (!size || size > Math.min(524288, limit)) return;
      let data;
      try { data = JSON.parse(body); } catch { return; }
      if (!data?.complete || data.symbol !== value('Symbol') || data.interval !== value('Interval') ||
          data.session !== value('Session') || !Array.isArray(data.bars) || data.bars.length !== Number(value('Bars'))) return;
      const saved = { 'X-Eagle-History-Cache': 'hit', 'X-Eagle-Alpaca-Pages': '0' };
      for (const name of ['Session', 'Complete', 'Symbol', 'Interval', 'Bars', 'Attempts']) {
        if (value(name) !== null) saved['X-Eagle-History-' + name] = value(name);
      }
      remove(key);
      while (entries.size && (bytes + size > limit || entries.size >= 128)) remove(entries.keys().next().value);
      entries.set(key, { body, headers: saved, size, start, until, expires: start + ttl });
      bytes += size;
    },
  };
}
