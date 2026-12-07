import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { calendarUTC, isWeekday } from './calendarDates.ts';
import { moverCalendarMonth } from './topMovers.ts';

const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const months = Array.from({ length: 12 }, (_, index) => monthLabel.format(new Date(Date.UTC(2020, index, 1))));
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthKey = (year: number, month: number) => String(year).padStart(4, '0') + '-' + String(month + 1).padStart(2, '0');

export function TopMoversDatePicker({ date, today, firstDate, weekdaysOnly, onSelect }: {
  date: string; today: string; firstDate?: string; weekdaysOnly?: boolean; onSelect: (date: string) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [shown, setShown] = useState(date.slice(0, 7));
  const formatted = dateLabel.format(calendarUTC(date));
  const [yearText, monthText] = shown.split('-');
  const year = Number(yearText);
  const month = Number(monthText) - 1;
  const maxDate = calendarUTC(today);
  const maxYear = maxDate.getUTCFullYear();
  const maxMonth = maxDate.getUTCMonth();
  const minYear = Math.min(maxYear, calendarUTC(firstDate ?? date).getUTCFullYear(), calendarUTC(date).getUTCFullYear());
  const adjacentMonth = (step: number) => new Date(Date.UTC(year, month + step, 1)).toISOString().slice(0, 7);
  const close = () => setAnchor(undefined);

  return <>
    <button type="button" className="market-compact-button top-mover-date-button" aria-label={'Select date: ' + formatted}
      aria-haspopup="dialog" aria-expanded={!!anchor} title={formatted}
      onClick={event => {
        if (anchor) { close(); return; }
        setShown(date.slice(0, 7));
        setAnchor(event.currentTarget);
      }}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10v9H3zm0 3h10M6 2v3m4-3v3" /></svg>
      {formatted}
    </button>
    {anchor && <ActionMenu anchor={anchor} alignEnd dialog label={weekdaysOnly ? 'Analyst ratings date' : 'Top Movers date'} onClose={close}>
      <div className="top-mover-calendar">
        <div className="top-mover-calendar-selects" data-month-arrows={weekdaysOnly}>
          {weekdaysOnly && <button type="button" aria-label="Previous month" disabled={shown <= monthKey(minYear, 0)}
            onClick={() => setShown(adjacentMonth(-1))}>‹</button>}
          <select aria-label="Month" value={month} onChange={event => setShown(monthKey(year, Number(event.currentTarget.value)))}>
            {months.map((label, index) => <option key={label} value={index} disabled={year === maxYear && index > maxMonth}>{label}</option>)}
          </select>
          <select aria-label="Year" value={year} onChange={event => {
            const nextYear = Number(event.currentTarget.value);
            setShown(monthKey(nextYear, nextYear === maxYear ? Math.min(month, maxMonth) : month));
          }}>
            {Array.from({ length: maxYear - minYear + 1 }, (_, index) => maxYear - index).map(value =>
              <option key={value} value={value}>{value}</option>)}
          </select>
          {weekdaysOnly && <button type="button" aria-label="Next month" disabled={shown >= monthKey(maxYear, maxMonth)}
            onClick={() => setShown(adjacentMonth(1))}>›</button>}
        </div>
        <div className="top-mover-calendar-grid">
          {weekdays.map(name => <span key={name}>{name}</span>)}
          {moverCalendarMonth(shown).map(day => <button type="button" key={day} disabled={day > today || (weekdaysOnly && !isWeekday(day))}
            aria-label={longDate.format(calendarUTC(day))} aria-pressed={day === date}
            data-other-month={!day.startsWith(shown)} onClick={() => {
              onSelect(day);
              close();
              anchor.focus();
            }}>{Number(day.slice(-2))}</button>)}
        </div>
      </div>
    </ActionMenu>}
  </>;
}
