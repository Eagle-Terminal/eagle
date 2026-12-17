import { useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ActionMenu } from '../ActionMenu.tsx';
import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { openWatchFolderPath } from './marketData.ts';
import type { UpdateMarket } from './marketData.ts';
import {
  earningsDayStats, earningsDisplays, earningsGrade, earningsMetrics, earningsMonday,
  earningsRanges, earningsTiming, earningsWatchlistGroups, earningsWeek, shiftEarningsDate, mergeEarnings, validEarningsEvents,
} from './earningsCalendar.ts';
import type { EarningsDisplay, EarningsEvent, EarningsRange, EarningsSettings } from './earningsCalendar.ts';

const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const salesMoney = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const asDate = (date: string) => new Date(date + 'T00:00:00Z');
const fmtPercent = (change: number | undefined) => change === undefined ? '—' : percent.format(change / 100);
const fmtMoney = (value: number | undefined, format = money) => value === undefined ? '—' : format.format(value);
const tone = (value: number | undefined) => !value ? 'flat' : value > 0 ? 'up' : 'down';

type SelectSymbol = (symbol: string) => void;
type Display = (key: EarningsDisplay) => boolean;
type Day = ReturnType<typeof earningsWeek>[number];
type Sort = { key: 'symbol' | 'eps' | 'sales' | 'surprise' | 'grade'; descending: boolean };

function EarningsFilters({ settings, onSettings }: { settings: EarningsSettings; onSettings: (settings: EarningsSettings) => void }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const active = Object.values(settings.ranges).filter(range => range.some(value => value !== null)).length;

  return <>
    <button type="button" className="market-compact-button" aria-expanded={!!anchor}
      onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>Filters{active > 0 && <span className="earnings-filter-count">{active}</span>}</button>
    {anchor && <ActionMenu anchor={anchor} alignEnd dialog label="Earnings filters" onClose={() => setAnchor(undefined)}>
      <div className="earnings-filters">
        {(Object.keys(earningsRanges) as EarningsRange[]).map(field => <fieldset key={field}>
          <legend>{earningsRanges[field]}</legend>
          {(['Min', 'Max'] as const).map((label, index) => <input key={label} type="number" step="any"
            aria-label={earningsRanges[field] + ' ' + label} placeholder={label} value={settings.ranges[field]?.[index] ?? ''}
            onChange={event => {
              const value = event.currentTarget.valueAsNumber;
              const bounds: [number | null, number | null] = [...(settings.ranges[field] ?? [null, null])];
              bounds[index] = Number.isFinite(value) ? value : null;
              const ranges = { ...settings.ranges };
              if (bounds.every(bound => bound === null)) delete ranges[field];
              else ranges[field] = bounds;
              onSettings({ ...settings, ranges });
            }} />)}
        </fieldset>)}
        {Object.entries(earningsDisplays).map(([heading, fields]) => <fieldset key={heading}>
          <legend>{heading}</legend>
          {Object.entries(fields).map(([field, label]) => {
            const key = field as EarningsDisplay;
            const visible = !settings.hidden.includes(key);
            return <label key={field}>
              <input type="checkbox" checked={visible} onChange={() => onSettings({
                ...settings, hidden: visible ? [...settings.hidden, key] : settings.hidden.filter(item => item !== key),
              })} />{label}
            </label>;
          })}
        </fieldset>)}
        <button type="button" className="market-compact-button" onClick={() => onSettings({ ...settings, ranges: {}, hidden: [] })}>Reset</button>
      </div>
    </ActionMenu>}
  </>;
}

