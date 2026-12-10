/**
 * News: o que saiu, em duas pilhas que o usuário troca com um toque.
 *
 * Macro é mural de agência: manchete curta, hora com segundos, de onde no mundo veio e o
 * tamanho do baque. Não é notícia de empresa — é dado, banco central, juro, commodity,
 * câmbio e geopolítica —, então ela se filtra por prateleira, não por papel. Companies é
 * o contrário: a notícia é de uma empresa, e se filtra pelo mercado todo ou pela watchlist.
 */
import { easternCalendarDate } from './calendarDates.ts';

export type NewsFeed = 'macro' | 'companies';

/** O tamanho do baque: no mural, o que para a mesa vem marcado. */
export type NewsImpact = 'high' | 'medium' | 'low';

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
  /** A prateleira do mural: banco central, dado, juro, commodity, câmbio, geopolítica, mercado. */
  group?: string;
  /** De onde no mundo: US, EU, UK, JP, CN, Global. */
  region?: string;
  impact?: NewsImpact;
  /** O assunto em duas palavras: CPI, Payrolls, Earnings, Rating... */
  topic?: string;
  link?: string;
};

/** As prateleiras do mural de macro. */
export const NEWS_GROUPS = [
  { id: 'central-banks', name: 'Central banks' },
  { id: 'data', name: 'Economic data' },
  { id: 'rates', name: 'Rates & bonds' },
  { id: 'commodities', name: 'Commodities' },
  { id: 'fx', name: 'FX' },
  { id: 'geopolitics', name: 'Geopolitics' },
  { id: 'markets', name: 'Markets' },
];
export const newsGroupName = (id?: string) => NEWS_GROUPS.find(group => group.id === id)?.name;

export type NewsSettings = {
  feed: NewsFeed;
  /** Companies: 'all' = o mercado todo; senão, o id da watchlist. */
  scope: string;
  /** Macro: 'all', uma prateleira do mural ou — para quem quiser — o id de uma watchlist. */
  group: string;
};

export const NEWS_FEEDS: { id: NewsFeed; name: string }[] = [
  { id: 'macro', name: 'Macro' },
  { id: 'companies', name: 'Companies' },
];
export const NEWS_ALL = 'all';
export const MAX_NEWS = 120;
export const defaultNews: NewsSettings = { feed: 'macro', scope: NEWS_ALL, group: NEWS_ALL };

export function validNewsFeed(value: unknown): value is NewsFeed {
  return value === 'macro' || value === 'companies';
}

const validPick = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 64;

export function validNews(value: unknown): value is NewsSettings {
  return !!value && typeof value === 'object'
    && validNewsFeed((value as NewsSettings).feed)
    && validPick((value as NewsSettings).scope) && validPick((value as NewsSettings).group);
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
      && (item.group === undefined || typeof item.group === 'string' && item.group.length <= 32)
      && (item.region === undefined || typeof item.region === 'string' && item.region.length <= 12)
      && (item.impact === undefined || item.impact === 'high' || item.impact === 'medium' || item.impact === 'low')
      && (item.link === undefined || typeof item.link === 'string' && item.link.length <= 500))
    && new Set(value.map(item => item.id)).size === value.length;
}

export type NewsFilter = {
  /** Só o que toca algum destes papéis. */
  symbols?: string[];
  /** Só esta prateleira do mural. */
  group?: string;
};

/**
 * A pilha escolhida, da mais nova para a mais velha, passada pelo filtro que vale para ela:
 * prateleira no mural de macro, papéis da watchlist nas empresas.
 */
export function newsFor(items: NewsItem[], feed: NewsFeed, filter: NewsFilter = {}): NewsItem[] {
  const wanted = filter.symbols && new Set(filter.symbols.map(symbol => symbol.toUpperCase()));
  const group = filter.group && filter.group !== NEWS_ALL ? filter.group : undefined;
  return items
    .filter(item => item.feed === feed
      && (!group || item.group === group)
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
