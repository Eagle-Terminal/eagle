// Real bars for the benchmark, read from a history service's own SQLite file given by --data. The file is private: it stays
// outside the repository, is opened read-only, and only its bars are read.
import { DatabaseSync } from 'node:sqlite';

/** `read(symbol, interval)`: every stored bar, oldest first, up to the newest session all the `symbols` have. */
export function realBars(path, symbols, interval) {
  const db = new DatabaseSync(path, { readOnly: true });
  const query = db.prepare('select time, open, high, low, close, volume from bars where series = ? order by time');
  const cache = new Map();
  const stored = (symbol, base) => {
    const key = `v1|${symbol.includes('/') ? 'crypto|us' : 'sip|split'}|${symbol}|${base}`;
    if (!cache.has(key)) cache.set(key, query.all(key).map(bar => ({ ...bar })));
    return cache.get(key);
  };
  const day = time => time - time % 86400;
  const last = Math.min(...symbols.map(symbol => day(stored(symbol, interval).at(-1)?.time ?? 0)));
  if (!last) throw new Error(`The sample lacks ${interval} bars of one of ${symbols}`);
  const read = (symbol, base) => stored(symbol, base).filter(bar => day(bar.time) <= last);
  const held = new Map();
  return { last, read: (symbol, base) => { const key = symbol + base; if (!held.has(key)) held.set(key, read(symbol, base)); return held.get(key); }, close: () => db.close() };
}
