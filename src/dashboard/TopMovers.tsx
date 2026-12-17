import { useMemo, useState } from 'react';
import { contextMenuHandlers } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { AssetContextMenu } from './AssetContextMenu.tsx';
import type { AssetMenuRequest } from './AssetContextMenu.tsx';
import { FlagIcon } from './MarketFlags.tsx';
import { TopMoversDatePicker } from './TopMoversDatePicker.tsx';
import { validCalendarDate } from './calendarDates.ts';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { easternMoverDate, moverDates, moverSessions, topMoverRows } from './topMovers.ts';
import type { TopMoversSettings } from './topMovers.ts';

type MoversProps = {
  data: MarketData;
  settings: TopMoversSettings;
  onSettings: (settings: TopMoversSettings) => void;
};

const tabs = ['All', ...moverSessions] as const;
const percent = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const easternTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function useMoverDate(data: MarketData, settings: TopMoversSettings) {
  const { topMoverDays } = data;
  const dates = useMemo(() => topMoverDays?.map(day => day.date) ?? [], [topMoverDays]);
  const today = easternMoverDate();
  const firstDate = dates.reduce((first, value) => value < first ? value : first, today);
  return { ...moverDates(dates, today, settings.date), today, firstDate };
}

export function TopMoversToolbar({ data, settings, onSettings }: MoversProps) {
  const { date, today, previous, next, firstDate } = useMoverDate(data, settings);
  function choose(value: string) {
    if (validCalendarDate(value) && value <= today) onSettings({ ...settings, date: value });
  }
  return <div className="top-movers-toolbar">
    <div className="top-movers-tabs" role="group" aria-label="Trading session">
      {tabs.filter(session => session !== 'Daily' || data.topMoverDays?.some(day => day.sessions.Daily) || settings.session === 'Daily').map(session => <button key={session} type="button" className="market-compact-button"
        title={({ Pre: 'Pre-market vs previous close', Regular: 'Regular close vs open', Post: 'After hours vs regular close', Daily: 'Close vs previous close', All: 'All available sessions' })[session]}
        aria-pressed={settings.session === session} onClick={() => onSettings({ ...settings, session })}>{session}</button>)}
    </div>
    <div className="top-movers-dates" role="group" aria-label="Movers date">
      <button type="button" className="market-compact-button" aria-label="Previous trading day" disabled={!previous}
        onClick={() => { if (previous) choose(previous); }}>‹</button>
      <TopMoversDatePicker date={date} today={today} firstDate={firstDate} onSelect={choose} />
      <button type="button" className="market-compact-button" aria-label="Next trading day" disabled={!next}
        onClick={() => { if (next) choose(next); }}>›</button>
    </div>
  </div>;
}

export function TopMovers({ data, settings, onSettings, selected, selectSymbol, update, apply }: MoversProps & {
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  update: UpdateMarket;
  apply: ApplyAction;
}) {
  const { date } = useMoverDate(data, settings);
  const [menu, setMenu] = useState<AssetMenuRequest>();
  const { topMoverDays } = data;
  const day = useMemo(() => topMoverDays?.find(day => day.date === date), [date, topMoverDays]);
  const rows = useMemo(() => topMoverRows(day, settings), [day, settings]);
  const updatedAt = day?.updatedAt;
  const sortByChange = settings.sort !== 'sentiment';
  const ascending = settings.sort === 'change-asc';

  return <section className="top-movers" aria-label="Top Movers">
    {(updatedAt !== undefined || topMoverDays === undefined) && <div className="top-movers-meta">
      {updatedAt !== undefined && <time dateTime={new Date(updatedAt).toISOString()}>Last updated {easternTime.format(updatedAt)}</time>}
    </div>}
    <div className="top-movers-scroll">
      <table>
        <colgroup><col className="top-movers-symbol-column" /><col className="top-movers-change-column" />
          <col className="top-movers-sentiment-column" /><col /></colgroup>
        <thead><tr>
          <th scope="col">Symbol</th>
          <th scope="col" aria-sort={sortByChange ? ascending ? 'ascending' : 'descending' : 'none'}>
            <button type="button" onClick={() => onSettings({ ...settings, sort: settings.sort === 'change-desc' ? 'change-asc' : 'change-desc' })}>
              % Chg{sortByChange && <span aria-hidden="true">{ascending ? ' ▴' : ' ▾'}</span>}
            </button>
          </th>
          <th scope="col" aria-sort={sortByChange ? 'none' : 'ascending'}>
            <button type="button" onClick={() => onSettings({ ...settings, sort: 'sentiment' })}>
              Sentiment{!sortByChange && <span aria-hidden="true"> ▾</span>}
            </button>
          </th>
          <th scope="col">Catalyst</th>
        </tr></thead>
        <tbody>
          {rows.map(row => {
            const id = row.session + ':' + row.symbol;
            return <tr key={id} data-selected={selected === row.symbol}
              {...contextMenuHandlers<HTMLTableRowElement>(anchor => setMenu({ id, symbol: row.symbol, ...anchor }))}>
              <th scope="row"><div className="top-mover-identity">
                {data.flags?.[row.symbol] && <span className="top-mover-flag" data-flag={data.flags[row.symbol]}><FlagIcon /></span>}
                <button type="button" className="top-mover-symbol" title={row.symbol} onClick={() => selectSymbol(row.symbol)}>{row.symbol}</button>
                {settings.session === 'All' && <span className="top-mover-session" data-session={row.session}>{row.session}</span>}
              </div></th>
              <td data-tone={row.change > 0 ? 'up' : 'down'}>{percent.format(row.change)}%</td>
              <td><span className="top-mover-sentiment" data-tone={row.sentiment === 'Bullish' ? 'up' : 'down'}>{row.sentiment}</span></td>
              <td><span className="top-mover-catalyst" data-empty={!row.catalyst || undefined} title={row.catalyst}>{row.catalyst || '—'}</span></td>
            </tr>;
          })}
          {!rows.length && <tr><td className="top-movers-empty" colSpan={4}>{day?.sessions[settings.session as keyof typeof day.sessions] || settings.session === 'All' ? 'No movers for this session.' : 'Session data unavailable for this date.'}</td></tr>}
        </tbody>
      </table>
    </div>
    {menu && <AssetContextMenu key={menu.id} request={menu} data={data} editableSource={false} update={update} apply={apply}
      variant="movers" selectSymbol={selectSymbol} onClose={() => setMenu(undefined)} />}
  </section>;
}
