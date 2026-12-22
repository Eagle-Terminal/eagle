// Offline preflight. Pass the intended target separately from the configuration
// being checked. No dotenv files, DNS lookups, connections or client creation.
import { accessConfig } from '../server/accessConfig.mjs';
import { historyServiceUrl } from '../server/historyProxy.mjs';

const publicAccess = new Set(['VITE_EAGLE_SUPABASE_URL', 'VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY']);
const clientPrefix = /^(?:VITE|NEXT_PUBLIC|REACT_APP|NUXT_PUBLIC|PUBLIC)_/i;
const vercelMetadata = new Set([
  'VERCEL_PROJECT_ID', 'VERCEL_DEPLOYMENT_ID', 'VERCEL_OBSERVABILITY_CLIENT_CONFIG',
  'VERCEL_ENV', 'VERCEL_TARGET_ENV', 'VERCEL_URL', 'VERCEL_BRANCH_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_HASH_SALT',
  'VERCEL_GIT_PROVIDER', 'VERCEL_GIT_REPO_SLUG', 'VERCEL_GIT_REPO_OWNER', 'VERCEL_GIT_REPO_ID',
  'VERCEL_GIT_COMMIT_REF', 'VERCEL_GIT_COMMIT_SHA', 'VERCEL_GIT_COMMIT_MESSAGE', 'VERCEL_GIT_COMMIT_AUTHOR_LOGIN',
  'VERCEL_GIT_COMMIT_AUTHOR_NAME', 'VERCEL_GIT_PREVIOUS_SHA', 'VERCEL_GIT_PULL_REQUEST_ID',
]);

function publicSettingIssues(env, config) {
  const credentials = [
    env.EAGLE_DATABASE_URL, config?.pg.password, env.EAGLE_DATABASE_CA,
    env.EAGLE_HISTORY_TOKEN, env.EAGLE_METRICS_REMOTE_TOKEN,
  ].filter(Boolean);
  const issues = new Set();
  for (const name of Object.keys(env)) {
    if (!clientPrefix.test(name)) continue;
    if (!publicAccess.has(name) && !vercelMetadata.has(name.replace(clientPrefix, ''))) {
      // Only identify conventional platform variable names. Never log values.
      const label = /^(VITE|NEXT_PUBLIC|REACT_APP|NUXT_PUBLIC|PUBLIC)_VERCEL_[A-Z][A-Z_]{1,60}$/.test(name) ? ' (' + name + ')' : '';
      issues.add('Variável pública não permitida' + label + '.');
    }
    if (credentials.some(secret => env[name] === secret || (secret.length >= 8 && env[name]?.includes(secret)))) {
      issues.add('Credencial privada em variável pública.');
    }
  }
  return [...issues];
}

function remoteOrigin(value) {
  try {
    const url = historyServiceUrl(value);
    // The proxy also accepts local test addresses. A release needs the HTTPS
    // origin of a remote service, with no userinfo, path, query or fragment.
    if (!/^https:\/\/[^\s\\/?#@]+\/?$/i.test(value)) return null;
    const host = url.hostname;
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(host) ||
        /\.(?:localhost|local|internal)$/.test(host)) return null;
    return url.origin;
  } catch { return null; }
}

function serviceToken(value) {
  // Match the proxy's minimum and require a single Bearer credential. Catch
  // obvious filler, without claiming to measure the randomness of a secret.
  return typeof value === 'string' && value.length >= 32 && /^[\w.~+/-]+=*$/.test(value) &&
    new Set(value).size >= 8 && !/^(?:sb_|change[-_]?me|replace[-_]?me|placeholder)/i.test(value);
}

export function verifyReleaseEnvironment(target, env) {
  const issues = [];
  // The deploy target must be supplied by Vercel, not inferred from the
  // credentials under test. Manual checks use an explicit intended target.
  if (target === 'vercel') {
    if (env.VERCEL_ENV === 'production') target = 'production';
    else if (env.VERCEL_ENV === 'preview') target = 'staging';
    else return { ok: false, issues: ['VERCEL_ENV ausente ou incompatível com a publicação.'] };
  }
  if (!['staging', 'production'].includes(target)) {
    return { ok: false, issues: ['Uso: node scripts/verify-release-environment.mjs staging|production|vercel'] };
  }
  if (env.EAGLE_ACCESS_ENV !== target) issues.push('EAGLE_ACCESS_ENV diverge do destino solicitado.');
  let config;
  try { config = accessConfig(env); } catch { /* Never print parser diagnostics. */ }
  if (!config) issues.push('Confira o ambiente da Vercel, o projeto Supabase e a conexão de eagle_api.');
  issues.push(...publicSettingIssues(env, config));

  if (target === 'staging' && env.EAGLE_ACCESS_PREVIEW_ONLY === '1') {
    if (Object.keys(env).some(name => /^(EAGLE_(HISTORY_|METRICS_)|ALPACA_|FMP_API_KEY$|MASSIVE_API_KEY$)/.test(name))) {
      issues.push('A prévia de contas deve ficar sem serviços e credenciais de mercado.');
    }
    return { ok: issues.length === 0, issues };
  }

  const history = remoteOrigin(env.EAGLE_HISTORY_REMOTE_URL);
  const metrics = remoteOrigin(env.EAGLE_METRICS_REMOTE_URL);
  if (!history) issues.push('EAGLE_HISTORY_REMOTE_URL exige uma origem HTTPS remota.');
  if (!metrics) issues.push('EAGLE_METRICS_REMOTE_URL exige uma origem HTTPS remota.');
  if ((history && history === metrics) || [history, metrics].includes(config?.url)) {
    issues.push('Supabase, histórico e métricas exigem origens distintas.');
  }
  const historyToken = env.EAGLE_HISTORY_TOKEN;
  const metricsToken = env.EAGLE_METRICS_REMOTE_TOKEN;
  if (!serviceToken(historyToken)) issues.push('EAGLE_HISTORY_TOKEN ausente ou fraco.');
  if (!serviceToken(metricsToken)) issues.push('EAGLE_METRICS_REMOTE_TOKEN ausente ou fraco.');
  if ((historyToken && historyToken === metricsToken) || (config && [historyToken, metricsToken].includes(config.pg.password))) {
    issues.push('Banco, histórico e métricas exigem credenciais distintas.');
  }
  return { ok: issues.length === 0, issues };
}

if (import.meta.main) {
  const report = verifyReleaseEnvironment(process.argv.length === 3 ? process.argv[2] : undefined, process.env);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
