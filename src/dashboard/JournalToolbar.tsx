import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { LocatedDashboard } from '../workspace.ts';
import { easternCalendarDate, shiftCalendarDays } from './calendarDates.ts';
import { allJournalDates, journalMonth, validJournalRange } from './journalView.ts';
import type { JournalRange } from './journalView.ts';

export function JournalToolbar({ pages, active, onPage, range, onRange, demo, onDemo, showFilters }: {
  pages: LocatedDashboard[]; active: string; onPage: (id: string) => void; range: JournalRange;
  onRange: (range: JournalRange) => void; demo: boolean; onDemo: (value: boolean) => void; showFilters: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [error, setError] = useState(false);
  const activeRange = Boolean(range.from || range.to);
  const today = easternCalendarDate();

  function selectRange(next: JournalRange) {
    onRange(next);
    setAnchor(undefined);
  }

  return <div className="journal-page-toolbar">
    <nav aria-label="Journal pages">
      {pages.map(page => <button key={page.id} type="button" aria-current={page.id === active ? 'page' : undefined}
        onClick={() => onPage(page.id)}>{page.name}</button>)}
    </nav>
    <div className="journal-page-controls">
      {demo && <span className="journal-pill" role="status">Demo data</span>}
      {showFilters && <><button type="button" aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={event => { setError(false); setAnchor(anchor ? undefined : event.currentTarget); }}>
        {activeRange ? [range.from ?? 'Any start', range.to ?? 'Any end'].join(' – ') : 'All Dates'} ▾
      </button>
      {activeRange && <button type="button" onClick={() => selectRange(allJournalDates)}>Clear Dates</button>}</>}
      <button type="button" aria-pressed={demo} onClick={() => onDemo(!demo)}>{demo ? 'Exit Demo' : 'Preview Demo'}</button>
    </div>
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
        <div className="journal-bar"><button type="submit" className="journal-primary">Apply</button></div>
      </form>
    </ActionMenu>}
  </div>;
}
