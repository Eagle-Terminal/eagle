import { useState } from 'react';
import type { ReactNode } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { BubbleSourceGroup } from './bubbleChart.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

type PickerOption = { key: string; name: string; group?: BubbleSourceGroup };

export function BubbleChartPicker({ label, marker, value, options, groups, onSelect }: {
  label: string;
  marker: ReactNode;
  value: string;
  options: PickerOption[];
  groups?: readonly BubbleSourceGroup[];
  onSelect: (key: string) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<BubbleSourceGroup>();
  const selected = options.find(option => option.key === value);
  const term = normalizeSearch(query);
  const visible = options.filter(option => term ? normalizeSearch(option.name).includes(term) : !group || option.group === group);

  return <>
    <button type="button" className="bubble-chart-picker" aria-label={label} title={selected?.name ?? label}
      aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={event => {
        setQuery('');
        setGroup(selected?.group ?? groups?.[0]);
        setAnchor(anchor ? undefined : event.currentTarget);
      }}>
      <span className="bubble-chart-marker" aria-hidden="true">{marker}</span>
      <span>{selected?.name ?? 'Select'}</span>
    </button>
    {anchor && <ActionMenu anchor={anchor} label={label + ' options'} onClose={() => setAnchor(undefined)} maxHeight={300}
      pinnedHeader={<div className="bubble-chart-picker-search">
        <SearchField placeholder="Search" label={'Search ' + label.toLowerCase()} value={query} onChange={setQuery} />
      </div>}>
      <div className="bubble-chart-picker-body" data-source={Boolean(groups)} data-grouped={Boolean(groups) && !term}>
        {groups && !term && <div className="bubble-chart-picker-groups" role="group" aria-label="Source types">
          {groups.map(name => <button key={name} type="button" role="menuitemradio" aria-checked={name === group} tabIndex={-1}
            onClick={() => setGroup(name)}>{name}</button>)}
        </div>}
        <div className="bubble-chart-picker-options">
          {visible.map(option => <button key={option.key} type="button" role="menuitemradio" aria-checked={option.key === value}
            tabIndex={-1} onClick={() => { onSelect(option.key); setAnchor(undefined); }}>{option.name}</button>)}
          {!visible.length && <p className="empty-list">No results.</p>}
        </div>
      </div>
    </ActionMenu>}
  </>;
}
