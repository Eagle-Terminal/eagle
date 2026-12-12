import type { ReactNode } from 'react';

export const METRIC_GROUPS = ['Results', 'Ratings and relative strength', 'Shares and dividends',
  'Growth and profitability', 'Balance sheet and valuation'] as const;

type MetricGroupData<T> = { name: string; fields: readonly T[] };

export function filterMetricGroups<T>(groups: readonly MetricGroupData<T>[], matches: (field: T, group: string) => boolean) {
  return groups.map(({ name, fields }) => ({
    name, fields: fields.filter(field => matches(field, name)),
  })).filter(group => group.fields.length);
}

export function MetricGroup({ name, expanded, toggle, children, tabIndex = -1 }: {
  name: string; expanded: boolean; toggle: () => void; children: ReactNode; tabIndex?: number;
}) {
  return <div role="group" aria-label={name}>
    <div className="section-heading apps-section-heading">
      <button type="button" role="menuitem" tabIndex={tabIndex} aria-expanded={expanded}
        onClick={toggle}>{name}<span aria-hidden="true">{expanded ? '▾' : '▸'}</span></button>
    </div>
    {expanded && children}
  </div>;
}
