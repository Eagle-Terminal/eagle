const endpoint = 'https://publicreporting.cftc.gov/resource/6dca-aqww.json';
const code = /^[A-Z0-9]{6}$/;
const dateField = 'report_date_as_yyyy_mm_dd';
const marketFields = 'cftc_contract_market_code,market_and_exchange_names';
const groups = {
  commercial: 'comm_positions',
  noncommercial: 'noncomm_positions',
  nonreportable: 'nonrept_positions',
};
const fields = [marketFields, dateField, ...Object.values(groups).flatMap(name => [name + '_long_all', name + '_short_all'])].join(',');
const ttl = 60 * 60_000;
const contractsCount = value => /^\d+$/.test(String(value ?? '')) ? Number(value) : NaN;

export function createCotRoute(fetch = globalThis.fetch) {
  const cache = new Map();
  const pending = new Map();
  async function rows(params) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000), redirect: 'error' });
    if (!response.ok) throw new Error('CFTC returned HTTP ' + response.status);
    const body = await response.json();
    if (!Array.isArray(body)) throw new Error('Invalid CFTC response');
    return body;
  }
  const market = row => ({ id: row.cftc_contract_market_code, name: String(row.market_and_exchange_names ?? '').trim().slice(0, 120) });
  async function load(id) {
    if (!id) {
      const recent = await rows({ $select: dateField, $order: dateField + ' DESC', $limit: '1' });
      const date = recent[0]?.[dateField];
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?$/.test(date)) throw new Error('Missing COT release');
      const list = await rows({ $select: marketFields, $where: `${dateField} = '${date}'`, $limit: '1000' });
      const contracts = [...new Map(list.map(market).filter(item => code.test(item.id) && item.name)
        .map(item => [item.id, item])).values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      if (!contracts.length) throw new Error('Missing COT contracts');
      return { contracts };
    }
    const { contracts } = await cached('');
    if (!contracts.some(item => item.id === id)) return null;
    const list = await rows({ $select: fields, $where: `cftc_contract_market_code = '${id}'`, $order: dateField + ' DESC', $limit: '520' });
    if (!list.length) return null;
    const reports = new Map();
    for (const row of list) {
      const date = row[dateField]?.slice(0, 10);
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || reports.has(date)) continue;
      const positions = Object.fromEntries(Object.entries(groups).map(([name, field]) => [name, {
        long: contractsCount(row[field + '_long_all']), short: contractsCount(row[field + '_short_all']),
      }]));
      if (Object.values(positions).every(position => Object.values(position).every(value => Number.isSafeInteger(value) && value >= 0))) {
        reports.set(date, { date, positions });
      }
    }
    return { ...market(list[0]), reports: [...reports.values()].sort((a, b) => a.date.localeCompare(b.date)) };
  }
  async function cached(key) {
    const saved = cache.get(key);
    if (saved && Date.now() < saved.until) return saved.body;
    if (!pending.has(key)) {
      if (key && pending.size >= 8) throw new Error('COT requests busy');
      pending.set(key, load(key).then(body => {
        if (body) {
          if (!cache.has(key) && cache.size >= 64) cache.delete(cache.keys().next().value);
          cache.set(key, { body, until: Date.now() + ttl });
        }
        return body;
      }).finally(() => pending.delete(key)));
    }
    return pending.get(key);
  }
  return async (req, res) => {
    const reply = (status, body) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': status === 200 && !req.eaglePrivate ? 'public, max-age=900' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(JSON.stringify(body));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const selected = new URL(req.url ?? '/', 'http://localhost').searchParams.get('market');
    if (selected !== null && !code.test(selected)) return reply(400, { error: 'Invalid CFTC market code' });
    const key = selected ?? '';
    try {
      const hit = Date.now() < cache.get(key)?.until;
      const body = await cached(key);
      if (body && !hit) res.monitorFresh=true;
      return body ? reply(200, body) : reply(404, { error: 'No COT reports for this contract' });
    } catch {
      const saved = cache.get(key);
      if (saved) res.setHeader?.('X-Eagle-Source-Status', 'stale');
      return saved ? reply(200, saved.body) : reply(502, { error: 'CFTC report unavailable' });
    }
  };
}
