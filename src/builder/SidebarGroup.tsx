import { useState, type ReactNode } from 'react';

type Props = {
  title: string;
  count: number;
  children: ReactNode;
};

export function SidebarGroup({ title, count, children }: Props) {
  const [expanded, setExpanded] = useState(true);
  return <>
    <div className="market-tree-row market-tree-folder">
      <button type="button" className="market-tree-name" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{title}<small>{count}</small>
      </button>
    </div>
    {expanded && children}
  </>;
}
