import { useMemo, useState } from 'react';
import { MetricGroup } from '../dashboard/MetricGroups.tsx';
import type { Metric } from './catalog.ts';
import { groupPanelFields } from './metricSections.ts';
import type { PanelField } from './metricSections.ts';
import { useMetricSnapshots } from './useMetrics.ts';

export function MetricCatalogPicker({ symbol, catalog, search, closed, toggle, selected, onChoose,
  visible, fundamentals, hasResults }: {
  symbol: string | null;
  catalog: readonly Metric[];
  search: string;
  closed: readonly string[];
  toggle: (name: string) => void;
  selected?: ReadonlySet<string>;
  onChoose: (key: string) => void;
  visible: ReadonlySet<string>;
  fundamentals?: Record<string, string | number>;
  hasResults: boolean;
}) {
  const sections = useMemo(() => groupPanelFields(catalog), [catalog]);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const checking = onlyAvailable && Boolean(symbol);
  const snapshot = useMetricSnapshots(checking && symbol ? [symbol] : [], true)[symbol ?? ''];
  const matches = sections.map(section => {
    const families = section.families.map(family => ({
      name: family.name,
      fields: family.fields.filter(field => field.search.includes(search) && (!checking ||
        fundamentals?.[field.label] !== undefined || field.metric && snapshot?.values[field.metric.id] !== undefined)),
    })).filter(family => family.fields.length);
    return { name: section.name, families, count: families.reduce((sum, family) => sum + family.fields.length, 0) };
  }).filter(section => section.count);

  function option({ label, key, metric }: PanelField) {
    const added = visible.has(key);
    return <button key={key} type="button" className="metric-catalog-option" tabIndex={-1}
      role={selected ? 'menuitemcheckbox' : 'menuitem'} aria-checked={selected?.has(key)}
      data-added={!selected && added || undefined} data-field={key}
      title={metric ? metric.name + ' · ' + key + '\n' + metric.logic : label}
      onClick={() => onChoose(key)}>{label}</button>;
  }

  return <>
    {symbol && <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={onlyAvailable}
      onClick={() => setOnlyAvailable(!onlyAvailable)}>Available values only</button>}
    {checking && !snapshot ? <p className="empty-list" role="status">Loading metric values…</p>
      : !matches.length && !hasResults && <p className="empty-list" role="status">No metrics found.</p>}
    {matches.map(({ name, families, count }) => <MetricGroup key={name} name={name} count={count}
      expanded={Boolean(search) || !closed.includes(name)} toggle={() => toggle(name)}>
      {families.map(family => search || family.fields.length === 1 ? family.fields.map(option) :
        <MetricFamily key={family.name} name={family.name} count={family.fields.length}>
          {family.fields.map(option)}
        </MetricFamily>)}
    </MetricGroup>)}
  </>;
}

function MetricFamily({ name, count, children }: { name: string; count: number; children: React.ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return <div role="group" aria-label={name} className="metric-family">
    <button type="button" role="menuitem" tabIndex={-1} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{name}<span className="metric-field-count">{count}</span>
    </button>
    {expanded && children}
  </div>;
}
