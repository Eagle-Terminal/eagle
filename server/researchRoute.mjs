import { createHash } from 'node:crypto';
import { validCalendarDate } from '../src/dashboard/calendarDates.ts';
import snapshots from './researchSnapshots.json' with { type: 'json' };

export const feeds = [
  { url: 'https://www.federalreserve.gov/feeds/press_all.xml', source: 'Federal Reserve', region: 'US' },
  { url: 'https://www.ecb.europa.eu/rss/press.html', source: 'ECB', region: 'EU' },
];
export const aaiiUrl = 'https://www.aaii.com/sentimentsurvey/sent_results';
export const fearGreedUrl = 'https://feargreedflow.com/api/fear-greed';
export const beaUrl = 'https://apps.bea.gov/API/signup/release_dates.json';
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const entities = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"', nbsp: ' ' };
const text = value => value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '')
  .replace(/&([a-z]+|#\d+|#x[0-9a-f]+);/gi, (whole, entity) => {
    if (Object.hasOwn(entities, entity)) return entities[entity];
    if (!entity.startsWith('#')) return whole;
    const point = entity.startsWith('#x') ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  }).replace(/\s+/g, ' ').trim();

function rssField(item, name) {
  return text(item.match(new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>', 'i'))?.[1] ?? '');
}

export function macroHeadlines(xml, { url, source, region }) {
  const origin = new URL(url).origin;
  if (!/<rss[\s>]/i.test(xml)) throw new Error('Invalid central-bank RSS');
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 40).flatMap(([, item]) => {
    const title = rssField(item, 'title').slice(0, 240);
    const rawLink = rssField(item, 'link');
    const at = Date.parse(rssField(item, 'pubDate'));
    if (!title || !rawLink || !Number.isFinite(at)) return [];
    let link;
    try { link = new URL(rawLink, origin); } catch { return []; }
    if (link.origin !== origin || link.href.length > 500) return [];
    return [{
      id: createHash('sha256').update(link.href).digest('hex'),
      title, at: new Date(at).toISOString(), link: link.href, source, region,
      feed: 'macro', group: 'central-banks', symbols: [],
    }];
  });
}

export function aaiiSurveys(html, now = new Date()) {
  const table = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].find(([, body]) =>
    /Reported Date/.test(body) && /Bullish/.test(body) && /Neutral/.test(body) && /Bearish/.test(body));
  if (!table) throw new Error('AAII report table missing');
  const reports = new Map();
  for (const [, body] of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => text(cell));
    const date = row[0]?.match(/^([A-Z][a-z]{2})\s+(\d{1,2})(?:,?\s+(\d{4}))?$/);
    if (row.length !== 4 || !date || !row.slice(1).every(value => /^\d{1,3}(?:\.\d+)?%$/.test(value))) continue;
    const month = months.indexOf(date[1]);
    const day = Number(date[2]);
    if (month < 0 || day < 1 || day > 31) continue;
    const year = date[3] ? Number(date[3]) : now.getUTCFullYear();
    let stamp = new Date(Date.UTC(year, month, day));
    if (!date[3] && stamp.getTime() > now.getTime()) stamp = new Date(Date.UTC(year - 1, month, day));
    if (stamp.getUTCMonth() !== month || stamp.getTime() > now.getTime()) continue;
    const [bullish, neutral, bearish] = row.slice(1).map(value => Number(value.slice(0, -1)));
    if (Math.abs(bullish + neutral + bearish - 100) > 0.21 || [bullish, neutral, bearish].some(value => value > 100)) continue;
    const iso = stamp.toISOString().slice(0, 10);
    reports.set(iso, { date: iso, bullish, neutral, bearish });
  }
  if (!reports.size) throw new Error('AAII feed returned no surveys');
  return [...reports.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function beaSchedule(payload) {
  const events = new Map();
  for (const [name, entry] of Object.entries(payload ?? {})) {
    if (!name || !Array.isArray(entry?.release_dates)) continue;
    for (const release of entry.release_dates) {
      if (typeof release !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(release)) continue;
      const time = Date.parse(release);
      if (!Number.isFinite(time)) continue;
      const id = createHash('sha256').update(time + '|' + name).digest('hex');
      events.set(id, { id, time, name, country: 'US' });
    }
  }
  if (!events.size) throw new Error('Empty BEA calendar');
  return [...events.values()].sort((a, b) => a.time - b.time);
}

export function fearGreedSeries(payload) {
  if (!Array.isArray(payload?.dates) || !Array.isArray(payload?.values) || payload.dates.length !== payload.values.length)
    throw new Error('Invalid Fear & Greed dataset');
  const points = new Map();
  payload.dates.forEach((date, index) => {
    const score = payload.values[index];
    if (validCalendarDate(date) && Number.isFinite(score) && score >= 0 && score <= 100) points.set(date, { date, score });
  });
  if (!points.size) throw new Error('Empty Fear & Greed dataset');
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function download(fetch, url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!response.ok) throw Object.assign(new Error('Research feed returned HTTP ' + response.status), {status: response.status});
  const body = await response.text();
  if (body.length > 4_000_000) throw new Error('Research feed too large');
  return body;
}

export function createResearchRoute(fetch = globalThis.fetch) {
  const loaders = new Map([
    ['macro', { ttl: 300_000, load: async () => {
      const results = await Promise.allSettled(feeds.map(async config => {
        const items = macroHeadlines(await download(fetch, config.url), config);
        if (!items.length) throw new Error('Central-bank feed empty');
        return { items, source: config.source };
      }));
      const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      if (!loaded.length) throw new Error('No central-bank headlines available');
      return {
        items: [...new Map(loaded.flatMap(feed => feed.items.map(item => [item.id, item]))).values()]
          .sort((a, b) => b.at.localeCompare(a.at)),
        sources: loaded.map(feed => feed.source),
      };
    } }],
    ['aaii', { ttl: 3_600_000, load: async () => ({ series: aaiiSurveys(await download(fetch, aaiiUrl)) }) }],
    ['bea', { ttl: 3_600_000, load: async () => ({ source: 'BEA schedule',
      data: beaSchedule(JSON.parse(await download(fetch, beaUrl))) }) }],
    ['fear-greed', { ttl: 1_800_000, load: async () => ({ source: 'Feargreedflow',
      series: fearGreedSeries(JSON.parse(await download(fetch, fearGreedUrl))) }) }],
  ]);
  const cache = new Map();
  const inflight = new Map();
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': status === 200 && !req.eaglePrivate ? 'public, max-age=120' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const feed = new URL(req.url ?? '/', 'http://localhost').searchParams.get('feed');
    const loader = loaders.get(feed);
    if (!loader) return reply(400, { error: 'Invalid research feed' });
    // A verified, bounded worker copy keeps Vercel from retrying a blocked request for each visitor.
    if (feed === 'fear-greed' && req.monitorSentiment) {
      try {
        const reading = await req.monitorSentiment();
        if (reading?.series?.length && reading.at > Date.now() - 33 * 60_000) {
          const series = fearGreedSeries({dates:reading.series.map(r=>r.date),values:reading.series.map(r=>r.score)});
          if (Date.parse(series.at(-1).date) >= Date.now()-7*86400_000) {
            res.monitorProviders = [{source:'fear',state:'ok',origin:'cache',dataAt:Date.parse(series.at(-1).date)}];
            return reply(200,{source:'Feargreedflow',series});
          }
        }
      } catch { /* Missing worker, migration or database must never block the regular route. */ }
    }
    const saved = cache.get(feed);
    if (saved && saved.until > Date.now()) return reply(200, saved.body);
    if (feed==='fear-greed' && cache.get('blocked') > Date.now()) {
      if (saved && saved.until+86_400_000>Date.now()) return reply(200,{...saved.body,stale:true});
      return reply(200,{...snapshots[feed],stale:true,snapshot:true});
    }
    if (!inflight.has(feed)) inflight.set(feed, loader.load().then(body => {
      cache.set(feed, { body, until: Date.now() + loader.ttl });
      return body;
    }).finally(() => inflight.delete(feed)));
    try {
      const data = await inflight.get(feed);
      res.monitorFresh = true;
      return reply(200, data);
    } catch (error) {
      console.warn('Eagle research feed', feed, error.message);
      if (feed==='fear-greed') {
        res.monitorProviders = [{source:'fear',state:'error',origin:'upstream',code:error.status}];
        cache.set('blocked', Date.now()+1_800_000);
      }
      if (saved && saved.until + 86_400_000 > Date.now()) return reply(200, { ...saved.body, stale: true });
      if (Object.hasOwn(snapshots, feed)) return reply(200, { ...snapshots[feed], stale: true, snapshot: true });
      return reply(502, { error: 'Research feed unavailable' });
    }
  };
}
