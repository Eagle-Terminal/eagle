import { useMemo, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { watchSourceKey } from './marketData.ts';
import type { MarketData, WatchSource } from './marketData.ts';
import { reportResults } from './reports.ts';
import type { ReportScreen } from './reports.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

const countFormat = new Intl.NumberFormat('en-US');

export function ReportsPanel({ data, selected, expanded, onChoose }: {
  data: MarketData;
  selected: ReportScreen[];
  expanded: boolean;
  onChoose: (anchor: HTMLButtonElement) => void;
}) {
  const rows = useMemo(() => reportResults(data, selected), [data, selected]);
  if (!rows.length) return <div className="reports-empty">
    <svg className="reports-empty-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20h16M6 17v-4h3v4m2 0V9h3v8m2 0V5h3v12" />
    </svg>
    <h3>Monitor Your Screeners</h3>
    <p>Track the result counts of your saved scans in one place.</p>
    <button type="button" className="market-compact-button reports-select reports-start" aria-haspopup="dialog" aria-expanded={expanded}
      onClick={event => onChoose(event.currentTarget)}>Add Your First Screener</button>
  </div>;

  return <div className="reports-results">
    <table aria-label="Screener results">
      <thead><tr><th scope="col">Name</th><th scope="col">Results</th></tr></thead>
      <tbody>{rows.map(row => <tr key={watchSourceKey(row)}>
        <td title={row.name}>{row.name}</td><td title={row.partial ? `${row.covered}/${row.total} daily histories` : undefined}>{row.pending ? "…" : row.partial ? `${countFormat.format(row.count)} (partial)` : countFormat.format(row.count)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function ReportsPicker({ anchor, point, screens, selected, onChange, onClose }: {
  anchor: HTMLButtonElement;
  point?: { x: number; y: number };
  screens: ReportScreen[];
  selected: ReportScreen[];
  onChange: (selection: WatchSource[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const keys = new Set(selected.map(watchSourceKey));
  const options = screens.filter(screen => normalizeSearch(screen.name).includes(search));
  const source = ({ kind, id }: ReportScreen): WatchSource => ({ kind, id });

  return <ActionMenu anchor={anchor} point={point} alignEnd={!point} dialog label="Choose Screeners" maxHeight={300} onClose={onClose}
    pinnedHeader={<div className="picker-header reports-picker-header">
      <SearchField label="Search screeners" placeholder="Search" value={query} onChange={setQuery} />
    </div>}>
    <div className="reports-picker">
      {options.map(screen => {
        const key = watchSourceKey(screen);
        return <label key={key} title={screen.name}>
          <input type="checkbox" checked={keys.has(key)} onChange={event => {
            const next = event.target.checked
              ? [...selected, screen] : selected.filter(item => watchSourceKey(item) !== key);
            onChange(next.map(source));
          }} />
          <span>{screen.name}</span>
        </label>;
      })}
      {!options.length && <p className="empty-list">{screens.length ? 'No matching screeners.' : 'Save a screener in Watchlist to track it here.'}</p>}
      <div className="reports-picker-actions">
        <button type="button" disabled={!selected.length} onClick={() => onChange([])}>Clear All</button>
        <button type="button" disabled={selected.length === screens.length} onClick={() => onChange(screens.map(source))}>Select All</button>
      </div>
    </div>
  </ActionMenu>;
}
