import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { easternCalendarDate, shiftCalendarDays } from './calendarDates.ts';
import { allJournalDates, journalMonth, validJournalRange } from './journalView.ts';
import type { JournalRange } from './journalView.ts';

export function JournalControls({ range, onRange, demo, onDemo, showFilters }: {
  range: JournalRange; onRange: (range: JournalRange) => void; demo: boolean;
  onDemo: (value: boolean) => void; showFilters: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [error, setError] = useState(false);
  const activeRange = Boolean(range.from || range.to);
  const today = easternCalendarDate();

  function selectRange(next: JournalRange) {
    onRange(next);
    setAnchor(undefined);
  }

  return <div className="journal-header-controls">
    {showFilters && <button type="button" className="market-compact-button" aria-haspopup="dialog" aria-expanded={!!anchor}
      title={activeRange ? [range.from ?? 'Any start', range.to ?? 'Any end'].join(' – ') : 'Filter by date'}
      onClick={event => { setError(false); setAnchor(anchor ? undefined : event.currentTarget); }}>
      {activeRange ? 'Date Range' : 'All Dates'} ▾
    </button>}
    <button type="button" className="market-compact-button" data-demo={demo || undefined}
      aria-pressed={demo} onClick={() => onDemo(!demo)}>{demo ? 'Exit Demo' : 'Preview Demo'}</button>
    {anchor && showFilters && <ActionMenu anchor={anchor} alignEnd dialog label="Journal date range" onClose={() => setAnchor(undefined)}>
      <form className="journal-form journal-date-form" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const next = { from: String(fields.get('from') || '') || undefined, to: String(fields.get('to') || '') || undefined };
        if (validJournalRange(next)) selectRange(next);
        else setError(true);
      }}>
        <div className="journal-bar">
          <button type="button" onClick={() => selectRange({ from: shiftCalendarDays(today, -29), to: today })}>Last 30 Days</button>
          <button type="button" onClick={() => selectRange({ from: journalMonth(today), to: today })}>This Month</button>
          <button type="button" onClick={() => selectRange({ from: today.slice(0, 4) + '-01-01', to: today })}>YTD</button>
        </div>
        <div className="journal-form-pair">
          <label>From<input type="date" name="from" defaultValue={range.from} /></label>
          <label>To<input type="date" name="to" defaultValue={range.to} /></label>
        </div>
        {error && <span role="alert">Choose an end date on or after the start date.</span>}
        <div className="journal-bar"><button type="button" onClick={() => selectRange(allJournalDates)}>All Dates</button>
          <button type="submit" className="journal-primary">Apply</button></div>
      </form>
    </ActionMenu>}
  </div>;
}
