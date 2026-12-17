import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { historySymbolFor, isCryptoSymbol } from '../../../src/chart/historyUniverse.ts';
import { checkAssetAlerts, validAssetAlert, assetAlertIsExpired } from '../../../src/dashboard/assetAlerts.ts';
import { exchangeChartTime } from '../../chartTime.mjs';
import { chartInstant } from '../../historyPilot.mjs';

const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const enabled = (rule, at) => !rule.completed && rule.enabled !== false && !assetAlertIsExpired(rule, at);
const supported = new Set(['PRICE','OPEN','HIGH','LOW','VOLUME']);
export function openPrivateStore(path, clock = Date.now, owners) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;');
  db.exec('CREATE TABLE IF NOT EXISTS workspaces(owner TEXT PRIMARY KEY, rev INTEGER, body TEXT, saved INTEGER);' +
    'CREATE TABLE IF NOT EXISTS monitor(owner TEXT, id TEXT, rule TEXT, start INTEGER, cursor INTEGER, price REAL, PRIMARY KEY(owner,id));' +
    'CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, owner TEXT, key TEXT, payload TEXT, UNIQUE(owner,key));' +
    'CREATE INDEX IF NOT EXISTS by_owner ON events(owner,seq)');
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const get = db.prepare('SELECT rev,body,saved FROM workspaces WHERE owner=?');
  const list = db.prepare('SELECT * FROM monitor');
  const currentRules = () => list.all().filter(row => !owners || owners.has(row.owner));
  const byOwner = db.prepare('SELECT * FROM monitor WHERE owner=?');
  const remove = db.prepare('DELETE FROM monitor WHERE owner=? AND id=?');
  const add = db.prepare('INSERT INTO monitor VALUES(?,?,?,?,0,NULL)');
  const advance = db.prepare('UPDATE monitor SET cursor=?,price=? WHERE owner=? AND id=?');
  const insert = db.prepare('INSERT OR IGNORE INTO events(owner,key,payload) VALUES(?,?,?)');
  const recent = db.prepare('SELECT seq,payload FROM events WHERE owner=? AND seq>? ORDER BY seq LIMIT 200');
  function read(owner) {
    const row = get.get(owner);
    return row ? { rev: row.rev, workspace: JSON.parse(row.body), saved: row.saved } : { rev: 0 };
  }
  function save(owner, rev, workspace) {
    const rules = workspace?.assetAlerts ?? [];
    if (!Number.isSafeInteger(rev) || rev < 0 || workspace?.version !== 4 || !Array.isArray(workspace.folders) ||
        !Array.isArray(workspace.looseDashboards) || !Array.isArray(rules) || rules.length > 200 ||
        !rules.every(r => validAssetAlert(r) && r.id.length <= 160) || new Set(rules.map(r => r.id)).size !== rules.length)
      return { status: 400 };
    const now = clock();
    const active = rules.filter(rule => enabled(rule, now));
    const watched = active.filter(r => historySymbolFor(r.symbol) && (r.conditions ?? []).every(c => supported.has(c.field)));
    return transaction(() => {
      if ((get.get(owner)?.rev ?? 0) !== rev) return { status: 409 };
      const others = currentRules().filter(row => row.owner !== owner).map(row => JSON.parse(row.rule)).filter(r => enabled(r, now));
      if (new Set([...others, ...watched].map(r => historySymbolFor(r.symbol))).size > 100) return { status: 429 };
      const old = new Map(byOwner.all(owner).map(row => [row.id, row.rule]));
      for (const id of old.keys()) if (!watched.some(r => r.id === id)) remove.run(owner, id);
      for (const rule of watched) {
        const json = JSON.stringify(rule);
        if (old.get(rule.id) === json) continue;
        remove.run(owner, rule.id);
        add.run(owner, rule.id, json, now);
      }
      db.prepare('INSERT OR REPLACE INTO workspaces VALUES(?,?,?,?)').run(owner, rev + 1, JSON.stringify(workspace), now);
      return { status: 200, rev: rev + 1, saved: now, monitoring: watched.length, unsupported: active.length - watched.length };
    });
  }
  function events(owner, after) {
    return recent.all(owner, after).map(row => ({ seq: row.seq, ...JSON.parse(row.payload) }));
  }
  function symbols() {
    return [...new Set(currentRules().map(row => JSON.parse(row.rule)).filter(r => enabled(r, clock())).map(r => historySymbolFor(r.symbol)))];
  }
  function consume(series) {
    const now = clock();
    return transaction(() => {
      let count = 0;
      // Convert timestamps once per symbol, even when two users follow the same instrument.
      const prepared = new Map();
      const rules = currentRules();
      const cursors = new Map();
      for (const row of rules) {
        const ticker = historySymbolFor(JSON.parse(row.rule).symbol);
        cursors.set(ticker, Math.min(row.cursor, cursors.get(ticker) ?? Infinity));
      }
      for (const row of rules) {
        const rule = JSON.parse(row.rule);
        const symbol = historySymbolFor(rule.symbol);
        if (!enabled(rule, now)) { remove.run(row.owner, row.id); continue; }
        let { price, cursor } = row;
        const bars = series[symbol]?.bars;
        if (!bars?.length) continue;
        if (!prepared.has(symbol)) {
          const crypto = isCryptoSymbol(symbol);
          const through = series[symbol].through;
          const cutoff = cursors.get(symbol);
          const from = !cutoff || crypto ? cutoff / 1000 : exchangeChartTime(cutoff / 1000);
          const minutes = bars.flatMap(bar => {
            if (bar.time < from || (Number.isFinite(through) && bar.time + 60 > through)) return [];
            if (!Number.isSafeInteger(bar.time) || bar.time <= 0 || !Number.isFinite(bar.close) || bar.close <= 0) return [];
            const at = (crypto ? bar.time * 1000 : chartInstant(bar.time)) + 60000;
            return Number.isSafeInteger(at) && at <= now ? [{ bar, at }] : [];
          }).sort((a, b) => a.at - b.at);
          prepared.set(symbol, minutes);
        }
        let complete = false;
        for (const { bar, at } of prepared.get(symbol)) {
          if (at <= cursor) continue;
          const values = { PRICE: bar.close, OPEN: bar.open, HIGH: bar.high, LOW: bar.low, VOLUME: bar.volume };
          const result = at > Math.max(row.start, rule.createdAt ?? 0) && price !== null && checkAssetAlerts([rule], [],
            { [rule.symbol]: { PRICE: price } }, { [rule.symbol]: values }, at);
          price = bar.close; cursor = at;
          if (!result) continue;
          const key = fingerprint([rule.id, at]);
          const trigger = { ...result.history[0], id: 'remote-' + key };
          complete = rule.duration === 'once';
          count += Number(insert.run(row.owner, key, JSON.stringify({ trigger, ruleId: rule.id, rule, complete })).changes);
          if (complete) {
            remove.run(row.owner, row.id);
            const { workspace, rev } = read(row.owner);
            workspace.assetAlerts = workspace.assetAlerts.map(r => r.id === rule.id ? result.alerts[0] : r);
            db.prepare('UPDATE workspaces SET body=?,rev=?,saved=? WHERE owner=?').run(JSON.stringify(workspace), rev+1, now, row.owner);
            break;
          }
        }
        if (!complete && cursor > row.cursor) advance.run(cursor, price, row.owner, row.id);
      }
      return count;
    });
  }
  return { read, save, events, symbols, consume, close: () => db.close() };
}

export function alertWorker(store, history, interval = 60000) {
  let timer, pending, failures = 0, delivered = 0, lastRun;
  function tick() {
    if (pending) return pending;
    pending = (async () => {
      const members = store.symbols();
      for (let i = 0; i < members.length; i += 20) {
        const data = await history.live(members.slice(i, i + 20));
        delivered += store.consume(data.symbols);
      }
      lastRun = Date.now();
    })().catch(() => { failures++; }).finally(() => { pending = undefined; });
    return pending;
  }
  return { tick, start() { if (!timer) { timer = setInterval(tick, interval); timer.unref(); void tick(); } },
    async stop() { clearInterval(timer); timer = undefined; await pending; },
    stats: () => ({ failures, delivered, lastRun, running: !!pending }) };
}
