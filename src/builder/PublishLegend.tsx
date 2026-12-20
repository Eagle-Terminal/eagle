import { useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { ColorPicker } from '../chart/ColorPicker.tsx';
import { WatchActionIcon } from '../dashboard/WatchActionIcon.tsx';
import { Icon } from './BuilderToolbar.tsx';
import type { LegendItem } from './publishDraft.ts';
import '../chart/chart.css';
import './publish-legend.css';

function LegendColor({ color, label, change }: {
  color: string; label: string; change: (color: string) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const hex = menu.current?.querySelector<HTMLInputElement>('.chart-cpick-hex');
    hex?.focus({ preventScroll: true });
    hex?.select();
  }, [anchor]);

  return <div className="eb-legend-color" onKeyDownCapture={event => {
    if (anchor && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setAnchor(undefined);
      anchor.focus({ preventScroll: true });
    }
  }}>
    <button type="button" aria-label={label} title={color} aria-haspopup="dialog" aria-expanded={!!anchor}
      onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>
      <span style={{ backgroundColor: color }}/><Icon name="down" size={13}/>
    </button>
    {anchor && <ActionMenu dialog anchor={anchor} menuRef={menu} label={label + ' options'} onClose={() => setAnchor(undefined)}>
      <ColorPicker color={color} change={change}/>
    </ActionMenu>}
  </div>;
}

type Props = {
  title: string; onTitle: (title: string) => void;
  items: LegendItem[]; onChange: (items: LegendItem[]) => void;
};

export function PublishLegend({ title, onTitle, items, onChange }: Props) {
  const [editing, setEditing] = useState(false);
  const [drag, setDrag] = useState<{ from: number; to: number }>();
  const list = useRef<HTMLDivElement>(null);
  const focus = useRef<{ index: number; selector: string }>(null);
  useLayoutEffect(() => {
    if (!focus.current) return;
    const { index, selector } = focus.current;
    list.current?.children[index]?.querySelector<HTMLElement>(selector)?.focus();
    focus.current = null;
  }, [items]);

  function update(index: number, patch: Partial<LegendItem>) {
    onChange(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    focus.current = { index: to, selector: '.eb-legend-handle' };
    onChange(next);
  }
  function add() {
    focus.current = { index: items.length, selector: 'input[type=text]' };
    onChange([...items, { id: crypto.randomUUID(), color: '#E0B669', name: '', description: '' }]);
  }

  return <section className="eb-pub-legend" aria-label="Legend">
    <div className="eb-pub-heading">
      {editing ? <input type="text" autoFocus aria-label="Legend title" defaultValue={title} maxLength={80}
        onFocus={event => event.currentTarget.select()}
        onBlur={event => {
          const value = event.currentTarget.value.trim();
          if (value) onTitle(value);
          setEditing(false);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setEditing(false); }
        }}/> : <>
        <h3>{title}</h3>
        <button type="button" className="eb-legend-edit" aria-label="Edit legend title" title="Edit legend title"
          onClick={() => setEditing(true)}><WatchActionIcon kind="edit"/></button>
      </>}
      <small>Optional</small>
      <button type="button" className="eb-legend-add" onClick={add}><Icon name="new" size={14}/>Add item</button>
    </div>
    {!!items.length && <div className="eb-legend-columns" aria-hidden="true">
      <span>Color</span><span>Name</span><span>Description</span>
    </div>}
    <div ref={list}>
      {items.map(({ id, color, name, description }, index) => <div key={id} className="eb-legend-record"
        data-dragging={drag?.from === index || undefined}
        data-drop={drag && drag.to === index && drag.from !== index ? drag.from < index ? 'below' : 'above' : undefined}>
        <button type="button" className="eb-legend-handle" aria-label={'Reorder legend item ' + (index + 1)}
          title="Drag or use the up and down arrow keys to reorder" aria-keyshortcuts="ArrowUp ArrowDown"
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            move(index, index + (event.key === 'ArrowUp' ? -1 : 1));
          }}
          onPointerDown={event => {
            if (event.button !== 0 || items.length < 2) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({ from: index, to: index });
          }}
          onPointerMove={event => {
            if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const target = Array.from(list.current!.children).findIndex(row => row.getBoundingClientRect().bottom > event.clientY);
            const to = target < 0 ? items.length - 1 : target;
            if (to !== drag.to) setDrag({ ...drag, to });
          }}
          onPointerUp={() => { if (drag) move(drag.from, drag.to); setDrag(undefined); }}
          onLostPointerCapture={() => setDrag(undefined)}/>
        <LegendColor color={color} label={'Legend color ' + (index + 1)} change={value => update(index, { color: value })}/>
        <input type="text" aria-label={'Legend name ' + (index + 1)} value={name} placeholder="Name" maxLength={80}
          onChange={event => update(index, { name: event.target.value })}/>
        <input type="text" aria-label={'Legend description ' + (index + 1)} value={description} placeholder="Description"
          onChange={event => update(index, { description: event.target.value })}/>
        <button type="button" className="eb-legend-delete" aria-label={'Remove legend item ' + (index + 1)}
          title="Remove item" onClick={() => onChange(items.filter(item => item.id !== id))}>
          <WatchActionIcon kind="delete"/>
        </button>
      </div>)}
    </div>
  </section>;
}
