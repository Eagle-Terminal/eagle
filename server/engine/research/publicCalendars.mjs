import { createHash } from 'node:crypto';
import { HISTORY_SEARCH, historySymbolFor } from '../../../src/chart/historyUniverse.ts';
import { validCalendarDate, isWeekday, shiftCalendarDays } from '../../../src/dashboard/calendarDates.ts';
import { validNaaimReports } from '../../../src/dashboard/naaimExposure.ts';

const digest = values => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const appTickers = new Map(HISTORY_SEARCH.map(({ alias, ticker }) => [alias ?? ticker, ticker]));
const appSymbol = symbol => appTickers.get(historySymbolFor(symbol));
const trim = value => typeof value === 'string' ? value.trim() : '';

function usDate(value) {
  const match = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(value);
  const iso = match && match[3] + '-' + match[1] + '-' + match[2];
  return validCalendarDate(iso) ? iso : undefined;
}

// Only the delayed table linked on the public NAAIM Exposure Index page.
export function delayedExposure(html) {
  const table = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].find(([, body]) =>
    /<th\b[^>]*>\s*Date\s*<\/th>\s*<th\b[^>]*>\s*NAAIM Number\s*<\/th>/i.test(body));
  if (!table) throw new Error('NAAIM table missing');
  const reports = new Map();
  for (const [, body] of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => cell.trim());
    if (!cells.length) continue;
    const date = usDate(cells[0]);
    if (!date || !/^-?\d+(\.\d+)?$/.test(cells[1])) throw new Error('Invalid NAAIM row');
    reports.set(date, { date, exposure: Number(cells[1]) });
  }
  const sorted = [...reports.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length || !validNaaimReports(sorted)) throw new Error('Invalid NAAIM data');
  return { source: 'NAAIM', delayed: true, reports: sorted };
}

function dollar(value) {
  const raw = trim(value).replaceAll(',', '');
  const match = /^(\()?(-?)\$(\d+(?:\.\d+)?)(\))?$/.exec(raw);
  if (!match || !!match[1] !== !!match[4]) return;
  const amount = Number(match[3]);
  if (Number.isFinite(amount)) return match[1] || match[2] ? -amount : amount;
}

export function nasdaqDay(payload, date) {
  const data = payload?.data;
  if (payload?.status?.rCode !== 200 || Date.parse(data?.asOf + ' UTC') !== Date.parse(date) ||
      !(data.rows === null || Array.isArray(data.rows))) throw new Error('Invalid Nasdaq calendar');
  return (data.rows ?? []).flatMap(row => {
    const symbol = appSymbol(row?.symbol);
    if (!symbol) return [];
    const eps = dollar(row.epsForecast), prior = dollar(row.lastYearEPS);
    const cap = dollar(row.marketCap);
    return [{
      date, symbol, company: trim(row.name) || symbol, certainty: 'Estimated',
      timing: row.time === 'time-pre-market' ? 'BMO' : row.time === 'time-after-hours' ? 'AMC' : 'TBD',
      marketCap: cap > 0 ? cap / 1e6 : undefined,
      estimate: eps === undefined ? undefined : { eps },
      priorYear: prior === undefined ? undefined : { eps: prior },
    }];
  });
}

export async function nasdaqWeek(monday, download) {
  const days = await Promise.allSettled(Array.from({ length: 5 }, async (_, i) => {
    const date = shiftCalendarDays(monday, i);
    return nasdaqDay(JSON.parse(await download('https://api.nasdaq.com/api/calendar/earnings?date=' + date)), date);
  }));
  const missing = days.flatMap((day, i) => day.status === 'rejected' ? [shiftCalendarDays(monday, i)] : []);
  if (missing.length === days.length) throw new Error('Nasdaq unavailable');
  return { source: 'Nasdaq', data: days.flatMap(day => day.status === 'fulfilled' ? day.value : []), missing };
}

