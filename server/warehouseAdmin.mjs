// The site may ask the configured history origin for a single page only, after the existing IAM administrator gate.
// Never forward a browser header, a client-selected origin or the upstream error body.
export async function warehouseAdmin(env, page, fetch = globalThis.fetch) {
  const token = env.EAGLE_HISTORY_TOKEN;
  if (!env.EAGLE_HISTORY_REMOTE_URL || !token || token.length < 32) throw new Error('Unavailable');
  const { historyServiceUrl, historyEnvironment } = await import('./historyProxy.mjs');
  const url = new URL('/stats/warehouse', historyServiceUrl(env.EAGLE_HISTORY_REMOTE_URL));
  url.searchParams.set('offset', String(page * 50));
  const environment = historyEnvironment(env);
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token, 'X-Eagle-Environment': environment },
    redirect: 'error', signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error('Unavailable');
  const data = await response.json();
  if (data?.environment !== environment || !Array.isArray(data.rows) || !data.traffic || !data.capacity ||
    !['off', 'initial', 'recurring'].includes(data.mode)) throw new Error('Invalid warehouse snapshot');
  // A service of an earlier version leaves the newer fields out.
  const { now, mode, configured, activity, problem, load, loadUnavailable, reviews, unverified, capacity, traffic, runner, progress, inventory, rows, growth } = data;
  return { now, mode, configured, activity, problem, load, loadUnavailable, reviews, unverified, capacity, traffic, runner, progress, inventory, rows, environment, growth };
}
