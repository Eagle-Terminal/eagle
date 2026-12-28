import { createHash } from 'node:crypto';
import { easternCalendarDate, isWeekday, shiftCalendarDays, validCalendarDate } from '../src/dashboard/calendarDates.ts';
import { HISTORY_SEARCH, historySymbolFor } from '../src/chart/historyUniverse.ts';

const aliases = new Map(HISTORY_SEARCH.map(({ ticker, alias }) => [alias ?? ticker, ticker]));
const dateOnly = value => typeof value === 'string' && validCalendarDate(value.slice(0, 10)) ? value.slice(0, 10) : undefined;
const number = value => Number.isFinite(value) ? value : undefined;
const trim = value => typeof value === 'string' ? value.trim() : '';
const hash = value => createHash('sha256').update(value).digest('hex');
const ticker = value => {
  const raw = trim(value);
  return historySymbolFor(raw) ? aliases.get(raw) ?? raw : undefined;
};

function earnings(rows) {
  return [...new Map(rows.flatMap(row => {
    const date = dateOnly(row?.date);
    const symbol = ticker(row?.symbol);
    if (!date || !symbol) return [];
    const figure = (eps, sales) => Number.isFinite(eps) || Number.isFinite(sales) ? { eps: number(eps), sales: number(sales) } : undefined;
    const actual = figure(row.epsActual, row.revenueActual);
    const event = { date, symbol, company: symbol, timing: 'TBD', certainty: actual ? 'Confirmed' : 'Estimated',
      estimate: figure(row.epsEstimated, row.revenueEstimated), actual };
    return [[date + '|' + symbol, event]];
  })).values()];
}

function economics(rows) {
  return [...new Map(rows.flatMap(row => {
    const name = trim(row?.event);
    const country = trim(row?.country).toUpperCase();
    const impact = trim(row?.impact);
    const time = typeof row?.date === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(row.date)
      ? Date.parse(row.date.replace(' ', 'T') + 'Z') : NaN;
    if (!name || !/^[A-Z]{2}$/.test(country) || !['High', 'Medium', 'Low'].includes(impact) || !Number.isFinite(time)) return [];
    const id = hash(time + '|' + country + '|' + name);
    return [[id, { id, time, name, country, impact, unit: trim(row.unit) || undefined,
      actual: number(row.actual), forecast: number(row.estimate), previous: number(row.previous) }]];
  })).values()];
}

const actions = { upgrade: 'Upgrade', downgrade: 'Downgrade', initiate: 'Initiate', initiation: 'Initiate',
  hold: 'Reiterate', maintain: 'Reiterate', reiterate: 'Reiterate' };
function ratings(rows) {
  const days = new Map();
  for (const row of rows) {
    const time = Date.parse(row?.publishedDate);
    const symbol = ticker(row?.symbol);
    const key = trim(row?.action).toLowerCase();
    const firm = trim(row?.gradingCompany);
    if (!Number.isFinite(time) || !symbol || !firm || !Object.hasOwn(actions, key)) continue;
    const date = easternCalendarDate(new Date(time));
    if (!isWeekday(date)) continue;
    const ratingFrom = trim(row.previousGrade) || undefined;
    const ratingTo = trim(row.newGrade) || undefined;
    const id = hash([date, symbol, firm, key, ratingFrom, ratingTo].join('|'));
    if (!days.has(date)) days.set(date, new Map());
    days.get(date).set(id, { id, symbol, company: symbol, firm, action: actions[key], ratingFrom, ratingTo });
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, rows: [...items.values()] }));
}

const routes = new Map([
  ['earnings', { name: 'earnings-calendar', ttl: 7_200_000, parse: earnings }],
  ['economic', { name: 'economic-calendar', ttl: 1_800_000, parse: economics }],
  ['ratings', { name: 'grades-latest-news', ttl: 1_800_000, parse: ratings }],
]);
export const isFmpResearchFeed = value => routes.has(value);

// The monitor must exercise the same plan entitlements and date window as the panels.
export function researchRequest(feed, key, date) {
  const today = easternCalendarDate(date);
  const from = shiftCalendarDays(today, -14);
  const to = shiftCalendarDays(today, 30);
  const url = new URL('/stable/' + routes.get(feed).name, 'https://financialmodelingprep.com');
  url.search = new URLSearchParams(feed === 'ratings' ? { apikey: key, page: '0', limit: '100' }
    : { apikey: key, from, to });
  return {url,from,to};
}

export function parseResearch(feed, rows) {
  return routes.get(feed).parse(rows.slice(0, 4000));
}

export function createFmpResearchRoute({ key = process.env.FMP_API_KEY, fetch = globalThis.fetch, now = () => new Date() } = {}) {
  const saved = new Map();
  const pending = new Map();
  const deniedUntil = new Map();
  async function load(feed) {
    const {url,from,to} = researchRequest(feed,key,now());
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000), redirect: 'error' });
    if (!response.ok) {
      if ([401, 402, 403, 429].includes(response.status)) deniedUntil.set(feed, {
        until: Date.now() + (response.status === 429 ? 600_000 : 3_600_000), status: response.status,
      });
      throw new Error('FMP research HTTP ' + response.status);
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Invalid FMP research response');
    return { source: 'FMP', data: parseResearch(feed, rows), ...(feed === 'ratings' ? {} : { from, to }) };
  }
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': status === 200 && !req.eaglePrivate ? 'public, max-age=120' : 'no-store',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const feed = new URL(req.url ?? '/', 'http://localhost').searchParams.get('feed');
    const config = routes.get(feed);
    if (!config) return reply(400, { error: 'Invalid FMP research feed' });
    if (!key) return reply(503, { reason: 'fmp-unconfigured' });
    const last = saved.get(feed);
    if (last && last.until > Date.now()) return reply(200, last.body);
    const denied = deniedUntil.get(feed);
    if (denied?.until > Date.now()) return last && last.until + 86_400_000 > Date.now()
      ? reply(200, { ...last.body, stale: true }) : reply(502, { reason: 'fmp-http-' + denied.status });
    if (denied) deniedUntil.delete(feed);
    if (!pending.has(feed)) pending.set(feed, load(feed).then(body => {
      saved.set(feed, { until: Date.now() + config.ttl, body });
      return body;
    }).finally(() => pending.delete(feed)));
    try {
      const fresh = await pending.get(feed);
      res.setHeader?.('X-Eagle-Source-Status','fresh');
      return reply(200, fresh);
    } catch {
      const status = deniedUntil.get(feed)?.status;
      return last && last.until + 86_400_000 > Date.now() ? reply(200, { ...last.body, stale: true }) :
        reply(502, { reason: status ? 'fmp-http-' + status : 'fmp-unavailable' });
    }
  };
}
