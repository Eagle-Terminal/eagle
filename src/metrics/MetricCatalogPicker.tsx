import { useState } from 'react';
import { MetricGroup } from '../dashboard/MetricGroups.tsx';
import type { Metric } from './catalog.ts';
import { useMetricSnapshots } from './useMetrics.ts';

const pageSize = 48;
const count = new Intl.NumberFormat();

export function MetricCatalogPicker({ symbol, matches, total, search, clearSearch, selected, onChoose }: {
  symbol: string | null;
  matches: readonly Metric[];
  total: number;
  search: string;
  clearSearch: () => void;
  selected?: ReadonlySet<string>;
  onChoose: (key: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const open = expanded || Boolean(search);
  const checkingValues = open && onlyAvailable && Boolean(symbol);
  const snapshot = useMetricSnapshots(checkingValues && symbol ? [symbol] : [], true)[symbol ?? ''];
  if (!matches.length) return null;

  const fields = checkingValues ? matches.filter(metric => snapshot?.values[metric.id] !== undefined) : matches;
  return <MetricGroup name={'Lab & MarketSurge (' + count.format(total) + ')'} expanded={open}
    toggle={() => {
      if (search) clearSearch();
      else setExpanded(!expanded);
    }}>
    {symbol && <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={onlyAvailable}
      onClick={() => setOnlyAvailable(!onlyAvailable)}>Available values only</button>}
    {checkingValues && !snapshot ? <p className="empty-list" role="status">Loading metric values…</p>
      : <MetricCatalogResults key={JSON.stringify([search, checkingValues])} fields={fields} selected={selected} onChoose={onChoose} />}
  </MetricGroup>;
}

function MetricCatalogResults({ fields, selected, onChoose }: {
  fields: readonly Metric[];
  selected?: ReadonlySet<string>;
  onChoose: (key: string) => void;
}) {
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.max(0, Math.ceil(fields.length / pageSize) - 1));
  const start = current * pageSize;
  const end = Math.min(start + pageSize, fields.length);
  if (!fields.length) return <p className="empty-list" role="status">No metrics with values.</p>;

  return <>
    <div className="metric-catalog-pagination">
      <button type="button" role="menuitem" tabIndex={-1} disabled={start === 0} onClick={() => setPage(current - 1)}>Previous</button>
      <span role="status">{count.format(start + 1)}–{count.format(end)} of {count.format(fields.length)}</span>
      <button type="button" role="menuitem" tabIndex={-1} disabled={end === fields.length} onClick={() => setPage(current + 1)}>Next</button>
    </div>
    {fields.slice(start, end).map(metric => <button key={metric.id} className="metric-catalog-option" type="button" tabIndex={-1}
      role={selected ? 'menuitemcheckbox' : 'menuitem'} aria-checked={selected?.has(metric.formulaKey)}
      title={metric.logic} onClick={() => onChoose(metric.formulaKey)}>
      <span>{metric.name}</span> <code>{metric.formulaKey}</code>
    </button>)}
  </>;
}
