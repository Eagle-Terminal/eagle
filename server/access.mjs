import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { normalizeTeamUsername } from '../src/dashboard/teams.ts';
import { Pool } from 'pg';
import { createReporter, deliveries } from './monitor.mjs';
import { warehouseAdmin } from './warehouseAdmin.mjs';
import { accessConfig } from './accessConfig.mjs';
export { ACCESS_MARKER, validateAccessConfig } from './accessConfig.mjs';

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const MAX_BODY_BYTES = 16_384;
const MAX_SYNC_BYTES = 68 * 1024;
const MAX_WORKSPACE_BYTES = 3584 * 1024;
const WORKSPACE = new Set(['workspacePull', 'workspaceWrite']);
const BUILDER = new Set(['builderPull', 'builderWrite']);
const JOURNAL = new Set(['journalPull', 'journalWrite']);
const SYNC = new Set(['syncPull', 'syncWrite']);
const READS = new Set(['changes', 'listAccounts', 'listInvites']);
const MUTATIONS = new Set(['register', 'acceptInvite', 'invite', 'cancelInvite', 'approve', 'suspend', 'revoke', 'setRole', 'updateProfile']);

function configure({ url, key, pg }, createAuth, createPool) {
  const auth = createAuth(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(8_000) }),
    },
  }).auth;
  const pool = createPool(pg);
  pool.on('error', () => console.error('Eagle access pool connection closed unexpectedly'));
  return { auth, pool, issuer: url + '/auth/v1', url, key };
}

class RequestError extends Error {
  constructor(status) {
    super();
    this.status = status;
  }
}

function statusOf(error) {
  if (error instanceof RequestError) return error.status;
  if (error?.code === 'PT401') return 401;
  if (error?.code === 'PT413') return 413;
  if (error?.code === 'PT429') return 429;
  if (error?.code === '42501') return 403;
  if (['40001', '23505', 'PT409'].includes(error?.code)) return 409;
  if (/^22/.test(error?.code)) return 400;
  return 503;
}

function fail(res, status) {
  const codes = { 400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found',
    405: 'method_not_allowed', 409: 'conflict', 413: 'too_large', 415: 'invalid_media_type', 429: 'rate_limited', 503: 'unavailable' };
  if (status === 429) res.setHeader('Retry-After', '60');
  if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
  if (status === 405) res.setHeader('Allow', 'GET, POST');
  respond(res, status, { error: codes[status] });
  return false;
}

function respond(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  }).end(JSON.stringify(data));
}

function unwrap({ data, error }) {
  if (error?.status === 429 || error?.status >= 500 || error?.name === 'AuthRetryableFetchError') throw new RequestError(503);
  if (error || !data) throw new RequestError(401);
  return data;
}

async function authenticate(req, { auth, issuer }, sensitive) {
  if (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) throw new RequestError(403);
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.authorization)?.[1];
  if (!token || token.length > 12_288) throw new RequestError(401);
  const { claims } = unwrap(await auth.getClaims(token));
  if (claims?.iss !== issuer || claims.aud !== 'authenticated' || claims.role !== 'authenticated' ||
      claims.is_anonymous || !UUID.test(claims.sub) || !UUID.test(claims.session_id) ||
      !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000) throw new RequestError(401);
  if (sensitive) {
    const { user } = unwrap(await auth.getUser(token));
    if (user?.id !== claims.sub || user.is_anonymous) throw new RequestError(401);
  }
  return [claims.sub, claims.session_id];
}

