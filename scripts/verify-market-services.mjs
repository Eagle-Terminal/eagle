// Read-only compatibility check for the Eagle web proxy and its two services.
// Web checks require an anonymous rejection followed by an authenticated read.
// Pass a short-lived access token on stdin, never a service token or a password.
import { historyServiceUrl } from '../server/historyProxy.mjs';
import { HISTORY_INITIAL_BARS } from '../src/chart/historyUniverse.ts';

const symbols = ['AAPL', 'MSFT'];
const fields = ['price', 'sma9', 'sma50', 'rsi14'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Prevent accidental submission of service credentials. This is a local
// format check only. The API verifies the signature, issuer and current access.
function candidateSession(token) {
  if (typeof token !== 'string' || token.length > 12_288 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return false;
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return claims.role === 'authenticated' && claims.aud === 'authenticated' && !claims.is_anonymous &&
      Number.isSafeInteger(claims.exp) && claims.exp > Date.now() / 1000 &&
      [claims.sub, claims.session_id].every(id => /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id));
  } catch { return false; }
}

export async function verifyMarketServices(target, env, request = fetch, webSession) {
  const config = {
    history: [env.EAGLE_HISTORY_REMOTE_URL, env.EAGLE_HISTORY_TOKEN],
    metrics: [env.EAGLE_METRICS_REMOTE_URL, env.EAGLE_METRICS_REMOTE_TOKEN],
    web: [env.EAGLE_WEB_URL, webSession],
  };
  if (!Object.hasOwn(config, target)) throw Error('Use web, history ou metrics.');
  const [base, token] = config[target];
  if (!base || !token) throw Error('Configuração de destino incompleta.');
  if (target === 'web' && (!candidateSession(token) ||
      token === env.EAGLE_HISTORY_TOKEN || token === env.EAGLE_METRICS_REMOTE_TOKEN)) {
    throw Error('A verificação web exige uma sessão de teste.');
  }
  const origin = historyServiceUrl(base);
  const checks = [];
  let head;
  async function check(route, validate) {
    const url = new URL('/api/' + route, origin);
    const result = { route, ok: false };
    checks.push(result);
    try {
      if (target === 'web') {
        const anonymous = await request(url, {
          method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: {},
        });
        result.anonymous = anonymous.status;
        await anonymous.body?.cancel();
        if (anonymous.status !== 401 || anonymous.headers.get('WWW-Authenticate') !== 'Bearer') return;
      }
      const response = await request(url, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(90_000),
        headers: { Authorization: 'Bearer ' + token },
      });
      result.status = response.status;
      if (response.status !== 200) { await response.body?.cancel(); return; }
      if (target === 'web' && !response.headers.get('Cache-Control')?.split(',').some(v => v.trim().toLowerCase() === 'no-store')) {
        await response.body?.cancel();
        return;
      }
      const ttl = Number(response.headers.get('X-Eagle-History-TTL'));
      const value = await response.json();
      result.ok = Number.isSafeInteger(ttl) && ttl > 0 &&
        response.headers.get('X-Eagle-History-Cache') !== 'stale' && validate(value, result);
    } catch { result.error = 'Sem resposta válida.'; }
  }
  if (target !== 'metrics') {
    await check('chart-history?symbol=AAPL&interval=1D', (value, result) => {
      if (value?.symbol !== 'AAPL' || value.interval !== '1D' || !value.complete || value.stale ||
          !Array.isArray(value.bars) || value.bars.length !== HISTORY_INITIAL_BARS['1D']) return false;
      const last = value.bars.at(-1);
      if (!Number.isFinite(last?.close) || last.time !== Date.parse(value.session) / 1000) return false;
      result.bars = value.bars.length;
      head = { date: value.session, price: last.close, revision: value.revision ?? 0 };
      return true;
    });
    await check('chart-history?symbols=' + symbols.join(',') + '&interval=1D&fields=' + fields.join(','), (value, result) => {
      const rows = value?.rows;
      if (!Array.isArray(rows)) return false;
      result.rows = rows.length;
      return !!head && rows.length === symbols.length && symbols.every(symbol => {
        const row = rows.find(item => item?.symbol === symbol);
        return row?.asOf === head.date && fields.every(field => Number.isFinite(row.values?.[field])) &&
          (symbol !== 'AAPL' || (row.values.price === head.price && (row.revision ?? 0) === head.revision));
      });
    });
  }
  if (target !== 'history') {
    await check('metric-inputs?universe=1', (value, result) => {
      if (!record(value)) return false;
      result.classified = Object.keys(value).length;
      // An empty directory is a valid response for a new local installation,
      // but does not demonstrate that production classifications are present.
      return symbols.some(symbol => {
        const row = value[symbol];
        return record(row) && (['sector', 'industry'].some(k => typeof row[k] === 'string' && row[k].trim()) ||
          ['sp500', 'nasdaq100', 'dowJones', 'russell2000'].some(k => row[k] === 0 || row[k] === 1));
      });
    });
  }
  return { target, ok: checks.every(item => item.ok), checks };
}

if (import.meta.main) {
  try {
    const target = process.argv[2];
    let session = '';
    if (target === 'web') {
      if (process.stdin.isTTY) throw Error();
      for await (const chunk of process.stdin) {
        if (session.length + chunk.length > 12_290) throw Error();
        session += chunk;
      }
    }
    const report = await verifyMarketServices(target, process.env, fetch, session.trim());
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } catch {
    console.error('Configure o destino web, history ou metrics. Para web, forneça a sessão de teste por stdin.');
    process.exitCode = 1;
  }
}
