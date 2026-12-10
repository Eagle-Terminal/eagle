import { useMemo } from 'react';
import { calendarUTC, easternCalendarDate, shiftCalendarDays } from './calendarDates.ts';
import { NEWS_ALL, NEWS_FEEDS, NEWS_GROUPS, defaultNews, newsAge, newsDays, newsFor, newsGroupName } from './news.ts';
import type { NewsItem, NewsSettings } from './news.ts';
import { NEWS_UNIVERSE, previewNews } from './newsPreview.ts';

export type NewsList = { id: string; name: string; symbols: string[] };

/* O mural marca os segundos; a notícia de empresa não precisa deles. */
const tape = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const clock = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function dayTitle(date: string, today: string) {
  if (date === today) return 'Today';
  if (date === shiftCalendarDays(today, -1)) return 'Yesterday';
  return dayName.format(calendarUTC(date));
}

/** O que a pessoa escolheu nesta pilha: 'all', uma prateleira do mural ou uma watchlist. */
const newsPick = (settings: NewsSettings) => settings.feed === 'macro' ? settings.group : settings.scope;

/** O filtro que vale para a escolha: papéis quando é watchlist, prateleira quando é mural. */
function newsChoice(settings: NewsSettings, lists: NewsList[]) {
  const pick = newsPick(settings);
  const list = lists.find(item => item.id === pick);
  return { pick, list, group: !list && pick !== NEWS_ALL ? pick : undefined };
}

/** As duas pilhas e o recorte: é o que a pessoa troca o tempo todo, então fica no topo. */
export function NewsControls({ settings = defaultNews, onSettings, lists }: {
  settings?: NewsSettings;
  onSettings: (settings: NewsSettings) => void;
  lists: NewsList[];
}) {
  const macro = settings.feed === 'macro';
  const { pick, list, group } = newsChoice(settings, lists);
  const known = !!list || !group || NEWS_GROUPS.some(item => item.id === group);
  return <div className="news-controls">
    <div className="news-feeds" role="group" aria-label="News feed">
      {NEWS_FEEDS.map(feed => <button key={feed.id} type="button" data-on={settings.feed === feed.id || undefined}
        aria-pressed={settings.feed === feed.id} onClick={() => onSettings({ ...settings, feed: feed.id })}>
        {feed.name}
      </button>)}
    </div>
    <select aria-label={macro ? 'Macro wire' : 'News universe'} value={known ? pick : NEWS_ALL}
      onChange={event => onSettings(macro
        ? { ...settings, group: event.target.value }
        : { ...settings, scope: event.target.value })}>
      <option value={NEWS_ALL}>{macro ? 'Whole wire' : 'All markets'}</option>
      {macro && <optgroup label="Desk">
        {NEWS_GROUPS.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </optgroup>}
      {!!lists.length && (macro
        ? <optgroup label="Watchlists">
          {lists.map(item => <option key={item.id} value={item.id}>{item.name} ({item.symbols.length})</option>)}
        </optgroup>
        : lists.map(item => <option key={item.id} value={item.id}>{item.name} ({item.symbols.length})</option>))}
    </select>
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

function Headline({ item, macro, now, onSymbol }: {
  item: NewsItem;
  macro: boolean;
  now: Date;
  onSymbol?: (symbol: string) => void;
}) {
  const at = new Date(item.at);
  return <li className="news-item" data-impact={macro ? item.impact ?? 'low' : undefined}>
    <time dateTime={item.at} title={`${newsAge(item.at, now)} ago`}>
      {(macro ? tape : clock).format(at)}
    </time>
    <p>{item.title}</p>
    <div className="news-tags">
      {macro && item.region && <b>{item.region}</b>}
      {(macro ? newsGroupName(item.group) ?? item.topic : item.topic) &&
        <em>{macro ? newsGroupName(item.group) ?? item.topic : item.topic}</em>}
      <small>{item.source}</small>
      {item.symbols.map(symbol => onSymbol
        ? <button key={symbol} type="button" onClick={() => onSymbol(symbol)}
          title={`Show ${symbol} on the dashboard`}>{symbol}</button>
        : <span key={symbol}>{symbol}</span>)}
    </div>
  </li>;
}

export function News({ settings = defaultNews, lists, items, onSymbol }: {
  settings?: NewsSettings;
  lists: NewsList[];
  items?: NewsItem[];
  onSymbol?: (symbol: string) => void;
}) {
  const macro = settings.feed === 'macro';
  const { list, group } = newsChoice(settings, lists);
  const now = useMemo(() => new Date(), []);
  const today = easternCalendarDate(now);
  const headlines = useMemo(() => {
    /* No mercado todo entram os nomes grandes mais o que a pessoa já segue. */
    const universe = list ? list.symbols : [...new Set([...NEWS_UNIVERSE, ...lists.flatMap(item => item.symbols)])];
    const source = items?.length ? items : previewNews(universe, now);
    return newsFor(source, settings.feed, { symbols: list?.symbols, group });
  }, [items, list, lists, group, settings.feed, now]);
  const days = useMemo(() => newsDays(headlines), [headlines]);

  if (!days.length) {
    return <p className="news-empty" role="status">
      {macro ? 'Nothing on the wire' : 'Nothing on these companies'}
      {list ? ` for ${list.name}` : group ? ` under ${newsGroupName(group) ?? group}` : ''} yet.
    </p>;
  }
  return <div className="news" data-feed={settings.feed}>
    <ol className="news-days">
      {days.map(day => <li key={day.date}>
        <h4>{dayTitle(day.date, today)}<span>{day.items.length}</span></h4>
        <ol>
          {day.items.map(item => <Headline key={item.id} item={item} macro={macro} now={now} onSymbol={onSymbol} />)}
        </ol>
      </li>)}
    </ol>
  </div>;
}