// Only after normal session and IAM approval. Use the same user-scoped RPC
// as the browser, never a service credential or the IAM database role.
async function openingProfile(req, services, id) {
  try {
    const response = await fetch(services.url + '/rest/v1/rpc/eagle_team_profile', {
      method: 'POST', headers: { apikey: services.key, Authorization: req.headers.authorization,
        'Content-Type': 'application/json' },
      body: '{}', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return undefined;
    const value = await response.json();
    if (value === null) return null;
    if (value?.id === id && typeof value.username === 'string' && value.username.length <= 41)
      return { id, username: value.username };
  } catch { /* Older deployments and unavailable RPCs fall back to AccountGate. */ }
}

async function jsonBody(req, limit) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RequestError(415);
  if (Number(req.headers['content-length']) > limit) throw new RequestError(413);
  let body;
  try {
    // Vercel can supply a parsed body. Node and Vite use the request stream.
    body = req.body;
    if (body === undefined) {
      const chunks = [];
      let total = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        total += chunk.length;
        if (total > limit) throw new RequestError(413);
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }
    if (Buffer.isBuffer(body) || typeof body === 'string') {
      if (Buffer.byteLength(body) > limit) throw new RequestError(413);
      body = JSON.parse(body.toString());
    }
    const bytes = Buffer.byteLength(JSON.stringify(body));
    if (bytes > limit) throw new RequestError(413);
    return { body, bytes };
  } catch (error) {
    throw error instanceof RequestError ? error : new RequestError(400);
  }
}

async function commandBody(req, monitor = false) {
  const channel = req.headers['x-eagle-sync'];
  const limit = channel === 'workspace' || channel === 'journal' || channel === 'builder' ? MAX_WORKSPACE_BYTES : channel === '1' ? MAX_SYNC_BYTES : MAX_BODY_BYTES;
  const { body, bytes } = await jsonBody(req, limit);
  const actionLimit = body?.action === 'workspaceWrite' || body?.action === 'journalWrite' || body?.action === 'builderWrite' ? MAX_WORKSPACE_BYTES
      : body?.action === 'syncWrite' ? MAX_SYNC_BYTES : MAX_BODY_BYTES;
  if (bytes > Math.min(limit, actionLimit)) throw new RequestError(413);
  if (monitor) {
    const events = deliveries(body);
    if (!events) throw new RequestError(400);
    return events;
  }
  const journal = JOURNAL.has(body?.action);
  const builder = BUILDER.has(body?.action);
  if (builder || journal || WORKSPACE.has(body?.action)) {
    if (channel !== (builder ? 'builder' : journal ? 'journal' : 'workspace') || typeof body.accountId !== 'string' || !UUID.test(body.accountId))
      throw new RequestError(400);
    if (body.action === 'workspacePull' || body.action === 'journalPull' || body.action === 'builderPull') {
      if ((body.generation !== undefined && (typeof body.generation !== 'string' || !UUID.test(body.generation))) ||
          (body.afterRev !== undefined && (!Number.isSafeInteger(body.afterRev) || body.afterRev < 0)))
        throw new RequestError(400);
    } else {
      if (typeof body.commandId !== 'string' || !UUID.test(body.commandId) ||
          typeof body.generation !== 'string' || !UUID.test(body.generation) ||
          !Number.isSafeInteger(body.expectedRev) || body.expectedRev < 0 ||
          !body.changes || typeof body.changes !== 'object' || Array.isArray(body.changes)) throw new RequestError(400);
      const entries = Object.entries(body.changes);
      if (entries.length > 4096) throw new RequestError(413);
      if (!entries.length || entries.some(([key, value]) =>
          /^(journal|notes)\./.test(key) !== journal || /^builder\./.test(key) !== builder ||
          /^(journal|notes|builder)\.$/.test(key) ||
          !/^[a-z][A-Za-z0-9._:-]{0,199}$/.test(key) ||
          typeof value !== 'object' || Array.isArray(value))) throw new RequestError(400);
    }
    return body;
  }
  if (channel === 'journal' || channel === 'builder') throw new RequestError(400);
  if (SYNC.has(body?.action)) {
    if (typeof body.accountId !== 'string' || !UUID.test(body.accountId)) throw new RequestError(400);
    if (body.action === 'syncWrite' && (typeof body.commandId !== 'string' || !UUID.test(body.commandId) ||
        typeof body.generation !== 'string' || !UUID.test(body.generation) ||
        typeof body.key !== 'string' || !/^[a-z][a-z0-9._:-]{0,127}$/.test(body.key) ||
        !Number.isSafeInteger(body.expectedRev) || body.expectedRev < 0 ||
        typeof body.value !== 'object' || Array.isArray(body.value))) throw new RequestError(400);
    return body;
  }
  if (body?.action === 'recoverTeam') {
    if (channel !== undefined || !['teamId', 'targetId', 'previousOwnerId', 'commandId'].every(key =>
      typeof body[key] === 'string' && UUID.test(body[key])) ||
      !Number.isSafeInteger(body.expectedRev) || body.expectedRev < 1) throw new RequestError(400);
    return body;
  }
  if (!READS.has(body?.action) && !(MUTATIONS.has(body?.action) && typeof body.commandId === 'string' && UUID.test(body.commandId))) {
    throw new RequestError(400);
  }
  return body;
}

function usernameLoginAddress(req, hosted) {
  // The platform overwrites this header. Running directly uses the socket peer.
  const source = hosted ? req.headers['x-vercel-forwarded-for'] : req.socket.remoteAddress;
  return typeof source === 'string' && isIP(source) ? source : null;
}

async function signInWithUsername(req, res, services, hosted, fetchPassword) {
  const site = req.headers['sec-fetch-site'];
  const protocol = hosted || req.socket.encrypted ? 'https:' : 'http:';
  if ((site && site !== 'same-origin') || req.headers.origin !== protocol + '//' + req.headers.host)
    return fail(res, 403);
  if (req.method !== 'POST') return fail(res, 405);
  if (req.headers['x-eagle-sync'] !== undefined) return fail(res, 400);

  const { body } = await jsonBody(req, 3072);
  const username = typeof body?.username === 'string' ? normalizeTeamUsername(body.username) : undefined;
  const password = body?.password;
  if (!username || typeof password !== 'string' || password.length === 0 || Buffer.byteLength(password) > 1024)
    return fail(res, 400);

  const candidateSql = 'WITH role AS MATERIALIZED (SELECT 1' + roleGuard + ') ' +
    'SELECT candidate.* FROM role CROSS JOIN LATERAL eagle_login.username_candidate($1, $2::inet) candidate';
  const { allowed, email } = await read(services.pool, [username, usernameLoginAddress(req, hosted)], candidateSql);
  if (allowed !== true) return fail(res, 429);
  // Unknown and ineligible handles take the same Auth path and return the same error.
  const upstream = await fetchPassword(services.issuer + '/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: services.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email ?? randomUUID() + '@signin.invalid', password }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  });
  if (upstream.status === 429) return fail(res, 429);
  if (upstream.status >= 500) return fail(res, 503);
  if (!upstream.ok || typeof email !== 'string') return fail(res, 401);
  const { access_token, refresh_token } = await upstream.json();
  if (typeof access_token !== 'string' || typeof refresh_token !== 'string' || !access_token || !refresh_token)
    return fail(res, 503);
  return respond(res, 200, { access_token, refresh_token });
}

// A role mismatch yields no context row, so no IAM function can run.
const contextSql =
  "SELECT set_config('eagle.actor_id', $1, true), set_config('eagle.session_id', $2, true)";
const roleGuard =
  " FROM pg_catalog.pg_roles " +
  "WHERE rolname = current_user AND current_user = 'eagle_api' AND session_user = current_user AND NOT rolsuper AND NOT rolbypassrls";

// Each read uses a fresh snapshot in one implicit transaction. The materialized
// row sets the transaction-local identity before the outer SELECT evaluates IAM.
// Neither the identity nor an authorization decision is reused by the next call.
const readContext = 'WITH actor AS MATERIALIZED (' + contextSql + roleGuard + ') SELECT ';
const marketSql = readContext + 'iam.can_access() AS allowed FROM actor';
const stateSql = readContext + 'iam.access_state() AS data FROM actor';

async function read(pool, identity, sql) {
  const { rows } = await pool.query(sql, identity);
  if (rows.length !== 1) throw new RequestError(503);
  return rows[0];
}

// Commands can wait on locks. Start their server-side timeout before dispatch
// and keep a listener while the connection is checked out of the pool.
async function command(pool, identity, body) {
  const sync = SYNC.has(body.action);
  const workspace = WORKSPACE.has(body.action);
  const journal = JOURNAL.has(body.action);
  const builder = BUILDER.has(body.action);
  if ((sync || workspace || journal || builder) && body.accountId !== identity[0]) throw new RequestError(403);
  const client = await pool.connect();
  let discard = false;
  const broken = () => { discard = true; };
  client.on('error', broken);
  try {
    // The session recheck after waiting for locks needs a fresh snapshot.
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const context = await client.query(contextSql + ", set_config('statement_timeout', '5000', true)" + roleGuard, identity);
    if (context.rowCount !== 1) throw new RequestError(503);
    const sql = body.action === 'recoverTeam' ? 'SELECT iam.team_recovery($1::jsonb) AS data'
      : body.action === 'listAccounts' && body.includeRecovery === true
      ? "SELECT jsonb_build_object('users',iam.command($1::jsonb),'teams',iam.team_recovery($1::jsonb)) AS data"
      : builder ? 'SELECT persistence.builder($1::jsonb) AS data'
      : journal ? 'SELECT persistence.journal($1::jsonb) AS data'
      : workspace ? 'SELECT persistence.workspace($1::jsonb) AS data'
      : sync ? 'SELECT persistence.sync($1::jsonb) AS data' : 'SELECT iam.command($1::jsonb) AS data';
    const { rows } = await client.query(sql, [body]);
    if (discard) throw new RequestError(503);
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    if (!discard) {
      try { await client.query('ROLLBACK'); } catch { discard = true; }
    }
    throw error;
  } finally {
    client.off('error', broken);
    client.release(discard);
  }
}

export function createAccessGate(env = process.env, {
  createAuth = createClient, createPool = config => new Pool(config), fetchPassword = fetch, required = false,
} = {}) {
  const accessOnly = env.EAGLE_ACCESS_PREVIEW_ONLY === '1';
  const enabled = !accessOnly && env.EAGLE_MONITOR_ENABLED === '1';
  let services;
  try {
    const config = accessConfig(env);
    if (!config && !required && env.EAGLE_ACCESS_ENV === 'local') return {
      handle: (_req, res) => fail(res, 404),
      allowData: (req, res) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
        /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host) || fail(res, 403),
      close() {},
    };
    if (config) services = configure(config, createAuth, createPool);
  } catch { /* fail closed without logging credentials */ }
  if (!services) console.error('Incomplete or invalid Eagle access configuration');
  async function write(identity,events) {
    const result = await read(services.pool, [...identity, JSON.stringify(events)],
      readContext + 'iam.monitor_record($3::jsonb) AS data FROM actor');
    if (result.data !== true) throw new RequestError(503);
  }
  const reporter = enabled && services ? createReporter(write) : null;
  return {
    async monitor(req,res) {
      if (!services || accessOnly) return fail(res,503);
      if (req.url.includes('?') || req.headers['x-eagle-sync'] !== undefined) return fail(res,400);
      if (!['GET','POST'].includes(req.method)) return fail(res,405);
      try {
        const identity = await authenticate(req,services,req.method === 'GET');
        if (req.method === 'GET') {
          const row = await read(services.pool,identity,stateSql);
          const account = row.data?.account;
          if (account?.status !== 'active' || !['owner','admin'].includes(account.role)) return fail(res,403);
          if (!reporter) return fail(res,503);
          const page = req.headers['x-eagle-warehouse-page'];
          if (page !== undefined) {
            if (!/^(0|[1-9]\d{0,2})$/.test(page)) return fail(res,400);
            try { return respond(res,200,await warehouseAdmin(env, Number(page))); }
            catch { return fail(res,503); }
          }
          const {data} = await read(services.pool,identity,readContext + 'iam.monitor_read() AS data FROM actor');
          if (!Array.isArray(data)) return fail(res,503);
          return respond(res,200,{now:Date.now(),samples:data});
        }
        if (!reporter) return fail(res,503);
        const events = await commandBody(req,true);
        if (!reporter.admit(identity[0])) return fail(res,429);
        await write(identity,events);
        return res.writeHead(204,{'Cache-Control':'private, no-store'}).end();
      } catch (error) { return fail(res,statusOf(error)); }
    },
    async handle(req, res) {
      if (!services) return fail(res, 503);
      if (!['GET', 'POST'].includes(req.method)) return fail(res, 405);
      if (req.url.includes('?')) return fail(res, 400);
      try {
        if (req.headers['x-eagle-sign-in'] === 'username')
          return await signInWithUsername(req, res, services, env.VERCEL === '1', fetchPassword);
        const started = performance.now();
        const identity = await authenticate(req, services, true);
        const authenticated = performance.now();
        const row = req.method === 'POST'
          ? await command(services.pool, identity, await commandBody(req))
          : await read(services.pool, identity, stateSql);
        const queried = performance.now();
        if (!row?.data) return fail(res, 503);
        if (reporter) {
          res.setHeader('X-Eagle-Monitor','1');
          const source = req.method === 'GET' ? 'auth' : req.headers['x-eagle-sync'] ? 'storage' : null;
          if (source && (source === 'storage' || row.data.account?.status === 'active')) {
            reporter.report(identity,[{source,state:'ok',origin:'upstream'}],200,performance.now()-started);
          }
        }
        const account = row.data.account;
        if (req.method === 'GET' && req.headers['x-eagle-opening'] === '1' &&
            account?.status === 'active' && account.id === identity[0] && !accessOnly) {
          const checked = performance.now();
          const openingProfileValue = await openingProfile(req, services, identity[0]);
          if (env.EAGLE_ACCESS_ENV === 'staging') {
            res.setHeader('Server-Timing', 'access;dur=' + (checked - started).toFixed(1) +
              ', profile;dur=' + (performance.now() - checked).toFixed(1) +
              ', auth;dur=' + (authenticated - started).toFixed(1) +
              ', account;dur=' + (queried - authenticated).toFixed(1));
          }
          return respond(res, 200, { ...row.data, openingProfile: openingProfileValue });
        }
        respond(res, 200, row.data);
      } catch (error) {
        return fail(res, statusOf(error));
      }
    },
    async allowData(req, res) {
      if (!services) return fail(res, 503);
      try {
        const start = performance.now();
        const identity = await authenticate(req, services, false);
        const authenticated = performance.now();
        if (res.destroyed || res.writableEnded) return false;
        const row = await read(services.pool, identity, marketSql);
        if (res.destroyed || res.writableEnded) return false;
        if (row?.allowed !== true) return fail(res, 403);
        // A private identity preview must not reach even a local market handler.
        if (accessOnly) return fail(res, 503);
        req.eaglePrivate = true;
        if (reporter && req.url?.startsWith('/api/research?')) {
          req.monitorSentiment = async () => {
            const {rows} = await services.pool.query('select eagle_checks.sentiment() as reading');
            return rows[0]?.reading;
          };
        }
        if (env.EAGLE_ACCESS_ENV === 'staging' && req.headers['x-eagle-perf'] === '1') {
          res.eagleGate = 'claims;dur=' + (authenticated - start).toFixed(1) +
            ', iam;dur=' + (performance.now() - authenticated).toFixed(1);
          res.eagleOrigin = req.headers['x-eagle-origin'] === '1';
          res.setHeader('Server-Timing', res.eagleGate);
        }
        reporter?.observe(req,res,identity);
        return true;
      } catch (error) {
        return fail(res, statusOf(error));
      }
    },
    close: () => services?.pool.end(),
  };
}
