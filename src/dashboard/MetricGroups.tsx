import type { ReactNode } from 'react';

export const METRIC_GROUPS = ['Results', 'Ratings and relative strength', 'Shares and dividends',
  'Growth and profitability', 'Balance sheet and valuation'] as const;

type MetricGroupData<T> = { name: string; fields: readonly T[] };

export function filterMetricGroups<T>(groups: readonly MetricGroupData<T>[], matches: (field: T, group: string) => boolean) {
  return groups.map(({ name, fields }) => ({
    name, fields: fields.filter(field => matches(field, name)),
  })).filter(group => group.fields.length);
}

export function MetricGroup({ name, count, expanded, toggle, children, dialog, tabIndex = dialog ? 0 : -1 }: {
  name: string; count?: number; expanded: boolean; toggle: () => void; children: ReactNode; dialog?: boolean; tabIndex?: number;
}) {
  return <div role="group" aria-label={name}>
    <div className="section-heading apps-section-heading">
      <button type="button" role={dialog ? undefined : 'menuitem'} tabIndex={tabIndex} aria-expanded={expanded}
        onClick={toggle}>{name}{count !== undefined && <span className="metric-field-count">{count}</span>}
        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span></button>
    </div>
    {expanded && children}
  </div>;
}
