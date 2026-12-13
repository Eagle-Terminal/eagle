import type { ReactNode } from 'react';

type MetricGroupData<T> = { name: string; fields: readonly T[] };

export function filterMetricGroups<T>(groups: readonly MetricGroupData<T>[], matches: (field: T, group: string) => boolean) {
  return groups.map(({ name, fields }) => ({
    name, fields: fields.filter(field => matches(field, name)),
  })).filter(group => group.fields.length);
}

export function MetricGroup({ name, count, expanded, toggle, children }: {
  name: string; count?: number; expanded: boolean; toggle: () => void; children: ReactNode;
}) {
  return <div role="group" aria-label={name}>
    <div className="section-heading apps-section-heading">
      <button type="button" role="menuitem" tabIndex={-1} aria-expanded={expanded}
        onClick={toggle}>{name}{count !== undefined && <span className="metric-field-count">{count}</span>}
        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span></button>
    </div>
    {expanded && children}
  </div>;
}
