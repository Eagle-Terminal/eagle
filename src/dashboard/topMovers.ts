import { calendarUTC, shiftCalendarDays, validCalendarDate } from './calendarDates.ts';

export const moverSessions = ['Pre', 'Regular', 'Post'] as const;
export type MoverSession = typeof moverSessions[number];
export type TopMoverQuote = {
  symbol: string;
  price: number;
  referenceClose: number;
  sentiment?: 'Bullish' | 'Bearish';
  catalyst?: string;
};
export type TopMoverDay = {
  date: string;
  updatedAt?: number;
  sessions: Partial<Record<MoverSession, TopMoverQuote[]>>;
};
export type TopMoversSettings = {
  session: 'All' | MoverSession;
  date?: string;
  sort: 'change-desc' | 'change-asc' | 'sentiment';
};

export const defaultTopMovers: TopMoversSettings = { session: 'All', sort: 'change-desc' };

export function validTopMoversSettings(settings: TopMoversSettings) {
  return !!settings && (settings.session === 'All' || moverSessions.includes(settings.session)) &&
    (settings.date === undefined || validCalendarDate(settings.date)) &&
    ['change-desc', 'change-asc', 'sentiment'].includes(settings.sort);
}

function validQuote(quote: TopMoverQuote) {
  return !!quote && typeof quote.symbol === 'string' && /^[A-Z0-9.-]{1,12}$/.test(quote.symbol) &&
    Number.isFinite(quote.price) && quote.price >= 0 && Number.isFinite(quote.referenceClose) && quote.referenceClose > 0 &&
    (quote.sentiment === undefined || quote.sentiment === 'Bullish' || quote.sentiment === 'Bearish') &&
    (quote.catalyst === undefined || typeof quote.catalyst === 'string');
}

export function validTopMoverDays(days: TopMoverDay[]) {
  return Array.isArray(days) && days.every(day => day && validCalendarDate(day.date) &&
    (day.updatedAt === undefined || Number.isSafeInteger(day.updatedAt) && day.updatedAt > 0 && day.updatedAt <= 8.64e15) &&
    day.sessions && typeof day.sessions === 'object' && !Array.isArray(day.sessions) &&
    Object.entries(day.sessions).every(([session, quotes]) => moverSessions.some(value => value === session) &&
      Array.isArray(quotes) && quotes.every(validQuote) && new Set(quotes.map(quote => quote.symbol)).size === quotes.length)) &&
    new Set(days.map(day => day.date)).size === days.length;
}

const easternCalendar = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function easternMoverDate(now = new Date()) {
  const values = easternCalendar.formatToParts(now);
  const read = (part: 'year' | 'month' | 'day') => values.find(item => item.type === part)?.value ?? '';
  return [read('year'), read('month'), read('day')].join('-');
}

export function moverDates(days: readonly string[], today: string, selected?: string) {
  const available = [...new Set(days.filter(day => day <= today))].sort();
  const date = selected && selected <= today ? selected : available.at(-1) ?? today;
  return { date, previous: available.findLast(day => day < date), next: available.find(day => day > date) };
}

export function topMoverRows(day: TopMoverDay | undefined, settings: TopMoversSettings) {
  if (!day) return [];
  const sessions = settings.session === 'All' ? moverSessions : [settings.session];
  const rows = sessions.flatMap(session => (day.sessions[session] ?? []).flatMap(quote => {
    const change = (quote.price - quote.referenceClose) / quote.referenceClose * 100;
    if (!change || !Number.isFinite(change)) return [];
    const sentiment = quote.sentiment ?? (change > 0 ? 'Bullish' : 'Bearish');
    return [{ ...quote, session, change, sentiment }];
  }));
  return rows.sort((a, b) => {
    if (settings.sort === 'sentiment') {
      if (a.sentiment !== b.sentiment) return a.sentiment === 'Bearish' ? -1 : 1;
      return a.sentiment === 'Bearish' ? a.change - b.change : b.change - a.change;
    }
    return settings.sort === 'change-asc' ? a.change - b.change : b.change - a.change;
  });
}


export function moverCalendarMonth(month: string) {
  const first = month.slice(0, 7) + '-01';
  const start = shiftCalendarDays(first, -calendarUTC(first).getUTCDay());
  return Array.from({ length: 42 }, (_, day) => shiftCalendarDays(start, day));
}