function EarningsSymbol({ event, selected, selectSymbol }: { event: EarningsEvent; selected: string | null; selectSymbol: SelectSymbol }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const tipId = useId();
  const metrics = earningsMetrics(event);
  const position = anchor?.getBoundingClientRect();
  const view = anchor?.ownerDocument.defaultView;
  const above = !!position && !!view && view.innerHeight - position.bottom < 105;
  return <>
    <button type="button" className="earnings-symbol" aria-pressed={selected === event.symbol}
      aria-describedby={anchor ? tipId : undefined} onClick={() => selectSymbol(event.symbol)}
      onMouseEnter={e => setAnchor(e.currentTarget)} onMouseLeave={() => setAnchor(undefined)}
      onFocus={e => setAnchor(e.currentTarget)} onBlur={() => setAnchor(undefined)}
      onKeyDown={e => { if (e.key === 'Escape') setAnchor(undefined); }}>{event.symbol}</button>
    {anchor && position && view && createPortal(<div role="tooltip" id={tipId} className="earnings-tooltip" data-above={above}
      style={{ left: Math.max(5, Math.min(position.left, view.innerWidth - 210)), top: above ? position.top - 4 : position.bottom + 4 }}>
      <strong>{event.company}</strong>
      <span>EPS vs. estimate <b>{fmtMoney(event.actual?.eps)} / {fmtMoney(event.estimate?.eps)}</b></span>
      <span>EPS Surprise <b>{fmtPercent(metrics.epsSurprise)}</b></span>
      <span>Sales Surprise <b>{fmtPercent(metrics.salesSurprise)}</b></span>
    </div>, anchor.ownerDocument.body)}
  </>;
}

function EarningsChange({ value, label }: { value?: number; label: string }) {
  if (value === undefined) return null;
  return <span className="earnings-change"><span title={label}>{label}</span><b data-tone={tone(value)}>{fmtPercent(value)}</b></span>;
}

function EarningsDayHeader({ day, today, show }: { day: Day; today: string; show: Display }) {
  const stats = earningsDayStats(day.events);
  return <header className="earnings-day-header" data-today={day.date === today}>
    <strong>{weekday.format(asDate(day.date))} · {dateLabel.format(asDate(day.date))}</strong>
    {show('averageEpsGrowth') && <EarningsChange label="Avg EPS Growth" value={stats.epsGrowth} />}
    {show('averageSalesGrowth') && <EarningsChange label="Avg Sales Growth" value={stats.salesGrowth} />}
    {show('averageSurprise') && <EarningsChange label="Avg Surprise" value={stats.surprise} />}
    {show('sectors') && stats.sectors.map(([sector, count]) => <span className="earnings-change" key={sector}><span title={sector}>{sector}</span><b>{count}</b></span>)}
  </header>;
}

function EarningsCard({ event, show, selected, selectSymbol }: { event: EarningsEvent; show: Display; selected: string | null; selectSymbol: SelectSymbol }) {
  const grade = earningsGrade(event);
  const metrics = earningsMetrics(event);
  return <article className="earnings-card" data-selected={event.symbol === selected}>
    <div className="earnings-card-title">
      <EarningsSymbol event={event} selected={selected} selectSymbol={selectSymbol} />
      <span data-tone={grade.tone}>{grade.text}</span>
    </div>
    {show(event.actual ? 'epsGrowth' : 'expectedEpsGrowth') && <EarningsChange label={event.actual ? 'EPS Growth' : 'Est. EPS Growth'} value={metrics.epsGrowth} />}
    {show(event.actual ? 'salesGrowth' : 'expectedSalesGrowth') && <EarningsChange label={event.actual ? 'Sales Growth' : 'Est. Sales Growth'} value={metrics.salesGrowth} />}
    {event.actual && show('epsSurprise') && <EarningsChange label="EPS Surprise" value={metrics.epsSurprise} />}
    {event.actual && show('salesSurprise') && <EarningsChange label="Sales Surprise" value={metrics.salesSurprise} />}
  </article>;
}

function EarningsDayCards({ day, show, selected, selectSymbol }: { day: Day; show: Display; selected: string | null; selectSymbol: SelectSymbol }) {
  const groups = [
    { label: 'Reported', events: day.events.filter(event => event.actual) },
    ...(['BMO', 'AMC', 'TBD'] as const).map(timing => ({
      label: earningsTiming[timing], events: day.events.filter(event => !event.actual && event.timing === timing),
    })),
  ];
  return <>{groups.map(group => group.events.length > 0 && <section key={group.label} className="earnings-day-group">
    <h3>{group.label}<span>{group.events.length}</span></h3>
    {group.events.map(event => <EarningsCard key={event.symbol + event.timing} event={event} show={show} selected={selected} selectSymbol={selectSymbol} />)}
  </section>)}</>;
}

const sortFields = { symbol: 'Symbol', eps: 'Earnings', sales: 'Sales', surprise: 'Surprise', grade: 'Beat/Miss' } as const;

function tableValue(event: EarningsEvent, key: Sort['key']) {
  if (key === 'symbol') return event.symbol;
  if (key === 'grade') return earningsGrade(event).text;
  if (key === 'surprise') return earningsMetrics(event).epsSurprise;
  return (event.actual ?? event.estimate)?.[key];
}

