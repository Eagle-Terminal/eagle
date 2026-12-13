import { useMemo, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { calendarUTC } from './calendarDates.ts';
import { economicActualTone, economicEventGroups, economicImpacts, economicRange, economicViews, stepEconomicDate, toggleEconomicImpact } from './economicCalendar.ts';
import type { EconomicEvent, EconomicSettings } from './economicCalendar.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateWithYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const timeLabel = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const figures = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const regions = new Intl.DisplayNames('en', { type: 'region' });
const formatValue = (value: number | undefined, unit = '') => value === undefined ? '—' : figures.format(value) + unit;
const regionName = (code: string) => regions.of(code) ?? code;

function CountryFlag({ code }: { code: string }) {
  const flag = String.fromCodePoint(...[...code].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65));
  return <span className="economic-flag" role="img" aria-label={regionName(code)} title={regionName(code)}>{flag}</span>;
}

function EconomicImpactFilter({ selected, onChange }: { selected: EconomicSettings['impacts']; onChange: (selection: EconomicSettings['impacts']) => void }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const all = selected.length === economicImpacts.length;

  return <>
    <button type="button" className="market-compact-button economic-impact-toggle" aria-label="Filter by impact" aria-haspopup="menu" aria-expanded={!!anchor}
      onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>
      {all ? 'All Impact' : economicImpacts.filter(impact => selected.includes(impact)).join(' + ')} <span aria-hidden="true">▾</span>
    </button>
    {anchor && <ActionMenu anchor={anchor} alignEnd label="Impact filter" onClose={() => setAnchor(undefined)}>
      <button type="button" role="menuitemcheckbox" aria-checked={all} tabIndex={-1}
        onClick={() => onChange([...economicImpacts])}>All Impact</button>
      {economicImpacts.map(impact => <button key={impact} type="button" role="menuitemcheckbox"
        aria-checked={!all && selected.includes(impact)} tabIndex={-1} onClick={() => onChange(toggleEconomicImpact(selected, impact))}>
        <span className="economic-impact" data-impact={impact} aria-hidden="true">{impact[0]}</span>{impact}
      </button>)}
    </ActionMenu>}
  </>;
}