const actions = new Map([['Upgrade', 'Upgrade'], ['Downgrade', 'Downgrade'], ['Initiated', 'Initiate'], ['Reiterated', 'Reiterate']]);
export function finvizRatings(html) {
  // Read only the published JSON for the two public screener views. Never evaluate page scripts.
  const scripts = html.matchAll(/<script\b[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of scripts) {
    const { blocks } = JSON.parse(body);
    if (!blocks?.ratings) continue;
    const days = [];
    for (const [ticker, rows] of Object.entries(blocks.ratings)) {
      const symbol = appSymbol(ticker);
      if (!symbol || !Array.isArray(rows)) continue;
      for (const row of rows) {
        const date = usDate(row?.date), action = actions.get(row?.action), firm = trim(row?.firm);
        if (!date || !isWeekday(date) || !action || !firm) continue;
        // The published fromRating contains the rating transition, toRating the USD target transition.
        const grades = trim(row.fromRating).split('→').map(trim);
        const targets = trim(row.toRating).split('→').map(dollar);
        const company = trim(blocks.profiles?.[ticker]?.company) || symbol;
        const id = digest([date, symbol, action, firm, grades, targets]);
        days.push({ date, row: { id, symbol, company, action, firm,
          ratingFrom: grades.at(-2) || undefined, ratingTo: grades.at(-1) || undefined,
          targetFrom: targets.at(-2), targetTo: targets.at(-1) } });
      }
    }
    return days;
  }
  throw new Error('Missing Finviz ratings');
}

export async function publicRatings(download) {
  const pages = await Promise.allSettled(['upgrades', 'downgrades'].map(async kind =>
    finvizRatings(await download('https://finviz.com/screener/stocks?v=340&s=n_' + kind))));
  const days = new Map();
  for (const result of pages) if (result.status === 'fulfilled') for (const { date, row } of result.value) {
    if (!days.has(date)) days.set(date, new Map());
    days.get(date).set(row.id, row);
  }
  if (!days.size) throw new Error('No current analyst ratings available');
  const data = [...days].sort(([a],[b]) => a.localeCompare(b)).map(([date, rows]) => ({ date, rows: [...rows.values()] }));
  return { source: 'Finviz · partial coverage', data };
}

const countries = new Map(Object.entries({
  USD: 'US', GBP: 'GB', NZD: 'NZ', JPY: 'JP', CHF: 'CH', CNY: 'CN', CAD: 'CA', AUD: 'AU', EUR: 'EU',
}));
const euroCountries = new Map(Object.entries({ German: 'DE', French: 'FR', Italian: 'IT', Spanish: 'ES' }));
function magnitude(value) {
  const match = /^(-?\d+(?:\.\d+)?)([%KMBT]?)$/.exec(trim(value));
  return match && Number.isFinite(Number(match[1])) ? { value: Number(match[1]), unit: match[2] } : undefined;
}

export function weeklyEconomics(rows) {
  if (!Array.isArray(rows)) throw new Error('Invalid economic releases');
  const events = new Map();
  for (const row of rows) {
    const name = trim(row?.title);
    const region = countries.get(row?.country);
    const country = region === 'EU' ? euroCountries.get(name.split(' ')[0]) ?? region : region;
    const impact = row?.impact;
    const time = Date.parse(row?.date);
    if (!country || !name || !['High', 'Medium', 'Low'].includes(impact) ||
        !/(?:Z|[+-]\d\d:\d\d)$/.test(row.date) || !Number.isFinite(time)) continue;
    const forecast = magnitude(row.forecast), previous = magnitude(row.previous);
    const unit = forecast?.unit ?? previous?.unit;
    const id = digest([time, country, name]);
    events.set(id, { id, time, name, country, impact, unit, forecast: forecast?.value,
      previous: previous?.unit === unit ? previous?.value : undefined });
  }
  return [...events.values()].sort((a, b) => a.time - b.time);
}
