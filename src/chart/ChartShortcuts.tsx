import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent, RefObject } from 'react';
import type { Shortcut } from './ChartMenus.tsx';
import type { ReactNode } from 'react';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';

// Fires on pointerdown so the action lands even when a re-render would otherwise
// move the menu out from under the pointer before the click resolves; onClick
// keeps keyboard activation working.
function ToolbarMenuItem({ icon, label, active, run, close }: {
  icon?: ReactNode; label: string; active?: boolean; run: () => void; close: () => void;
}) {
  const act = () => { run(); close(); };
  return <button type="button" role="menuitem" tabIndex={-1} className="chart-toolbar-menu-item" aria-current={active || undefined} title={label}
    onPointerDown={event => { if (event.button === 0) { event.preventDefault(); act(); } }}
    onClick={event => { if (event.detail === 0) act(); }}>
    {icon && <span className="chart-menu-icon" aria-hidden="true">{icon}</span>}
    <span className="chart-toolbar-label">{label}</span>
  </button>;
}

const SLOT_WIDTH = 27;
const HOLD_DELAY = 180;
const REST_DELAY = 60; // A pointer only crossing the toolbar prepares nothing.
const DRAG_THRESHOLD = 4;
const slotStyle = (slot: number) => ({ gridColumn: slot + 1, gridRow: 1 });

