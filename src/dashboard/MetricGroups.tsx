import type { ReactNode } from 'react';

export const METRIC_GROUPS = ['Results', 'Ratings and relative strength', 'Shares and dividends',
  'Growth and profitability', 'Balance sheet and valuation'] as const;

export function MetricGroup({ name, expanded, toggle, children }: {
  name: string; expanded: boolean; toggle: () => void; children: ReactNode;
}) {
  return <div role="group" aria-label={name}>
    <div className="section-heading apps-section-heading">
      <button type="button" role="menuitem" tabIndex={-1} aria-expanded={expanded}
        onClick={toggle}>{name}<span aria-hidden="true">{expanded ? '▾' : '▸'}</span></button>
    </div>
    {expanded && children}
  </div>;
}
