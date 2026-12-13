import { useState } from 'react';
import { MetricGroup } from '../dashboard/MetricGroups.tsx';
import { panelFieldValue, panelSections } from './metricSections.ts';
import type { PanelField } from './metricSections.ts';
import { useMetricSnapshots } from './useMetrics.ts';

export function MetricCatalogPicker({ symbol, search, closed, toggle, selected, onChoose,
  visible, fundamentals, hasResults, sections = panelSections, emptyMessage = 'No metrics found.',
  disableAdded, renderOption, localValues }: {
  symbol: string | null;
  sections?: typeof panelSections;
  search: string;
  closed: readonly string[];
  toggle: (name: string) => void;
  selected?: ReadonlySet<string>;
  onChoose: (key: string) => void;
  visible: ReadonlySet<string>;
  fundamentals?: Record<string, string | number>;
  hasResults?: boolean;
  emptyMessage?: string;
  disableAdded?: boolean;
  renderOption?: (field: PanelField, added: boolean, choose: () => void) => React.ReactNode;
  localValues?: ReadonlySet<string>;
}) {
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const dialog = Boolean(renderOption);
  const checking = onlyAvailable && Boolean(symbol);
  const snapshot = useMetricSnapshots(checking && symbol ? [symbol] : [], true)[symbol ?? ''];
  const matches = sections.map(section => {
    const families = section.families.map(family => ({
      name: family.name,
      fields: family.fields.filter(field => field.search.includes(search) && (!checking || localValues?.has(field.key) ||
        panelFieldValue(field.key, symbol, snapshot?.values, fundamentals) !== undefined)),
    })).filter(family => family.fields.length);
    return { name: section.name, families, count: families.reduce((sum, family) => sum + family.fields.length, 0) };
  }).filter(section => section.count);

  function option(field: PanelField) {
    const { label, key, metric } = field;
    const added = visible.has(key);
    if (renderOption) return renderOption(field, added, () => onChoose(key));
    return <button key={key} type="button" className="metric-catalog-option" tabIndex={-1}
      disabled={disableAdded && added}
      role={selected ? 'menuitemcheckbox' : 'menuitem'} aria-checked={selected?.has(key)}
      data-added={!selected && added || undefined} data-field={key}
      title={metric ? metric.name + ' · ' + key + '\n' + metric.logic : label}
      onClick={() => onChoose(key)}>{label}</button>;
  }

  return <>
    {symbol && <button type="button" role={dialog ? 'checkbox' : 'menuitemcheckbox'} tabIndex={dialog ? 0 : -1} aria-checked={onlyAvailable}
      onClick={() => setOnlyAvailable(!onlyAvailable)}>Available values only</button>}
    {checking && !snapshot ? <p className="empty-list" role="status">Loading metric values…</p>
      : !matches.length && !hasResults && <p className="empty-list" role="status">{emptyMessage}</p>}
    {matches.map(({ name, families, count }) => <MetricGroup key={name} name={name} count={count} dialog={dialog}
      expanded={Boolean(search) || !closed.includes(name)} toggle={() => toggle(name)}>
      {families.map(family => search || family.fields.length === 1 ? family.fields.map(option) :
        <MetricFamily key={family.name} name={family.name} count={family.fields.length} dialog={dialog}>
          {family.fields.map(option)}
        </MetricFamily>)}
    </MetricGroup>)}
  </>;
}

function MetricFamily({ name, count, children, dialog }: { name: string; count: number; children: React.ReactNode; dialog: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return <div role="group" aria-label={name} className="metric-family">
    <button type="button" role={dialog ? undefined : 'menuitem'} tabIndex={dialog ? 0 : -1} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{name}<span className="metric-field-count">{count}</span>
    </button>
    {expanded && children}
  </div>;
}