function EconomicCountryFilter({ country, countries, onChange }: { country?: string; countries: string[]; onChange: (country?: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [search, setSearch] = useState('');
  const term = normalizeSearch(search);
  const matches = countries.filter(code => normalizeSearch(regionName(code) + ' ' + code).includes(term));
  const select = (code?: string) => { onChange(code); setAnchor(undefined); };

  return <>
    <button type="button" className="market-compact-button economic-country-toggle" aria-label="Filter by country" aria-haspopup="menu" aria-expanded={!!anchor}
      title={country ? regionName(country) : 'All Countries'} onClick={event => {
        setSearch('');
        setAnchor(anchor ? undefined : event.currentTarget);
      }}>
      {country && <CountryFlag code={country} />}{country ?? 'All Countries'} <span aria-hidden="true">▾</span>
    </button>
    {anchor && <ActionMenu anchor={anchor} alignEnd label="Country filter" onClose={() => setAnchor(undefined)} maxHeight={300}
      pinnedHeader={<div className="picker-header economic-country-search">
        <SearchField placeholder="Search" label="Search countries" value={search} onChange={setSearch} />
      </div>}>
      <button type="button" role="menuitemradio" aria-checked={!country} tabIndex={-1} onClick={() => select()}>All Countries</button>
      {matches.map(code => <button key={code} type="button" className="economic-country-option" role="menuitemradio"
        aria-checked={country === code} tabIndex={-1} onClick={() => select(code)}>
        <CountryFlag code={code} /><span className="economic-country-name">{regionName(code)}</span><span className="economic-country-code">{code}</span>
      </button>)}
      {!matches.length && <p className="empty-list">No countries found.</p>}
    </ActionMenu>}
  </>;
}

export function EconomicCalendarControls({ events, today, settings, onSettings }: {
  events: readonly EconomicEvent[]; today: string;
  settings: EconomicSettings; onSettings: (settings: EconomicSettings) => void;
}) {
  const date = settings.date ?? today;
  const countries = useMemo(() => [...new Set(events.map(event => event.country))]
    .sort((a, b) => regionName(a).localeCompare(regionName(b))), [events]);
  const range = economicRange(date, settings.view);
  const rangeStart = calendarUTC(range.start);
  const rangeEnd = calendarUTC(range.end);
  const crossYear = range.start.slice(0, 4) !== range.end.slice(0, 4);
  const includeYear = crossYear || range.start.slice(0, 4) !== today.slice(0, 4);
  const dateText = settings.view === 'Day'
    ? (includeYear ? dateWithYear : dayLabel).format(rangeStart)
    : settings.view === 'Month' ? monthLabel.format(rangeStart)
    : crossYear ? shortDate.format(rangeStart) + ' – ' + dateWithYear.format(rangeEnd)
    : (includeYear ? dateWithYear : shortDate).formatRange(rangeStart, rangeEnd);

  function step(amount: number) {
    const next = stepEconomicDate(date, settings.view, amount);
    onSettings({ ...settings, date: next === today ? undefined : next });
  }

  return <div className="economic-toolbar">
    <div className="economic-date-step" role="group" aria-label="Economic calendar date">
      <button type="button" className="market-compact-button" aria-label={`Previous ${settings.view.toLowerCase()}`} onClick={() => step(-1)}>‹</button>
      <span title={dateText}>{dateText}</span>
      <button type="button" className="market-compact-button" aria-label={`Next ${settings.view.toLowerCase()}`} onClick={() => step(1)}>›</button>
    </div>
    <div role="group" aria-label="Economic calendar period">
      {economicViews.map(view => <button key={view} type="button" className="market-compact-button"
        aria-pressed={settings.view === view} onClick={() => onSettings({ ...settings, view })}>{view}</button>)}
    </div>
    <EconomicImpactFilter selected={settings.impacts} onChange={impacts => onSettings({ ...settings, impacts })} />
    <EconomicCountryFilter country={settings.country} countries={countries} onChange={country => onSettings({ ...settings, country })} />
  </div>;
}

export function EconomicCalendar({ events, today, settings }: {
  events: readonly EconomicEvent[]; today: string; settings: EconomicSettings;
}) {
  const date = settings.date ?? today;
  const displayed = useMemo(() => economicEventGroups(events, date, settings), [events, date, settings]);

  return <section className="economic-calendar" aria-label="Economic Calendar">
    <div className="economic-scroll" key={date + settings.view}>
      <table className="economic-table" aria-label="Economic events">
        <thead><tr><th scope="col">Time (Local)</th><th scope="col">Event</th><th scope="col">Actual</th><th scope="col">Forecast</th><th scope="col">Previous</th></tr></thead>
        {!displayed.length && <tbody><tr><td className="economic-empty" colSpan={5}>No events for this period.</td></tr></tbody>}
        {displayed.map(day => <tbody key={day.date}>
          {settings.view !== 'Day' && <tr className="economic-day" data-today={day.date === today}><th scope="rowgroup" colSpan={5}>{dayLabel.format(calendarUTC(day.date))}</th></tr>}
          {day.records.map(event => <tr key={event.id}>
            <td><time dateTime={new Date(event.time).toISOString()}>{timeLabel.format(event.time)}</time></td>
            <td><div className="economic-event">
              <span className="economic-impact" data-impact={event.impact} aria-label={event.impact ? event.impact + ' impact' : 'Impact unavailable'}
                title={event.impact ? event.impact + ' impact' : 'Impact unavailable'}>{event.impact?.[0] ?? '–'}</span>
              <CountryFlag code={event.country} /><span title={event.name}>{event.name}</span>
            </div></td>
            <td data-tone={economicActualTone(event)}>{formatValue(event.actual, event.unit)}</td>
            <td>{formatValue(event.forecast, event.unit)}</td>
            <td>{formatValue(event.previous, event.unit)}</td>
          </tr>)}
        </tbody>)}
      </table>
    </div>
  </section>;
}
