// Real bars for the benchmark, read from a history service's own SQLite file given by --data. The file is private: it stays
// outside the repository, is opened read-only, and only its bars are read.
import { DatabaseSync } from 'node:sqlite';
import { HISTORY_CATALOG } from '../../src/chart/historyCatalog.ts';

export function dailySample(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare(`select series from bars where series like 'v1|sip|split|%|1D'
      group by series having count(*) >= 250 order by series`).all();
    // The local snapshot can include delisted or non-catalog symbols.
    const supported = new Set(HISTORY_CATALOG);
    const symbols = rows.map(row => row.series.split('|')[3])
      .filter(name => /^[A-Z]{2,4}$/.test(name) && supported.has(name)).slice(0, 100);
    if (symbols.length !== 100) throw Error('Need 100 daily histories for the soak');
    return symbols;
  } finally { db.close(); }
}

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
