/**
 * News: o que saiu, em duas pilhas que o usuário troca com um toque — macro, o que move
 * o mercado inteiro, e companies, o que move uma empresa. Cada pilha pode vir do mercado
 * todo ou só dos papéis de uma watchlist dele.
 */
import { easternCalendarDate } from './calendarDates.ts';

export type NewsFeed = 'macro' | 'companies';

export type NewsItem = {
  id: string;
  /** Quando saiu, em ISO. */
  at: string;
  title: string;
  /** De onde veio: agência, release, documento. */
  source: string;
  feed: NewsFeed;
  /** Os papéis que a notícia toca; é por aqui que a watchlist filtra. */
  symbols: string[];
  /** O assunto do macro: Rates, Inflation, Jobs... */
  topic?: string;
  link?: string;
};

export type NewsSettings = {
  feed: NewsFeed;
  /** 'all' = o mercado todo; senão, o id da watchlist. */
  scope: string;
};

export const NEWS_FEEDS: { id: NewsFeed; name: string }[] = [
  { id: 'macro', name: 'Macro' },
  { id: 'companies', name: 'Companies' },
];
export const NEWS_ALL = 'all';
export const MAX_NEWS = 120;
export const defaultNews: NewsSettings = { feed: 'macro', scope: NEWS_ALL };

export function validNewsFeed(value: unknown): value is NewsFeed {
  return value === 'macro' || value === 'companies';
}

export function validNews(value: unknown): value is NewsSettings {
  return !!value && typeof value === 'object'
    && validNewsFeed((value as NewsSettings).feed)
    && typeof (value as NewsSettings).scope === 'string'
    && (value as NewsSettings).scope.length > 0 && (value as NewsSettings).scope.length <= 64;
}

export function validNewsItems(value: unknown): value is NewsItem[] {
  return Array.isArray(value) && value.length <= MAX_NEWS
    && value.every(item => !!item && typeof item === 'object'
      && typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 64
      && typeof item.at === 'string' && !Number.isNaN(Date.parse(item.at))
      && typeof item.title === 'string' && item.title.length > 0 && item.title.length <= 240
      && typeof item.source === 'string' && item.source.length <= 48
      && validNewsFeed(item.feed)
      && Array.isArray(item.symbols) && item.symbols.every((symbol: unknown) => typeof symbol === 'string')
      && (item.topic === undefined || typeof item.topic === 'string' && item.topic.length <= 32)
      && (item.link === undefined || typeof item.link === 'string' && item.link.length <= 500))
    && new Set(value.map(item => item.id)).size === value.length;
}

/**
 * A pilha escolhida, da mais nova para a mais velha. Com uma watchlist, fica só o que
 * toca algum papel dela — no macro isso é o que bate nos papéis que ele segue.
 */
export function newsFor(items: NewsItem[], feed: NewsFeed, symbols?: string[]): NewsItem[] {
  const wanted = symbols && new Set(symbols.map(symbol => symbol.toUpperCase()));
  return items
    .filter(item => item.feed === feed
      && (!wanted || item.symbols.some(symbol => wanted.has(symbol.toUpperCase()))))
    .sort((first, second) => Date.parse(second.at) - Date.parse(first.at));
}

/** Há quanto tempo saiu, curto: 12m, 3h, 2d. */
export function newsAge(at: string, now: Date = new Date()) {
  const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** O dia do pregão a que a notícia pertence, para separar a lista. */
export const newsDay = (at: string) => easternCalendarDate(new Date(at));

export type NewsDay = { date: string; items: NewsItem[] };

/** A lista quebrada por dia, na ordem em que aparece. */
export function newsDays(items: NewsItem[]): NewsDay[] {
  const days: NewsDay[] = [];
  for (const item of items) {
    const date = newsDay(item.at);
    const last = days[days.length - 1];
    if (last?.date === date) last.items.push(item);
    else days.push({ date, items: [item] });
  }
  return days;
}
