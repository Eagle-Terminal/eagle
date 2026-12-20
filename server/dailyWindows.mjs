// Short-lived inputs are independent of the chart LRU and the persistent
// store. Pack only the six numbers used by the chart so the byte limit is
// independent of object layout. A truncated window cannot prove coverage.
const width = 6;
export function createDailyWindows({ now, maxBytes, ttl }) {
  const entries = new Map();
  let bytes = 0;
  function drop(symbol) {
    const held = entries.get(symbol);
    if (!held) return;
    entries.delete(symbol);
    bytes -= held.data.byteLength;
  }
  function put(symbol, version, bars, covered = 0) {
    const current = entries.get(symbol);
    if (current?.version === version && current.expires > now() && current.data.length > bars.length * width) return;
    const length = Math.min(bars.length, Math.floor(maxBytes / (width * Float64Array.BYTES_PER_ELEMENT)));
    if (!length || !ttl) return;
    drop(symbol);
    const data = new Float64Array(width * length);
    while (bytes + data.byteLength > maxBytes) drop(entries.keys().next().value);
    let offset = 0;
    for (let i = bars.length - length; i < bars.length; i++) {
      const bar = bars[i];
      data[offset++] = bar.time;
      data[offset++] = bar.open;
      data[offset++] = bar.high;
      data[offset++] = bar.low;
      data[offset++] = bar.close;
      data[offset++] = bar.volume;
    }
    entries.set(symbol, { version, data, expires: now() + ttl, covered: length === bars.length ? covered : 0 });
    bytes += data.byteLength;
  }
  function get(symbol, version, depth) {
    const entry = entries.get(symbol);
    if (!entry || entry.version !== version) return;
    if (entry.expires <= now()) { drop(symbol); return; }
    entries.delete(symbol);
    entries.set(symbol, entry);
    const { data } = entry;
    const bars = [];
    for (let i = Math.max(0, data.length - width * depth); i < data.length; i += width) {
      bars.push({ time: data[i], open: data[i + 1], high: data[i + 2], low: data[i + 3], close: data[i + 4], volume: data[i + 5] });
    }
    return bars;
  }
  function covered(symbol, version, depth) {
    const entry = entries.get(symbol);
    return entry?.version === version && entry.expires > now() && entry.covered >= depth;
  }
  return { put, get, covered, drop, stats: () => ({ series: entries.size, bytes, maxBytes }) };
}
