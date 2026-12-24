import { useMemo } from 'react';
import { calendarUTC, easternCalendarDate, shiftCalendarDays } from './calendarDates.ts';
import { NEWS_ALL, NEWS_FEEDS, defaultNews, newsAge, newsDays, newsFor, newsGroupName, validNewsItems } from './news.ts';
import type { NewsItem, NewsSettings } from './news.ts';
import { useCompanyNews } from './useCompanyNews.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { feedState, useDelivery } from '../monitor/delivery.ts';
import { historyPilot } from '../chart/historyPilot.ts';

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

/** A watchlist escolhida; a que foi apagada volta a ser o mercado todo. */
const scopeList = (lists: NewsList[], scope: string) =>
  scope === NEWS_ALL ? undefined : lists.find(list => list.id === scope);

/** As duas pilhas e o recorte: é o que a pessoa troca o tempo todo, então fica no topo. */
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
    {settings.feed !== 'macro' && <select aria-label="News universe" value={list ? list.id : NEWS_ALL}
      onChange={event => onSettings({ ...settings, scope: event.target.value })}>
      <option value={NEWS_ALL}>All markets</option>
      {lists.map(item => <option key={item.id} value={item.id}>{item.name} ({item.symbols.length})</option>)}
    </select>}
  </div>;
}

function Headline({ item, macro, now, onSymbol }: {
  item: NewsItem;
  macro: boolean;
  now: Date;
  onSymbol?: (symbol: string) => void;
}) {
  const at = new Date(item.at);
  let link;
  if (item.link) {
    try { if (new URL(item.link).protocol === 'https:') link = item.link; } catch { /* No valid source link. */ }
  }
  return <li className="news-item" data-impact={macro ? item.impact ?? 'low' : undefined}>
    <time dateTime={item.at} title={`${newsAge(item.at, now)} ago`}>
      {(macro ? tape : clock).format(at)}
    </time>
    <p>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{item.title}</a> : item.title}</p>
    <div className="news-tags">
      {macro && item.region && <b>{item.region}</b>}
      {(macro ? newsGroupName(item.group) ?? item.topic : item.topic) &&
        <em>{macro ? newsGroupName(item.group) ?? item.topic : item.topic}</em>}
      <small>{item.source}</small>
      {!macro && item.symbols.map(symbol => onSymbol
        ? <button key={symbol} type="button" onClick={() => onSymbol(symbol)}
          title={`Show ${symbol} on the dashboard`}>{symbol}</button>
        : <span key={symbol}>{symbol}</span>)}
    </div>
  </li>;
}

const EMPTY_HEADLINES: NewsItem[] = [];
type MacroHeadlines = { items: NewsItem[]; sources?: unknown };
function validMacroHeadlines(value: unknown): value is MacroHeadlines {
  return !!value && typeof value === 'object' && 'items' in value && validNewsItems(value.items)
    && value.items.every(item => item.feed === 'macro');
}

/** One central bank's part of the macro feed. `sources` names the banks that loaded: one left out has failed. */
function bankState(feed: { data?: MacroHeadlines; status: string; denied?: boolean }, name: string) {
  if (feed.denied) return undefined;
  if (feed.data?.items.some(item => item.source === name)) return feedState(feed.status, true);
  const sources = feed.data?.sources;
  return feedState(Array.isArray(sources) && !sources.includes(name) ? 'failed' : feed.status, false);
}

export function News({ settings = defaultNews, lists, items, onSymbol }: {
  settings?: NewsSettings;
  lists: NewsList[];
  items?: NewsItem[];
  onSymbol?: (symbol: string) => void;
}) {
  const macro = settings.feed === 'macro';
  const list = macro ? undefined : scopeList(lists, settings.scope);
  const companyNews = useCompanyNews(!macro, list?.symbols);
  const macroNews = usePanelFeed(historyPilot && macro ? '/api/research?feed=macro' : undefined, validMacroHeadlines);
  useDelivery('news', 'news', companyNews.denied ? undefined : feedState(companyNews.status, companyNews.items.length > 0), companyNews.items);
  useDelivery('fed', 'news', bankState(macroNews, 'Federal Reserve'), macroNews.data);
  useDelivery('ecb', 'news', bankState(macroNews, 'ECB'), macroNews.data);
  const live = macro ? macroNews.data?.items ?? EMPTY_HEADLINES : companyNews.items;
  const feed = macro ? macroNews : companyNews;
  const label = macro ? 'macro' : 'company';
  const now = useMemo(() => new Date(), []);
  const today = easternCalendarDate(now);
  const headlines = useMemo(() => {
    const saved = newsFor(items ?? [], settings.feed, { symbols: list?.symbols });
    const liveIds = new Set(live.map(item => item.id));
    return [...live, ...saved.filter(item => !liveIds.has(item.id))]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [live, items, list, settings.feed]);
  const days = useMemo(() => newsDays(headlines), [headlines]);
  const failed = feed.status === 'failed';
  const status = failed && !live.length ? (macro ? 'Macro news is unavailable.' : 'Company news is unavailable.')
    : failed || feed.status === 'stale' ? `Showing previous ${label} headlines.`
    : feed.status === 'loading' && !days.length ? `Loading ${label} news…` : undefined;

  if (!days.length && !status) {
    return <p className="news-empty" role="status">
      {macro ? 'Nothing on the wire' : 'Nothing on these companies'}
      {list ? ` for ${list.name}` : ''} yet.
    </p>;
  }
  return <div className="news" data-feed={settings.feed}>
    {status && <p className="news-empty" role="status">{status}{failed && <>
      {' '}<button type="button" onClick={feed.retry}>Retry</button>
    </>}</p>}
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
