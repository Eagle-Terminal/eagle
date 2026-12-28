// Persistent bars of the history pilot in SQLite (test service with a volume; see server/README.md).
// A series is the pilot's cache key, which carries the feed and the adjustment, so bars of another feed or adjustment
// never meet. `spans` records the stretches known to be complete: [start, end) in chart time, where start 0 means the
// history starts there. Reads take only the requested range through the primary key; nothing is loaded whole.
// `unverified` holds one stretch per series whose coverage an earlier version may have declared without asking for all of
// it. Its bars are valid and the charts keep reading them; only strict callers (the warehouse) treat it as missing.
// A series has a floor when its ticker belonged to another instrument before (instrumentIdentity.mjs). Older bars stay in
// the file but every read stops there, as if the history started at the floor, and nothing older is written.
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { historyRevisions } from './historyRevisions.mjs';
import { listingStart, reviewed, symbolOf } from './instrumentIdentity.mjs';

/** Chart time standing for "the history starts here" in a span. */
export const HISTORY_FLOOR = 0;
// Until this version, an evening load (20:30-24:00 ET) was recorded as covered to midnight. SIP trades overnight since
// 2026-12-06, so from the first such evening on, those hours may be missing.
const FALSE_COVERAGE_SINCE = Date.parse('2026-12-07T20:00:00Z') / 1000;
// The first version of this step ('evening-coverage-2026-12-07') marked only the newest stretch of each series, so a file
// that already took it is marked again: what was confirmed meanwhile is asked for once more, never taken for granted.
const COVERAGE_MARK = 'evening-coverage-2026-12-07-every-stretch';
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
    -- Tickers whose older bars may be of another instrument, until someone reviews them (instrumentIdentity.mjs). cut: the
    -- history stops there; otherwise older bars were already stored and stay served, and only the maintenance stops.
    CREATE TABLE IF NOT EXISTS identity_reviews (
      symbol TEXT PRIMARY KEY, at INTEGER NOT NULL, cut INTEGER NOT NULL, kind TEXT NOT NULL, before_time INTEGER NOT NULL,
      before_close REAL NOT NULL, after_time INTEGER, after_close REAL, found TEXT NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS notices_same ON notices (kind, ticker, symbol, timeframe, session, base, range, reason, last_at);
    CREATE INDEX IF NOT EXISTS notices_last ON notices (last_at);
  `);
  const revisions = historyRevisions(db);
  if (!db.prepare('SELECT 1 FROM history_marks WHERE mark = ?').get(COVERAGE_MARK)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      // From the oldest suspect stretch to the newest. The holes between them are in no stretch, so they stay missing.
      db.prepare(`INSERT OR REPLACE INTO unverified SELECT series, max(min(start), ?1), max(end) FROM spans
        WHERE series LIKE 'v1|sip|%' AND series NOT LIKE '%|1D' AND end > ?1 GROUP BY series`).run(FALSE_COVERAGE_SINCE);
      db.prepare('INSERT INTO history_marks VALUES (?, ?)').run(COVERAGE_MARK, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const q = {
    spans: db.prepare('SELECT start, end FROM spans WHERE series = ? ORDER BY start'),
    unverified: db.prepare('SELECT start, end FROM unverified WHERE series = ?'),
    allUnverified: db.prepare('SELECT series, start, end FROM unverified ORDER BY series'),
    setUnverified: db.prepare('INSERT OR REPLACE INTO unverified VALUES (?, ?, ?)'),
    dropUnverified: db.prepare('DELETE FROM unverified WHERE series = ?'),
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
    countSeries: db.prepare('SELECT ? AS series, count(*) AS bars, min(time) AS first, max(time) AS last FROM bars WHERE series = ? AND time >= ?'),
    reviews: db.prepare('SELECT * FROM identity_reviews ORDER BY symbol'),
    addReview: db.prepare(`INSERT INTO identity_reviews VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (symbol) DO UPDATE SET
      at = excluded.at, cut = excluded.cut, kind = excluded.kind, before_time = excluded.before_time, before_close = excluded.before_close,
      after_time = excluded.after_time, after_close = excluded.after_close, found = excluded.found WHERE excluded.at > at`),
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

  // Pending identity reviews, by symbol. This process is the file's only writer.
  const reviews = new Map(q.reviews.all().map(row => [row.symbol, row]));
  const reviewOf = symbol => reviewed(symbol) ? undefined : reviews.get(symbol);
  /** Chart time below which the bars of a series are not of its instrument; 0 without evidence of that. */
  function floorOf(series) {
    const symbol = symbolOf(series), review = reviewOf(symbol);
    return Math.max(listingStart(symbol), review?.cut ? review.at : HISTORY_FLOOR);
  }
  /** A stretch as served: one reaching the floor holds the whole history of the instrument. */
  const clip = (span, floor) => !span || !floor || span.start > floor ? span
    : span.end > floor ? { start: HISTORY_FLOOR, end: span.end } : undefined;

  /** The stretches known to be complete: without the unverified one. */
  function confirmedSpans(series) {
    const floor = floorOf(series), doubt = q.unverified.get(series);
    const spans = q.spans.all(series).map(span => clip(span, floor)).filter(Boolean);
    if (!doubt) return spans;
    return spans.flatMap(span => span.end <= doubt.start || span.start >= doubt.end ? [span] : [
      ...(span.start < doubt.start ? [{ start: span.start, end: doubt.start }] : []),
      ...(span.end > doubt.end ? [{ start: doubt.end, end: span.end }] : []),
    ]);
  }
  /** After writing [start, end): that part is confirmed, except what its own source had unverified (`inherited`). */
  function settleUnverified(series, start, end, inherited) {
    const held = q.unverified.get(series);
    let left = held;
    if (held && start <= held.start && end > held.start) left = end >= held.end ? undefined : { start: end, end: held.end };
    else if (held && end >= held.end && start < held.end) left = { start: held.start, end: start };
    if (inherited) left = { start: Math.min(left?.start ?? Infinity, inherited.start), end: Math.max(left?.end ?? 0, inherited.end) };
    if (left) q.setUnverified.run(series, left.start, left.end);
    else if (held) q.dropUnverified.run(series);
  }

  return {
    /**
     * Up to `limit` bars before `before` (and newer than `after`), newest first in SQL and returned oldest first, from
     * the complete stretch that reaches `before`. Without such a stretch, `span` is undefined and nothing is read.
     * `strict`, here and in `below` and `above`: the unverified stretch counts as missing.
     */
    read(series, before, after, limit, strict = false) {
      const floor = floorOf(series);
      if (floor && before <= floor) return { span: { start: HISTORY_FLOOR, end: before }, bars: [], low: HISTORY_FLOOR };
      const span = strict ? confirmedSpans(series).findLast(item => item.start < before && item.end >= before)
        : clip(q.covering.get(series, before, before), floor);
      if (!span) return { span: undefined, bars: [] };
      const low = Math.max(span.start, floor, after === undefined ? -Infinity : after + 1);
      const bars = q.range.all(series, low, before, limit).reverse();
      counts.reads++;
      counts.readRows += bars.length;
      return { span, bars, low };
    },
    /** The stretch that ends latest and its newest `limit` bars, oldest first. */
    head(series, limit) {
      const floor = floorOf(series), span = clip(q.top.get(series), floor);
      if (!span) return undefined;
      const bars = q.range.all(series, Math.max(span.start, floor), span.end, limit).reverse();
      counts.reads++;
      counts.readRows += bars.length;
      return { span, bars };
    },
    /** The stretch that ends latest below `time` (ends before it), if any. */
    below: (series, time, strict = false) => strict ? confirmedSpans(series).findLast(span => span.end < time)
      : clip(q.below.get(series, time), floorOf(series)),
    /** The stretch that starts first at or after `time`, if any. */
    above: (series, time, strict = false) => strict ? confirmedSpans(series).find(span => span.start >= time)
      : clip(q.above.get(series, time), floorOf(series)),
    floor: floorOf,
    /** The pending identity review of a symbol, if any; without a symbol, every one. */
    review(symbol) {
      if (symbol !== undefined) return reviewOf(symbol);
      return [...reviews.values()].filter(row => reviewOf(row.symbol)).map(row => ({ ...row }));
    },
    /** Records where a ticker may have changed hands; a break below one already recorded changes nothing. */
    addReview(symbol, { at, cut, kind, before, after }) {
      q.addReview.run(symbol, at, cut ? 1 : 0, kind, before.time, before.close, after?.time ?? null, after?.close ?? null, new Date().toISOString());
      reviews.clear();
      for (const row of q.reviews.all()) reviews.set(row.symbol, row);
    },
    /** The unverified stretch of a series within [low, high), if any; without a series, every one. */
    unverified(series, low = 0, high = Infinity) {
      if (series === undefined) return q.allUnverified.all().map(row => ({ ...row }));
      const doubt = q.unverified.get(series);
      if (!doubt || doubt.start >= high || doubt.end <= low) return undefined;
      return { start: Math.max(doubt.start, low), end: Math.min(doubt.end, high) };
    },
    /** Data revision. Answers of different revisions must not be joined. */
    revision: series => q.info.get(series)?.resets ?? 0,
    /** Up to `limit` stored bars in [low, high), oldest first: the newest of them, or with `oldest` the oldest. */
    edge(series, low, high, limit, oldest = false) {
      counts.reads++;
      low = Math.max(low, floorOf(series));
      return oldest ? q.oldest.all(series, low, high, limit) : q.range.all(series, low, high, limit).reverse();
    },
    /** Writes bars and marks [start, end) complete, joining it with the stretches it touches. All or nothing.
     * A batch may seed an empty series or extend a verified overlap. A changed adjustment
     * requires independent confirmation. Validate and replace under the same lock; the replaced bars are archived.
     * Returns 'incomplete', writing nothing, when the batch lacks some of the stored bars it overlaps.
     * `inherited`: the part of it whose source is itself unverified (see `unverified`).
     */
    write(series, bars, start, end, session, guard, inherited) {
      const floor = floorOf(series);
      start = Math.max(start, floor);
      if (!(end > start)) return;
      if (floor) bars = bars.filter(bar => bar.time >= floor);
      let corrections = guard?.corrections ?? 0, reset = false;
      const saved = transaction(() => {
        let spans = q.spans.all(series);
        if (guard?.matches) {
          const current = q.info.get(series);
          if ((current?.resets ?? 0) !== guard.revision || (session && current?.session > session.date)) return false;
          let joined = false, changed = false;
          const live = spans.filter(span => span.end > floor);
          // Every stretch is checked before anything is replaced.
          for (const span of live) {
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
          if (live.length && !joined) return false;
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
        settleUnverified(series, start, end, inherited);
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
        const floor = floorOf(target);
        bars = bars.filter(bar => bar.time >= floor);
        start = Math.max(start, floor);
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
    /** The complete stretches, without the unverified one. */
    spans: confirmedSpans,
    stats() {
      const size = suffix => { try { return statSync(path + suffix).size; } catch { return 0; } };
      return { ...counts, bytes: size(''), walBytes: size('-wal'), cacheKiB };
    },
    /** Stored bars with their first and last chart times, of the given series: counts every row they hold. */
    storedBars(series) {
      return series.map(key => q.countSeries.get(key, key, floorOf(key))).filter(row => row.bars > 0).map(row => ({ ...row }));
    },
    /**
     * Builds another ledger (the warehouse queue) on this same private connection, so there is one database writer.
     * The factory is passed in: importing it here would close an import cycle through the pilot.
     */
    attach: factory => factory(db),
    close: () => db.close(),
  };
}
