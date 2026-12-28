// Recoverable generations of the stored history. A replaced series is never deleted: its bars and stretches move to a
// reserved archive key, grouped with every series retired by the same event. Pilot keys never start with '@', so
// archived bars are never served as current. Nothing here opens a transaction: the store wraps each call in one, so a
// group is archived or restored whole or not at all.

export function historyRevisions(db) {
  // Additive tables only; an existing history file gets them when it is opened.
  db.exec(`
    CREATE TABLE IF NOT EXISTS generations (
      generation INTEGER NOT NULL, series TEXT NOT NULL, archive TEXT NOT NULL, session TEXT, complete INTEGER,
      revision INTEGER NOT NULL, reason TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY (generation, series)) WITHOUT ROWID;
    -- Coverage to be confirmed again (historyStore.mjs), at most one stretch per series, and the one-off steps already taken.
    CREATE TABLE IF NOT EXISTS unverified (series TEXT PRIMARY KEY, start INTEGER NOT NULL, end INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS history_marks (mark TEXT PRIMARY KEY, created TEXT NOT NULL) WITHOUT ROWID;
  `);
  const q = {
    info: db.prepare('SELECT session, complete, resets FROM series WHERE series = ?'),
    holds: db.prepare('SELECT EXISTS (SELECT 1 FROM bars WHERE series = ?1) OR EXISTS (SELECT 1 FROM spans WHERE series = ?1) AS held'),
    next: db.prepare('SELECT coalesce(max(generation), 0) + 1 AS generation FROM generations'),
    add: db.prepare('INSERT INTO generations VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    members: db.prepare('SELECT series, archive, session, complete FROM generations WHERE generation = ? ORDER BY series'),
    list: db.prepare('SELECT generation, series, revision, reason, created FROM generations ORDER BY generation, series'),
    moveBars: db.prepare('UPDATE bars SET series = ? WHERE series = ?'),
    moveSpans: db.prepare('UPDATE spans SET series = ? WHERE series = ?'),
    moveUnverified: db.prepare('UPDATE unverified SET series = ? WHERE series = ?'),
    copyUnverified: db.prepare('INSERT INTO unverified SELECT ?, start, end FROM unverified WHERE series = ?'),
    copyBars: db.prepare('INSERT INTO bars SELECT ?, time, open, high, low, close, volume FROM bars WHERE series = ?'),
    copySpans: db.prepare('INSERT INTO spans SELECT ?, start, end FROM spans WHERE series = ?'),
    // Every retirement and restore advances the revision, so answers of two generations are never joined.
    retire: db.prepare(`INSERT INTO series (series, resets, updated) VALUES (?, 1, ?)
      ON CONFLICT (series) DO UPDATE SET session = NULL, complete = NULL, resets = resets + 1, updated = excluded.updated`),
    describe: db.prepare('UPDATE series SET session = ?, complete = ? WHERE series = ?'),
  };

  /**
   * Empties every given series into one new generation and advances their revisions. Series holding nothing are
   * recorded too, so a restore empties them again. Returns the generation, or undefined when none held anything.
   */
  function archive(keys, reason) {
    const now = new Date().toISOString();
    const generation = keys.some(key => q.holds.get(key).held) ? q.next.get().generation : undefined;
    for (const key of keys) {
      if (generation !== undefined) {
        const info = q.info.get(key);
        const target = `@archive|${generation}|${key}`;
        q.add.run(generation, key, target, info?.session ?? null, info?.complete ?? null, info?.resets ?? 0, reason, now);
        q.moveBars.run(target, key);
        q.moveSpans.run(target, key);
        q.moveUnverified.run(target, key);
      }
      q.retire.run(key, now);
    }
    return generation;
  }

  return {
    archive,
    /**
     * Makes a generation current again, under new revisions. What it replaces is archived first, and the restored
     * generation itself stays in the archive. Returns the generation holding the replaced data, if there was any.
     */
    restore(generation) {
      const members = q.members.all(generation);
      if (!members.length) throw new Error(`Unknown history generation ${generation}`);
      const replaced = archive(members.map(member => member.series), `restore of generation ${generation}`);
      for (const { series, archive: source, session, complete } of members) {
        q.copyBars.run(series, source);
        q.copySpans.run(series, source);
        q.copyUnverified.run(series, source);
        q.describe.run(session, complete, series);
      }
      return replaced;
    },
    list: () => q.list.all().map(row => ({ ...row })),
  };
}
