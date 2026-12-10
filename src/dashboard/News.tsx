import { useMemo } from 'react';
import { calendarUTC, easternCalendarDate, shiftCalendarDays } from './calendarDates.ts';
import { NEWS_ALL, NEWS_FEEDS, defaultNews, newsAge, newsDays, newsFor } from './news.ts';
import type { NewsItem, NewsSettings } from './news.ts';
import { NEWS_UNIVERSE, previewNews } from './newsPreview.ts';

export type NewsList = { id: string; name: string; symbols: string[] };

const clock = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function dayTitle(date: string, today: string) {
  if (date === today) return 'Today';
  if (date === shiftCalendarDays(today, -1)) return 'Yesterday';
  return dayName.format(calendarUTC(date));
}

/** A watchlist escolhida, se ela ainda existe. */
const scopeList = (lists: NewsList[], scope: string) =>
  scope === NEWS_ALL ? undefined : lists.find(list => list.id === scope);

/** As duas pilhas e o universo: é o que a pessoa troca o tempo todo, então fica no topo. */
export function NewsControls({ settings = defaultNews, onSettings, lists }: {
  settings?: NewsSettings;
  onSettings: (settings: NewsSettings) => void;
  lists: NewsList[];
}) {
  const list = scopeList(lists, settings.scope);
  return <div className="news-controls">
    <div className="news-feeds" role="group" aria-label="News feed">
      {NEWS_FEEDS.map(feed => <button key={feed.id} type="button" data-on={settings.feed === feed.id || undefined}
        aria-pressed={settings.feed === feed.id} onClick={() => onSettings({ ...settings, feed: feed.id })}>
        {feed.name}
      </button>)}
    </div>
    <select aria-label="News universe" value={list ? list.id : NEWS_ALL}
      onChange={event => onSettings({ ...settings, scope: event.target.value })}>
      <option value={NEWS_ALL}>All markets</option>
      {lists.map(item => <option key={item.id} value={item.id}>{item.name} ({item.symbols.length})</option>)}
    </select>
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

export function News({ settings = defaultNews, lists, items, onSymbol }: {
  settings?: NewsSettings;
  lists: NewsList[];
  items?: NewsItem[];
  onSymbol?: (symbol: string) => void;
}) {
  const list = scopeList(lists, settings.scope);
  const now = useMemo(() => new Date(), []);
  const today = easternCalendarDate(now);
  const headlines = useMemo(() => {
    /* No mercado todo entram os nomes grandes mais o que a pessoa já segue. */
    const universe = list ? list.symbols : [...new Set([...NEWS_UNIVERSE, ...lists.flatMap(item => item.symbols)])];
    const source = items?.length ? items : previewNews(universe, now);
    return newsFor(source, settings.feed, list?.symbols);
  }, [items, list, lists, settings.feed, now]);
  const days = useMemo(() => newsDays(headlines), [headlines]);

  if (!days.length) {
    return <p className="news-empty" role="status">
      Nothing on {settings.feed === 'macro' ? 'macro' : 'these companies'}
      {list ? ` for ${list.name}` : ''} yet.
    </p>;
  }
  return <div className="news">
    <ol className="news-days">
      {days.map(day => <li key={day.date}>
        <h4>{dayTitle(day.date, today)}<span>{day.items.length}</span></h4>
        <ol>
          {day.items.map(item => <li key={item.id} className="news-item">
            <time dateTime={item.at} title={`${newsAge(item.at, now)} ago`}>{clock.format(new Date(item.at))}</time>
            <p>{item.title}</p>
            <div className="news-tags">
              <small>{item.source}</small>
              {item.topic && <em>{item.topic}</em>}
              {item.symbols.map(symbol => onSymbol
                ? <button key={symbol} type="button" onClick={() => onSymbol(symbol)}
                  title={`Show ${symbol} on the dashboard`}>{symbol}</button>
                : <span key={symbol}>{symbol}</span>)}
            </div>
          </li>)}
        </ol>
      </li>)}
    </ol>
  </div>;
}
