import { createClient } from '@supabase/supabase-js';
import { Pool } from 'pg';

// Keep the lab and previous Eagle projects outside this deployment's trust boundary.
const PROJECT = 'fbslneizynkxartimtdw';
const ORIGIN = 'https://' + PROJECT + '.supabase.co';
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const MAX_BODY_BYTES = 16_384;
const READS = new Set(['changes', 'listAccounts', 'listInvites']);
const MUTATIONS = new Set(['acceptInvite', 'invite', 'cancelInvite', 'approve', 'suspend', 'revoke', 'setRole', 'updateProfile']);
const ENV_KEYS = ['VITE_EAGLE_SUPABASE_URL', 'VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY', 'EAGLE_DATABASE_URL', 'EAGLE_DATABASE_CA'];
export const ACCESS_MARKER = 'eagle-access.required';

function configuration(env) {
  const url = env.VITE_EAGLE_SUPABASE_URL;
  const key = env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY;
  if ((url !== ORIGIN && url !== ORIGIN + '/') || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return null;

  // Pass only parsed fields to pg. A connectionString containing sslmode can
  // overwrite pg's TLS settings, including certificate verification.
  const db = new URL(env.EAGLE_DATABASE_URL);
  const direct = db.hostname === 'db.' + PROJECT + '.supabase.co' && db.username === 'eagle_api';
  const pooler = /^aws-\d+-sa-east-1\.pooler\.supabase\.com$/.test(db.hostname) && db.username === 'eagle_api.' + PROJECT;
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || (!direct && !pooler) || !db.password ||
      db.pathname !== '/postgres' || !['', '5432', '6543'].includes(db.port) || db.hash ||
      (db.search && !['?sslmode=require', '?sslmode=verify-full'].includes(db.search))) return null;

  const ca = env.EAGLE_DATABASE_CA?.replaceAll('\\n', '\n');
  return {
    key,
    pg: {
      host: db.hostname, port: Number(db.port || 5432), database: 'postgres',
      user: db.username, password: decodeURIComponent(db.password),
      ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
      max: 4, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 10_000, allowExitOnIdle: true,
    },
  };
}

// Called before Vite exposes VITE_* to the client or writes a bundle.
// Never include the environment, URL parser error or credentials in logs.
function accessConfig(env) {
  if (Object.keys(env).some(key => /^VITE_EAGLE_(SUPABASE|DATABASE)_/.test(key) && !ENV_KEYS.includes(key))) {
    throw new Error('Unsupported public Eagle access variable');
  }
  if (!ENV_KEYS.some(key => env[key] !== undefined)) return null;
  try {
    const config = configuration(env);
    if (config) return config;
  } catch { /* redact URL errors */ }
  throw new Error('Incomplete or invalid Eagle access configuration');
}

export function validateAccessConfig(env) {
  return Boolean(accessConfig(env));
}

function configure({ key, pg }, createAuth, createPool) {
  const auth = createAuth(ORIGIN, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(8_000) }),
    },
  }).auth;
  const pool = createPool(pg);
  pool.on('error', () => console.error('Eagle access pool connection closed unexpectedly'));
  return { auth, pool };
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
  if (error?.code === '42501') return 403;
  if (['40001', '23505', 'PT409'].includes(error?.code)) return 409;
  if (/^22/.test(error?.code)) return 400;
  return 503;
}

function fail(res, status) {
  const codes = { 400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found',
    405: 'method_not_allowed', 409: 'conflict', 413: 'too_large', 415: 'invalid_media_type', 503: 'unavailable' };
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

async function authenticate(req, auth, sensitive) {
  if (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) throw new RequestError(403);
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.authorization)?.[1];
  if (!token || token.length > 12_288) throw new RequestError(401);
  const { claims } = unwrap(await auth.getClaims(token));
  if (claims?.iss !== ORIGIN + '/auth/v1' || claims.aud !== 'authenticated' || claims.role !== 'authenticated' ||
      claims.is_anonymous || !UUID.test(claims.sub) || !UUID.test(claims.session_id) ||
      !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000) throw new RequestError(401);
  if (sensitive) {
    const { user } = unwrap(await auth.getUser(token));
    if (user?.id !== claims.sub || user.is_anonymous) throw new RequestError(401);
  }
  return [claims.sub, claims.session_id];
}

async function commandBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RequestError(415);
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) throw new RequestError(413);
  let body;
  try {
    // Vercel can supply a parsed body. Node and Vite use the request stream.
    body = req.body;
    if (body === undefined) {
      const chunks = [];
      let total = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) throw new RequestError(413);
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }
    if (Buffer.isBuffer(body) || typeof body === 'string') body = JSON.parse(body.toString());
    if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) throw new RequestError(413);
  } catch (error) {
    throw error instanceof RequestError ? error : new RequestError(400);
  }
  if (!READS.has(body?.action) && !(MUTATIONS.has(body?.action) && typeof body.commandId === 'string' && UUID.test(body.commandId))) {
    throw new RequestError(400);
  }
  return body;
}

// Each operation, including market-data reads, must see a current Auth
// session and account. The SQL functions enforce that check inside this
// transaction. Local settings cannot follow a pooled connection to its next user.
async function query(pool, identity, sql, args = []) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const context = await client.query(
      "SELECT set_config('eagle.actor_id', $1, true), set_config('eagle.session_id', $2, true), " +
      "set_config('statement_timeout', '5000', true) FROM pg_catalog.pg_roles " +
      "WHERE rolname = current_user AND current_user = 'eagle_api' AND session_user = current_user AND NOT rolsuper AND NOT rolbypassrls",
      identity,
    );
    if (context.rowCount !== 1) throw new RequestError(503);
    const { rows } = await client.query(sql, args);
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function createAccessGate(env = process.env, {
  createAuth = createClient, createPool = config => new Pool(config), required = false,
} = {}) {
  let services;
  try {
    const config = accessConfig(env);
    if (!config && !required) return { handle: (_req, res) => fail(res, 404), allowData: () => true, close() {} };
    if (config) services = configure(config, createAuth, createPool);
  } catch { /* fail closed without logging credentials */ }
  if (!services) console.error('Incomplete or invalid Eagle access configuration');
  return {
    async handle(req, res) {
      if (!services) return fail(res, 503);
      if (!['GET', 'POST'].includes(req.method)) return fail(res, 405);
      if (req.url.includes('?')) return fail(res, 400);
      try {
        const identity = await authenticate(req, services.auth, true);
        const row = req.method === 'POST'
          ? await query(services.pool, identity, 'SELECT iam.command($1::jsonb) AS data', [await commandBody(req)])
          : await query(services.pool, identity, 'SELECT iam.access_state() AS data');
        if (!row?.data) return fail(res, 503);
        respond(res, 200, row.data);
      } catch (error) {
        return fail(res, statusOf(error));
      }
    },
    async allowData(req, res) {
      if (!services) return fail(res, 503);
      try {
        const identity = await authenticate(req, services.auth, false);
        const row = await query(services.pool, identity, 'SELECT iam.can_access() AS allowed');
        if (row?.allowed !== true) return fail(res, 403);
        req.eaglePrivate = true;
        return true;
      } catch (error) {
        return fail(res, statusOf(error));
      }
    },
    close: () => services?.pool.end(),
  };
}
