// Persistent bars of the history pilot in SQLite (test service with a volume; see server/README.md).
// A series is the pilot's cache key, which carries the feed and the adjustment, so bars of another feed or adjustment
// never meet. `spans` records the stretches known to be complete: [start, end) in chart time, where start 0 means the
// history starts there. Reads take only the requested range through the primary key; nothing is loaded whole.
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** Chart time standing for "the history starts here" in a span. */
export const HISTORY_FLOOR = 0;

export function openHistoryStore(path, { cacheKiB = 2048 } = {}) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA cache_size = -${Math.max(256, Math.round(cacheKiB))};
    PRAGMA mmap_size = 0;
    PRAGMA temp_store = MEMORY;
    CREATE TABLE IF NOT EXISTS bars (
      series TEXT NOT NULL, time INTEGER NOT NULL,
      open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL,
      PRIMARY KEY (series, time)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS spans (
      series TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, PRIMARY KEY (series, start)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS series (
      series TEXT PRIMARY KEY, session TEXT, complete INTEGER, resets INTEGER NOT NULL DEFAULT 0, updated TEXT);
  `);
  const q = {
    spans: db.prepare('SELECT start, end FROM spans WHERE series = ? ORDER BY start'),
    covering: db.prepare('SELECT start, end FROM spans WHERE series = ? AND start < ? AND end >= ? ORDER BY end DESC LIMIT 1'),
    top: db.prepare('SELECT start, end FROM spans WHERE series = ? ORDER BY end DESC LIMIT 1'),
    range: db.prepare(`SELECT time, open, high, low, close, volume FROM bars
      WHERE series = ? AND time >= ? AND time < ? ORDER BY time DESC LIMIT ?`),
    below: db.prepare('SELECT start, end FROM spans WHERE series = ? AND end < ? ORDER BY end DESC LIMIT 1'),
    above: db.prepare('SELECT start, end FROM spans WHERE series = ? AND start >= ? ORDER BY start LIMIT 1'),
    oldest: db.prepare(`SELECT time, open, high, low, close, volume FROM bars
      WHERE series = ? AND time >= ? AND time < ? ORDER BY time LIMIT ?`),
    insert: db.prepare('INSERT OR REPLACE INTO bars VALUES (?, ?, ?, ?, ?, ?, ?)'),
    deleteSpans: db.prepare('DELETE FROM spans WHERE series = ?'),
    addSpan: db.prepare('INSERT OR REPLACE INTO spans VALUES (?, ?, ?)'),
    deleteBars: db.prepare('DELETE FROM bars WHERE series = ?'),
    info: db.prepare('SELECT session, complete, resets FROM series WHERE series = ?'),
    setInfo: db.prepare(`INSERT INTO series (series, session, complete, resets, updated) VALUES (?, ?, ?, 0, ?)
      ON CONFLICT (series) DO UPDATE SET session = excluded.session, complete = excluded.complete, updated = excluded.updated`),
    reset: db.prepare(`INSERT INTO series (series, resets, updated) VALUES (?, 1, ?)
      ON CONFLICT (series) DO UPDATE SET session = NULL, complete = NULL, resets = resets + 1, updated = excluded.updated`),
    // Only for the bar diagnostics (storedBars): it reads every bar of a series, so the default stats never run it.
    countSeries: db.prepare('SELECT ? AS series, count(*) AS bars, min(time) AS first, max(time) AS last FROM bars WHERE series = ?'),
  };
  const counts = { reads: 0, readRows: 0, writes: 0, writtenRows: 0, resets: 0 };
  const transaction = work => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
  };

  return {
    /**
     * Up to `limit` bars before `before` (and newer than `after`), newest first in SQL and returned oldest first, from
     * the complete stretch that reaches `before`. Without such a stretch, `span` is undefined and nothing is read.
     */
    read(series, before, after, limit) {
      const span = q.covering.get(series, before, before);
      if (!span) return { span: undefined, bars: [] };
      const low = Math.max(span.start, after === undefined ? -Infinity : after + 1);
      const bars = q.range.all(series, low, before, limit).reverse();
      counts.reads++;
      counts.readRows += bars.length;
      return { span, bars, low };
    },
    /** The stretch that ends latest and its newest `limit` bars, oldest first. */
    head(series, limit) {
      const span = q.top.get(series);
      if (!span) return undefined;
      const bars = q.range.all(series, span.start, span.end, limit).reverse();
      counts.reads++;
      counts.readRows += bars.length;
      return { span, bars };
    },
    /** The stretch that ends latest below `time` (ends before it), if any. */
    below: (series, time) => q.below.get(series, time),
    /** The stretch that starts first at or after `time`, if any. */
    above: (series, time) => q.above.get(series, time),
    /** Times the series was dropped for a new adjustment: answers of different revisions must not be joined. */
    revision: series => q.info.get(series)?.resets ?? 0,
    /** Up to `limit` stored bars in [low, high), oldest first: the newest of them, or with `oldest` the oldest. */
    edge(series, low, high, limit, oldest = false) {
      counts.reads++;
      return oldest ? q.oldest.all(series, low, high, limit) : q.range.all(series, low, high, limit).reverse();
    },
    /** Writes bars and marks [start, end) complete, joining it with the stretches it touches. All or nothing. */
    write(series, bars, start, end, session) {
      if (!(end > start)) return;
      transaction(() => {
        for (const b of bars) q.insert.run(series, b.time, b.open, b.high, b.low, b.close, b.volume);
        let merged = { start, end };
        const keep = [];
        for (const s of q.spans.all(series)) {
          if (s.end < merged.start || merged.end < s.start) keep.push(s);
          else merged = { start: Math.min(s.start, merged.start), end: Math.max(s.end, merged.end) };
        }
        q.deleteSpans.run(series);
        for (const s of [...keep, merged]) q.addSpan.run(series, s.start, s.end);
        if (session) q.setInfo.run(series, session.date, session.complete ? 1 : 0, new Date().toISOString());
      });
      counts.writes++;
      counts.writtenRows += bars.length;
    },
    /** Drops every bar of a series (its adjustment changed). */
    reset(series) {
      transaction(() => {
        q.deleteBars.run(series);
        q.deleteSpans.run(series);
        q.reset.run(series, new Date().toISOString());
      });
      counts.resets++;
    },
    info: series => q.info.get(series),
    spans: series => q.spans.all(series),
    stats() {
      const size = suffix => { try { return statSync(path + suffix).size; } catch { return 0; } };
      return { ...counts, bytes: size(''), walBytes: size('-wal'), cacheKiB };
    },
    /** Stored bars with their first and last chart times, of the given series: counts every row they hold. */
    storedBars(series) {
      return series.map(key => q.countSeries.get(key, key)).filter(row => row.bars > 0).map(row => ({ ...row }));
    },
    close: () => db.close(),
  };
}
