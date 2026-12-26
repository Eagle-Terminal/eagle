// Persistent bars of the history pilot in SQLite (test service with a volume; see server/README.md).
// A series is the pilot's cache key, which carries the feed and the adjustment, so bars of another feed or adjustment
// never meet. `spans` records the stretches known to be complete: [start, end) in chart time, where start 0 means the
// history starts there. Reads take only the requested range through the primary key; nothing is loaded whole.
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { historyRevisions } from './historyRevisions.mjs';

/** Chart time standing for "the history starts here" in a span. */
export const HISTORY_FLOOR = 0;
/** Chart notices kept (rows) and the window in which an equivalent notice adds to the same row. */
export const NOTICE_DEFAULTS = { maxNotices: 2000, noticeWindowMs: 60 * 60_000 };
const NOTICE_FIELDS = ['kind', 'ticker', 'symbol', 'timeframe', 'session', 'base', 'range', 'reason'];

export function openHistoryStore(path, { cacheKiB = 2048, maxNotices = NOTICE_DEFAULTS.maxNotices, noticeWindowMs = NOTICE_DEFAULTS.noticeWindowMs } = {}) {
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
    -- Notices of the charts (docs/requirements.md): an opening that ended without bars, or a failed history query.
    -- Times in milliseconds since 1970; an equivalent notice within the window adds to the count of its row.
    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ticker TEXT NOT NULL, symbol TEXT NOT NULL, timeframe TEXT NOT NULL,
      session TEXT NOT NULL, base TEXT NOT NULL, range TEXT NOT NULL, reason TEXT NOT NULL,
      first_at INTEGER NOT NULL, last_at INTEGER NOT NULL, count INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS notices_same ON notices (kind, ticker, symbol, timeframe, session, base, range, reason, last_at);
    CREATE INDEX IF NOT EXISTS notices_last ON notices (last_at);
  `);
  const revisions = historyRevisions(db);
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
    info: db.prepare('SELECT session, complete, resets FROM series WHERE series = ?'),
    setInfo: db.prepare(`INSERT INTO series (series, session, complete, resets, updated) VALUES (?, ?, ?, 0, ?)
      ON CONFLICT (series) DO UPDATE SET session = excluded.session, complete = excluded.complete, updated = excluded.updated`),
    // The pilot's existing "resets" column is also its persistent revision.
    // Volume corrections advance it without deleting otherwise valid bars.
    revise: db.prepare(`INSERT INTO series (series, resets, updated) VALUES (?, 1, ?)
      ON CONFLICT (series) DO UPDATE SET resets = resets + 1, updated = excluded.updated`),
    // Only for the bar diagnostics (storedBars): it reads every bar of a series, so the default stats never run it.
    countSeries: db.prepare('SELECT ? AS series, count(*) AS bars, min(time) AS first, max(time) AS last FROM bars WHERE series = ?'),
    sameNotice: db.prepare(`SELECT id, count FROM notices WHERE kind = ? AND ticker = ? AND symbol = ? AND timeframe = ? AND session = ?
      AND base = ? AND range = ? AND reason = ? AND last_at >= ? ORDER BY last_at DESC LIMIT 1`),
    repeatNotice: db.prepare('UPDATE notices SET count = count + 1, last_at = ? WHERE id = ?'),
    addNotice: db.prepare(`INSERT INTO notices (kind, ticker, symbol, timeframe, session, base, range, reason, first_at, last_at, count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`),
    noticeRows: db.prepare('SELECT count(*) AS rows FROM notices'),
    dropOldNotices: db.prepare('DELETE FROM notices WHERE id IN (SELECT id FROM notices ORDER BY last_at, id LIMIT ?)'),
    notices: db.prepare(`SELECT id, kind, ticker, symbol, timeframe, session, base, range, reason, first_at, last_at, count FROM notices
      WHERE (?1 IS NULL OR kind = ?1) AND (?2 IS NULL OR symbol = ?2) ORDER BY last_at DESC, id DESC LIMIT ?3`),
  };
  const counts = { reads: 0, readRows: 0, writes: 0, writtenRows: 0, resets: 0, notices: 0 };
  const transaction = work => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const insert = (series, bars) => {
    for (const b of bars) q.insert.run(series, b.time, b.open, b.high, b.low, b.close, b.volume);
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
    /** Data revision. Answers of different revisions must not be joined. */
    revision: series => q.info.get(series)?.resets ?? 0,
    /** Up to `limit` stored bars in [low, high), oldest first: the newest of them, or with `oldest` the oldest. */
    edge(series, low, high, limit, oldest = false) {
      counts.reads++;
      return oldest ? q.oldest.all(series, low, high, limit) : q.range.all(series, low, high, limit).reverse();
    },
    /** Writes bars and marks [start, end) complete, joining it with the stretches it touches. All or nothing.
     * A batch may seed an empty series or extend a verified overlap. A changed adjustment
     * requires independent confirmation. Validate and replace under the same lock; the replaced bars are archived.
     * Returns 'incomplete', writing nothing, when the batch lacks some of the stored bars it overlaps.
     */
    write(series, bars, start, end, session, guard) {
      if (!(end > start)) return;
      let corrections = guard?.corrections ?? 0, reset = false;
      const saved = transaction(() => {
        let spans = q.spans.all(series);
        if (guard?.matches) {
          const current = q.info.get(series);
          if ((current?.resets ?? 0) !== guard.revision || (session && current?.session > session.date)) return false;
          let joined = false, changed = false;
          // Every stretch is checked before anything is replaced.
          for (const span of spans) {
            if (span.end < start || end < span.start) continue;
            const low = Math.max(start, span.start), high = Math.min(end, span.end);
            const overlap = q.oldest.all(series, low, high, bars.length + 1);
            const fresh = bars.filter(b => b.time >= low && b.time < high);
            // Touching spans and disjoint listings cannot establish a common
            // adjustment. Leave the existing store untouched in that case.
            if (!overlap.length || !fresh.length) return false;
            const byTime = new Map(fresh.map(bar => [bar.time, bar]));
            const shared = overlap.filter(bar => byTime.has(bar.time));
            if (!shared.length) return false;
            if (shared.length !== overlap.length) return 'incomplete';
            if (shared.some(bar => !guard.matches(bar, byTime.get(bar.time)))) changed = true;
            else corrections += shared.filter(bar => bar.volume !== byTime.get(bar.time).volume).length;
            joined = true;
          }
          if (spans.length && !joined) return false;
          if (changed) {
            if (!guard.confirmed) return 'conflict';
            revisions.archive([series], 'adjustment');
            spans = [];
            reset = true;
            corrections = 0;
          }
        }
        insert(series, bars);
        let merged = { start, end };
        const keep = [];
        for (const s of spans) {
          if (s.end < merged.start || merged.end < s.start) keep.push(s);
          else merged = { start: Math.min(s.start, merged.start), end: Math.max(s.end, merged.end) };
        }
        q.deleteSpans.run(series);
        for (const s of [...keep, merged]) q.addSpan.run(series, s.start, s.end);
        if (session) q.setInfo.run(series, session.date, session.complete ? 1 : 0, new Date().toISOString());
        if (corrections) q.revise.run(series, new Date().toISOString());
        return true;
      });
      if (saved !== true) return saved;
      counts.writes++;
      if (reset) counts.resets++;
      counts.writtenRows += bars.length;
      return guard?.matches ? { reset, corrections } : true;
    },
    /** Retires every bar of a series into the archive (its adjustment changed). */
    reset(series) {
      transaction(() => revisions.archive([series], 'reset'));
      counts.resets++;
    },
    /**
     * A confirmed new adjustment: retires every series in `keys` together and installs the validated bars of `target`
     * over [start, end), all or nothing. False, changing nothing, when `target` is no longer at `revision`.
     */
    replace(keys, target, { bars, start, end, session, revision }) {
      const replaced = transaction(() => {
        if ((q.info.get(target)?.resets ?? 0) !== revision) return false;
        revisions.archive(keys, 'adjustment');
        insert(target, bars);
        if (end > start) q.addSpan.run(target, start, end);
        if (session) q.setInfo.run(target, session.date, session.complete ? 1 : 0, new Date().toISOString());
        return true;
      });
      if (!replaced) return false;
      counts.resets += keys.length;
      counts.writes++;
      counts.writtenRows += bars.length;
      return true;
    },
    /**
     * Offline recovery (service stopped): makes an archived generation current again in one transaction. Returns the
     * generation that now holds what it replaced, if anything.
     */
    restore: generation => transaction(() => revisions.restore(generation)),
    /** The archived series by generation. */
    generations: () => revisions.list(),
    /**
     * Records a chart notice: the row of an equivalent notice (every field the same) seen within the window counts one
     * more and takes the new time; otherwise a new row. Past `maxNotices` rows, the ones seen longest ago go.
     */
    note(notice, at = Date.now()) {
      const values = NOTICE_FIELDS.map(field => String(notice[field]));
      return transaction(() => {
        const same = q.sameNotice.get(...values, at - noticeWindowMs);
        let result;
        if (same) {
          q.repeatNotice.run(at, same.id);
          result = { id: same.id, count: same.count + 1, repeated: true };
        } else {
          const { lastInsertRowid } = q.addNotice.run(...values, at, at);
          result = { id: Number(lastInsertRowid), count: 1, repeated: false };
        }
        const { rows } = q.noticeRows.get();
        if (rows > maxNotices) q.dropOldNotices.run(rows - maxNotices);
        counts.notices++;
        return result;
      });
    },
    /** The notices seen most recently first, optionally of one kind or symbol, with ISO times. */
    notices({ limit = 100, kind = null, symbol = null } = {}) {
      return q.notices.all(kind, symbol, limit).map(({ first_at: first, last_at: last, ...row }) =>
        ({ ...row, first: new Date(first).toISOString(), last: new Date(last).toISOString() }));
    },
    noticeSettings: () => ({ rows: q.noticeRows.get().rows, maxRows: maxNotices, windowMinutes: noticeWindowMs / 60_000 }),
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
    /**
     * Builds another ledger (the warehouse queue) on this same private connection, so there is one database writer.
     * The factory is passed in: importing it here would close an import cycle through the pilot.
     */
    attach: factory => factory(db),
    close: () => db.close(),
  };
}