type PlacedShortcut = { item: Shortcut; slot: number };
type Drag = {
  key: string;
  pointerId: number;
  x: number;
  y: number;
  dragging: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

export function useShortcutCapacity(toolbar: RefObject<HTMLDivElement | null>) {
  const [capacity, setCapacity] = useState(0);
  useLayoutEffect(() => {
    const element = toolbar.current;
    if (!element) return;
    const resize = () => setCapacity(Math.floor(element.clientWidth / SLOT_WIDTH));
    const Observer = element.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) { resize(); return; }
    const observer = new Observer(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [toolbar]);
  return capacity;
}

export function ChartShortcuts({ toolbar, capacity, shortcuts, groups, saveGroup, moveOut, separators, isActive, move, toggleSeparator, remove }: {
  groups: Map<string, Shortcut[]>;
  saveGroup: (label: string, id?: string) => void;
  moveOut: (key: string) => void;
  toolbar: RefObject<HTMLDivElement | null>;
  capacity: number;
  shortcuts: PlacedShortcut[];
  separators: number[];
  isActive: (item: Shortcut) => boolean | undefined;
  move: (key: string, slot: number) => void;
  toggleSeparator: (slot: number) => void;
  remove: (key: string) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<{ key: string; slot?: number } | null>(null);
  const [menu, setMenu] = useState<{ placed?: PlacedShortcut; anchor: HTMLElement; point?: { x: number; y: number } } | null>(null);
  const [editor, setEditor] = useState<{ anchor: HTMLElement; id?: string; label: string } | null>(null);
  const [opened, setOpened] = useState<{ anchor: HTMLButtonElement; item: Shortcut } | null>(null);

  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => { if (drag.current) clearTimeout(drag.current.timer); clearTimeout(resting.current); }, []);

  function slotAt(x: number, y: number) {
    const bar = toolbar.current;
    if (!bar || !bar.clientWidth) return;
    const box = bar.getBoundingClientRect();
    if (!box.width || x < box.left || x >= box.right || y < box.top || y >= box.bottom) return;
    const slot = Math.floor((x - box.left) * bar.clientWidth / box.width / SLOT_WIDTH);
    if (slot >= 0 && slot < capacity) return slot;
  }

  function showSlots(current: Drag, x: number, y: number) {
    clearTimeout(current.timer);
    current.dragging = true;
    const slot = slotAt(x, y);
    setPreview(previous => previous?.key === current.key && previous.slot === slot ? previous : { key: current.key, slot });
  }

  function start(event: PointerEvent<HTMLButtonElement>, key: string) {
    if (event.button !== 0 || drag.current) return;
    suppressClick.current = false;
    const { pointerId, clientX: x, clientY: y } = event;
    event.currentTarget.setPointerCapture?.(pointerId);
    // Applying a template must work even on a slow click. Moving the pointer
    // past the drag threshold still lets the user reorder the shortcut.
    const timer = key.startsWith('template:') ? undefined : setTimeout(() => {
      const current = drag.current;
      if (current?.pointerId === pointerId) showSlots(current, x, y);
    }, HOLD_DELAY);
    drag.current = { key, pointerId, x, y, dragging: false, timer };
  }

  function update(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    if (current.dragging || Math.hypot(event.clientX - current.x, event.clientY - current.y) >= DRAG_THRESHOLD) {
      showSlots(current, event.clientX, event.clientY);
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>, drop: boolean) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    clearTimeout(current.timer);
    drag.current = null;
    suppressClick.current = current.dragging;
    if (!current.dragging) return;
    setPreview(null);
    const destination = drop ? slotAt(event.clientX, event.clientY) : undefined;
    if (destination !== undefined) move(current.key, destination);
  }

  return <>
    <div ref={toolbar} className="chart-shortcuts" data-rearranging={preview ? '' : undefined}
      style={{ '--shortcut-width': SLOT_WIDTH + 'px' } as CSSProperties}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
        if (event.target === event.currentTarget) setMenu({ anchor: event.currentTarget, point: { x: event.clientX, y: event.clientY } });
      }}
      onPointerMove={update} onPointerUp={event => finish(event, true)}
      onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}>
      {preview && Array.from({ length: Math.max(0, capacity) }, (_, slot) => <span key={slot} aria-hidden="true"
        className="chart-shortcut-slot" data-target={slot === preview.slot ? '' : undefined} style={slotStyle(slot)} />)}
      {!preview && separators.filter(slot => slot > 0 && slot < capacity).map(slot => <span key={'sep' + slot}
        aria-hidden="true" className="chart-shortcut-divider" style={slotStyle(slot)} />)}
      {shortcuts.map(placed => <button key={placed.item.key} type="button" className="chart-head-button chart-shortcut"
        style={slotStyle(placed.slot)} data-source={preview?.key === placed.item.key ? '' : undefined} data-key={placed.item.key}
        data-group={groups.has(placed.item.key) || undefined}
        aria-expanded={groups.has(placed.item.key) ? opened?.item.key === placed.item.key : undefined}
        title={placed.item.label} aria-label={placed.item.label} aria-pressed={isActive(placed.item)} draggable={false}
        onPointerEnter={placed.item.prepare && (() => { clearTimeout(resting.current); resting.current = setTimeout(placed.item.prepare!, REST_DELAY); })}
        onPointerLeave={placed.item.prepare && (() => clearTimeout(resting.current))}
        onPointerDown={event => start(event, placed.item.key)}
        {...contextMenuHandlers(request => setMenu({ placed, anchor: request.anchor, point: request.point }))}
        onClick={event => {
          if (event.detail === 0 || !suppressClick.current) {
            if (groups.has(placed.item.key)) setOpened({ anchor: event.currentTarget, item: placed.item });
            else placed.item.activate(event.currentTarget);
          }
          suppressClick.current = false;
        }}>{groups.has(placed.item.key) ? <span>{placed.item.label}</span> : placed.item.icon ?? placed.item.barShort ?? placed.item.short}</button>)}
    </div>
    {menu && (() => {
      const placed = menu.placed;
      const slot = placed?.slot ?? 0;
      const group = placed && groups.has(placed.item.key) ? placed.item : undefined;
      const barIcon = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12" /></svg>;
      const trashIcon = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6.5 4V3h3v1M5 4l.7 9h4.6L11 4" /></svg>;
      return <ActionMenu anchor={menu.anchor} point={menu.point} label={`Options for ${placed?.item.label ?? 'favorites'}`}
        onClose={() => setMenu(null)}>
        <ToolbarMenuItem icon="+" label="Create group" run={() => setEditor({ anchor: menu.anchor, label: '' })} close={() => setMenu(null)} />
        {group && <ToolbarMenuItem icon="✎" label="Edit group" run={() => setEditor({ anchor: menu.anchor, id: group.key, label: group.label })} close={() => setMenu(null)} />}
        {placed && <>
          <ToolbarMenuItem icon={barIcon} label={separators.includes(slot) ? 'Remove left bar' : 'Bar on left'}
            run={() => toggleSeparator(slot)} close={() => setMenu(null)} />
          <ToolbarMenuItem icon={barIcon} label={separators.includes(slot + 1) ? 'Remove right bar' : 'Bar on right'}
            run={() => toggleSeparator(slot + 1)} close={() => setMenu(null)} />
          <ToolbarMenuItem icon={trashIcon} label={group ? 'Remove group' : 'Remove'} run={() => remove(placed.item.key)} close={() => setMenu(null)} />
        </>}
      </ActionMenu>;
    })()}
    {editor && <ActionMenu anchor={editor.anchor} dialog label={editor.id ? 'Edit group' : 'Create group'} onClose={() => setEditor(null)}>
      <form className="chart-group-editor" onSubmit={event => {
        event.preventDefault();
        if (!editor.label.trim()) return;
        saveGroup(editor.label, editor.id);
        setEditor(null);
      }}>
        <strong className="chart-group-title">{editor.id ? 'Edit group' : 'Create group'}</strong>
        <div className="create-fields">
          <input aria-label="Group name or emoji" placeholder="Name or emoji" maxLength={32}
            value={editor.label} onChange={event => setEditor({ ...editor, label: event.target.value })} />
          <button type="submit" className="create-submit" disabled={!editor.label.trim()}>{editor.id ? 'Save' : 'Create'}</button>
        </div>
      </form>
    </ActionMenu>}
    {opened && <ActionMenu anchor={opened.anchor} label={opened.item.label} onClose={() => setOpened(null)}
      maxHeight={320} pinnedHeader={<strong className="chart-group-title">{opened.item.label}</strong>}>
      {!groups.get(opened.item.key)?.length && <p className="chart-menu-empty">Drag favorites here</p>}
      {groups.get(opened.item.key)?.map(item => <div key={item.key} className="chart-menu-item chart-group-row">
        <ToolbarMenuItem icon={item.icon} label={item.label} active={isActive(item)}
          run={() => item.activate(opened.anchor)} close={() => setOpened(null)} />
        <button type="button" role="menuitem" tabIndex={-1} className="chart-group-return" title="Move back to toolbar"
          aria-label={`Move ${item.label} out of group`}
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault();
            moveOut(item.key);
          }}
          onClick={event => { if (event.detail === 0) moveOut(item.key); }}>
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5 4h7v7" /></svg>
        </button>
      </div>)}
    </ActionMenu>}
  </>;
}
