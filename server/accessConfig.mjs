import { accessConfig as publicConfig } from '../src/access/configuration.ts';

export const ACCESS_MARKER = 'eagle-access.required';
const PUBLIC = ['VITE_EAGLE_SUPABASE_URL', 'VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY'];
const SETTINGS = [...PUBLIC, 'EAGLE_DATABASE_URL', 'EAGLE_DATABASE_CA', 'EAGLE_STAGING_PROJECT_REF', 'EAGLE_ACCESS_PREVIEW_ONLY'];

function configuration(env) {
  const { EAGLE_ACCESS_ENV: target, EAGLE_STAGING_PROJECT_REF: stagingRef } = env;
  if (target !== 'production' && target !== 'staging') return null;
  const accessOnly = env.EAGLE_ACCESS_PREVIEW_ONLY;
  if (accessOnly !== undefined && (accessOnly !== '1' || target !== 'staging')) return null;
  const allowedDeployments = target === 'production' ? ['production'] : ['preview', 'staging'];
  for (const deployment of [env.VERCEL_ENV, env.VERCEL_TARGET_ENV]) {
    if (deployment !== undefined && !allowedDeployments.includes(deployment)) return null;
  }
  const config = publicConfig(env.VITE_EAGLE_SUPABASE_URL, env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY, target, stagingRef);
  if (typeof config === 'string') return null;
  const project = new URL(config.url).hostname.split('.')[0];

  // Pass only parsed fields to pg. A connectionString containing sslmode can
  // overwrite pg's TLS settings, including certificate verification.
  const db = new URL(env.EAGLE_DATABASE_URL);
  const direct = db.hostname === 'db.' + project + '.supabase.co' && db.username === 'eagle_api';
  const pooler = /^aws-\d+-sa-east-1\.pooler\.supabase\.com$/.test(db.hostname) && db.username === 'eagle_api.' + project;
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || (!direct && !pooler) || !db.password ||
      db.pathname !== '/postgres' || !['', '5432', '6543'].includes(db.port) || db.hash ||
      (db.search && !['?sslmode=require', '?sslmode=verify-full'].includes(db.search))) return null;

  const ca = env.EAGLE_DATABASE_CA?.replaceAll('\\n', '\n');
  return {
    ...config,
    pg: {
      host: db.hostname, port: Number(db.port || 5432), database: 'postgres',
      user: db.username, password: decodeURIComponent(db.password),
      ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
      max: 4, connectionTimeoutMillis: 5_000, query_timeout: 7_000, idleTimeoutMillis: 10_000, allowExitOnIdle: true,
    },
  };
}

export function accessConfig(env) {
  if (Object.keys(env).some(key => /^VITE_EAGLE_(SUPABASE|DATABASE)_/.test(key) && !PUBLIC.includes(key))) {
    throw new Error('Unsupported public Eagle access variable');
  }
  if (env.VERCEL === undefined && env.VERCEL_ENV === undefined && env.VERCEL_TARGET_ENV === undefined &&
      env.NODE_ENV !== 'production' && [undefined, 'local'].includes(env.EAGLE_ACCESS_ENV) &&
      SETTINGS.every(key => env[key] === undefined)) return null;
  try {
    const config = configuration(env);
    if (config) return config;
  } catch { /* Do not propagate URL parser errors containing credentials. */ }
  throw new Error('Incomplete or invalid Eagle access configuration');
}

export function validateAccessConfig(env) {
  return Boolean(accessConfig(env));
}