function EarningsDayTable({ day, show, selected, selectSymbol, sort, onSort }: {
  day: Day; show: Display; selected: string | null; selectSymbol: SelectSymbol; sort: Sort; onSort: (sort: Sort) => void;
}) {
  const rows = [...day.events].sort((a, b) => {
    const av = tableValue(a, sort.key);
    const bv = tableValue(b, sort.key);
    if (av === undefined) return bv === undefined ? a.symbol.localeCompare(b.symbol) : 1;
    if (bv === undefined) return -1;
    const position = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
    return (sort.descending ? -position : position) || a.symbol.localeCompare(b.symbol);
  });
  const sortHeader = (key: Sort['key']) => <th scope="col" aria-sort={sort.key === key ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
    <button type="button" onClick={() => onSort({ key, descending: sort.key === key ? !sort.descending : key !== 'symbol' })}>
      {sortFields[key]}{sort.key === key && <span aria-hidden="true">{sort.descending ? ' ▾' : ' ▴'}</span>}
    </button>
  </th>;

  return <table className="earnings-table" aria-label={dateLabel.format(asDate(day.date)) + ' earnings'}>
    <thead><tr>{sortHeader('symbol')}<th scope="col">Timing</th>{sortHeader('eps')}{sortHeader('sales')}{sortHeader('surprise')}{sortHeader('grade')}</tr></thead>
    <tbody>{rows.map(event => {
      const metrics = earningsMetrics(event);
      const grade = earningsGrade(event);
      const figure = event.actual ?? event.estimate;
      return <tr key={event.symbol + event.timing} data-selected={event.symbol === selected}>
        <td><EarningsSymbol event={event} selected={selected} selectSymbol={selectSymbol} /></td>
        <td>{earningsTiming[event.timing]}</td>
        <td>{fmtMoney(figure?.eps)}{show(event.actual ? 'epsGrowth' : 'expectedEpsGrowth') && <EarningsChange label="Growth" value={metrics.epsGrowth} />}</td>
        <td>{fmtMoney(figure?.sales, salesMoney)}{show(event.actual ? 'salesGrowth' : 'expectedSalesGrowth') && <EarningsChange label="Growth" value={metrics.salesGrowth} />}</td>
        <td>{show('epsSurprise') && <EarningsChange label="EPS" value={metrics.epsSurprise} />}
          {show('salesSurprise') && <EarningsChange label="Sales" value={metrics.salesSurprise} />}</td>
        <td data-tone={grade.tone}>{grade.text}</td>
      </tr>;
    })}</tbody>
  </table>;
}

function EarningsWatchlistMenu({ week, weekName, update }: { week: Day[]; weekName: string; update: UpdateMarket }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [message, setMessage] = useState('');
  const groups = earningsWatchlistGroups(week);
  const symbols = [...new Set(groups.flatMap(group => group.symbols))];

  async function createWatchlist(sectioned: boolean) {
    setAnchor(undefined);
    const folderId = sectioned ? crypto.randomUUID() : null;
    const entries = sectioned ? groups.map(group => ({
      id: crypto.randomUUID(),
      name: weekday.format(asDate(group.date)) + ' ' + dateLabel.format(asDate(group.date)) + ' · ' + group.timing,
      symbols: group.symbols,
    })) : [{ id: crypto.randomUUID(), name: weekName, symbols }];
    if (!entries.length || !symbols.length) return;
    const saved = await update(current => {
      const parent = current.folders.find(folder => folder.id === 'my-watchlists')?.id;
      const folders = folderId ? [...current.folders, { id: folderId, name: weekName, parentId: parent }] : current.folders;
      const destination = folderId ?? parent ?? null;
      const lists = entries.map(list => ({ ...list, folderId: destination }));
      return {
        ...current, folders: openWatchFolderPath(folders, destination), lists: [...current.lists, ...lists],
        listId: lists[0].id,
      };
    });
    setMessage(saved ? (sectioned ? 'Watchlists created' : 'Watchlist created') : 'Could not create watchlist');
  }

  return <>
    <button type="button" className="market-compact-button" aria-expanded={!!anchor} aria-haspopup="menu" disabled={!symbols.length}
      onClick={event => { setMessage(''); setAnchor(anchor ? undefined : event.currentTarget); }}>+ Watchlist</button>
    {anchor && <ActionMenu anchor={anchor} alignEnd label="Create earnings watchlist" onClose={() => setAnchor(undefined)}>
      <button type="button" role="menuitem" onClick={() => void createWatchlist(false)}>Regular</button>
      <button type="button" role="menuitem" onClick={() => void createWatchlist(true)}>With Sections</button>
    </ActionMenu>}
    <span className="earnings-save-status" role="status">{message}</span>
  </>;
}

type Schedule = { source: 'Nasdaq'; data: EarningsEvent[]; missing: string[] };
function validSchedule(value: unknown): value is Schedule {
  const schedule = value as Schedule;
  return schedule?.source === 'Nasdaq' && validEarningsEvents(schedule.data) && Array.isArray(schedule.missing);
}

export function EarningsCalendar({ events, today, settings, onSettings, selected, selectSymbol, update }: {
  events: readonly EarningsEvent[]; today: string;
  settings: EarningsSettings; onSettings: (settings: EarningsSettings) => void;
  selected: string | null; selectSymbol: SelectSymbol; update: UpdateMarket;
}) {
  const [sort, setSort] = useState<Sort>({ key: 'symbol', descending: false });
  const currentWeek = earningsMonday(today);
  const monday = settings.week ?? currentWeek;
  const schedule = usePanelFeed(historyPilot ? '/api/research?feed=nasdaq&week=' + monday : undefined, validSchedule, 3_600_000);
  const week = useMemo(() => earningsWeek(schedule.data ? mergeEarnings(events, schedule.data.data) : events,
    monday, settings.ranges), [events, schedule.data, monday, settings.ranges]);
  const weekLabel = dateLabel.format(asDate(monday)) + ' – ' + dateLabel.format(asDate(week[6].date));
  const show: Display = key => !settings.hidden.includes(key);
  const step = (days: number) => {
    const next = shiftEarningsDate(monday, days);
    onSettings({ ...settings, week: next === currentWeek ? undefined : next });
  };

  return <section className="earnings-calendar" aria-label="Earnings Calendar">
    <div className="earnings-toolbar">
      <div role="group" aria-label="Earnings view">
        {(['calendar', 'table'] as const).map(view => <button key={view} type="button" className="market-compact-button"
          aria-pressed={settings.view === view} onClick={() => onSettings({ ...settings, view })}>{view === 'calendar' ? 'Calendar' : 'Table'}</button>)}
      </div>
      <div className="earnings-week-step" role="group" aria-label="Earnings week">
        <button type="button" className="market-compact-button" aria-label="Previous week" onClick={() => step(-7)}>‹</button>
        <span>{weekLabel}</span>
        <button type="button" className="market-compact-button" aria-label="Next week" onClick={() => step(7)}>›</button>
      </div>
      <EarningsFilters settings={settings} onSettings={onSettings} />
      <EarningsWatchlistMenu key={monday} week={week} weekName={'Earnings · ' + weekLabel + ', ' + monday.slice(0, 4)} update={update} />
    </div>
    <div className="earnings-scroll" key={monday + settings.view}>
      {schedule.data && <small className="panel-price-source">Nasdaq · schedule and EPS estimates
        {schedule.status !== 'ready' && ' · Last received'}
        {!!schedule.data.missing.length && ' · Partial coverage'}</small>}
      <div className={settings.view === 'calendar' ? 'earnings-week-grid' : 'earnings-table-view'}>
        {week.map(day => <section key={day.date} className="earnings-day" aria-label={day.date}>
          <EarningsDayHeader day={day} today={today} show={show} />
          <div className="earnings-day-content">
            {!day.events.length ? <p className="earnings-empty">{
              schedule.status === 'loading' ? 'Loading schedule…' :
              schedule.status === 'failed' || schedule.data?.missing.includes(day.date) ? 'Schedule unavailable' :
              Object.keys(settings.ranges).length ? 'No matching earnings' : 'No earnings scheduled'}</p>
              : settings.view === 'calendar' ? <EarningsDayCards day={day} show={show} selected={selected} selectSymbol={selectSymbol} />
              : <EarningsDayTable day={day} show={show} selected={selected} selectSymbol={selectSymbol} sort={sort} onSort={setSort} />}
          </div>
        </section>)}
      </div>
    </div>
  </section>;
}
