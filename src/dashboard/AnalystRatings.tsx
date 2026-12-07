import { useMemo, useState } from 'react';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { AssetContextMenu } from './AssetContextMenu.tsx';
import type { AssetMenuRequest } from './AssetContextMenu.tsx';
import { FlagIcon } from './MarketFlags.tsx';
import { TopMoversDatePicker } from './TopMoversDatePicker.tsx';
import { analystActions, analystColumns, analystRatingCounts, analystRatingRows, targetDirection } from './analystRatings.ts';
import type { AnalystAction, AnalystColumn, AnalystRating, AnalystRatingsSettings } from './analystRatings.ts';
import { easternCalendarDate, isWeekday, shiftCalendarDays } from './calendarDates.ts';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { previewAnalystRatings } from './analystRatingsPreview.ts';

type RatingsProps = {
  data: MarketData;
  settings: AnalystRatingsSettings;
  onSettings: (settings: AnalystRatingsSettings) => void;
};

const filters = Object.keys(analystActions) as AnalystAction[];
const columns = Object.keys(analystColumns) as AnalystColumn[];
const formatTarget = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function ratingDate(settings: AnalystRatingsSettings) {
  const today = easternCalendarDate();
  let session = today;
  while (!isWeekday(session)) session = shiftCalendarDays(session, -1);
  const date = settings.date && settings.date <= today ? settings.date : session;
  return { date, today, session };
}

function priceTarget({ targetFrom, targetTo }: AnalystRating) {
  if (targetTo === undefined) return targetFrom === undefined ? '—' : formatTarget.format(targetFrom);
  const previous = targetFrom === undefined ? '—' : formatTarget.format(targetFrom);
  return previous + ' → ' + formatTarget.format(targetTo);
}

export function AnalystRatingsToolbar({ data, settings, onSettings }: RatingsProps) {
  const { date, today, session } = ratingDate(settings);
  const [filterAnchor, setFilterAnchor] = useState<HTMLButtonElement>();
  const filterLabel = settings.action === 'All' ? 'All' : analystActions[settings.action];
  const firstDate = data.analystRatingDays?.reduce((first, day) => day.date < first ? day.date : first, date) ??
    shiftCalendarDays(session, -3);

  return <div className="analyst-ratings-toolbar">
    <TopMoversDatePicker date={date} today={today} firstDate={firstDate} weekdaysOnly
      onSelect={date => onSettings({ ...settings, date })} />
    <button type="button" className="market-compact-button" aria-label={'Filter analyst actions: ' + filterLabel} aria-haspopup="menu"
      aria-expanded={!!filterAnchor} onClick={event => setFilterAnchor(filterAnchor ? undefined : event.currentTarget)}>
      {filterLabel} <span aria-hidden="true">▾</span>
    </button>
    {filterAnchor && <ActionMenu anchor={filterAnchor} alignEnd label="Analyst actions" onClose={() => setFilterAnchor(undefined)}>
      {(['All', ...filters] as const).map(action => <button key={action} type="button" role="menuitemradio"
        tabIndex={-1} aria-checked={settings.action === action} onClick={() => {
          onSettings({ ...settings, action });
          setFilterAnchor(undefined);
          filterAnchor.focus();
        }}>{action === 'All' ? 'All' : analystActions[action]}</button>)}
    </ActionMenu>}
  </div>;
}

export function AnalystRatings({ data, settings, onSettings, selected, selectSymbol, update, apply }: RatingsProps & {
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  update: UpdateMarket;
  apply: ApplyAction;
}) {
  const { date, session } = ratingDate(settings);
  const { analystRatingDays } = data;
  const [menu, setMenu] = useState<AssetMenuRequest>();
  const day = useMemo(() => (analystRatingDays ?? previewAnalystRatings(session)).find(day => day.date === date),
    [analystRatingDays, date, session]);
  const allRows = day?.rows ?? [];
  const counts = analystRatingCounts(allRows);
  const rows = analystRatingRows(allRows, settings);
  const tone = counts.Upgrade > counts.Downgrade ? 'up' : counts.Upgrade < counts.Downgrade ? 'down' : undefined;

  function sortBy(column: AnalystColumn) {
    onSettings({ ...settings, sort: { column, descending: settings.sort?.column === column && !settings.sort.descending } });
  }

  return <section className="analyst-ratings" aria-label="Upgrades / Downgrades">
    <div className="analyst-ratings-summary" aria-label="Session totals">
      {allRows.length > 0 && <strong className="analyst-rating-badge" data-tone={tone}>
        {tone === 'up' ? 'Positive' : tone === 'down' ? 'Negative' : 'Mixed'}
      </strong>}
      {filters.map(action => <span key={action}><b>{counts[action]}</b> {analystActions[action]}</span>)}
      {!analystRatingDays && <span className="analyst-ratings-demo">Demo data</span>}
    </div>
    {!!day?.brief?.length && <div className="analyst-ratings-brief" aria-label="Session brief">
      {day.brief.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </div>}
    <div className="analyst-ratings-scroll">
      <table>
        <thead><tr>{columns.map(column => {
          const order = settings.sort?.column === column ? settings.sort.descending ? 'descending' : 'ascending' : undefined;
          return <th key={column} scope="col" aria-sort={order}>
            <button type="button" onClick={() => sortBy(column)}>{analystColumns[column]}{order &&
              <span aria-hidden="true">{order === 'ascending' ? ' ▴' : ' ▾'}</span>}</button>
          </th>;
        })}</tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.id} data-selected={selected === row.symbol}
            {...contextMenuHandlers<HTMLTableRowElement>(anchor => setMenu({ id: row.id, symbol: row.symbol, ...anchor }))}>
            <th scope="row"><div className="analyst-rating-symbol">
              {row.logoUrl && <img src={row.logoUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />}
              <button type="button" className="top-mover-symbol" onClick={() => selectSymbol(row.symbol)}>{row.symbol}</button>
              {data.flags?.[row.symbol] && <span className="top-mover-flag" data-flag={data.flags[row.symbol]}><FlagIcon /></span>}
              <button type="button" className="market-compact-button market-plus" aria-label={'Actions for ' + row.symbol}
                aria-haspopup="menu" aria-expanded={menu?.id === row.id}
                onClick={event => setMenu({ id: row.id, symbol: row.symbol, anchor: event.currentTarget })}>+</button>
            </div></th>
            <td>{row.company}</td>
            <td><span className="analyst-rating-badge" data-action={row.action}
              data-tone={row.action === 'Upgrade' ? 'up' : row.action === 'Downgrade' ? 'down' : undefined}>{row.action}</span></td>
            <td>{row.firm}</td>
            <td>{row.ratingTo ? [row.ratingFrom, row.ratingTo].filter(Boolean).join(' → ') : '—'}</td>
            <td data-tone={targetDirection(row)}>{priceTarget(row)}</td>
          </tr>)}
          {!rows.length && <tr><td colSpan={columns.length} className="analyst-ratings-empty">
            {allRows.length ? 'No actions match this filter.' : 'No analyst actions for this date.'}
          </td></tr>}
        </tbody>
      </table>
    </div>
    {menu && <AssetContextMenu key={menu.id} request={menu} data={data} editableSource={false} update={update} apply={apply}
      variant="movers" selectSymbol={selectSymbol} onClose={() => setMenu(undefined)} />}
  </section>;
}
