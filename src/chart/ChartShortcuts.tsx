import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent, RefObject } from 'react';
import type { Shortcut } from './ChartMenus.tsx';

const SLOT_WIDTH = 27;
const HOLD_DELAY = 180;
const DRAG_THRESHOLD = 4;
const slotStyle = (slot: number) => ({ gridColumn: slot + 1, gridRow: 1 });

type PlacedShortcut = { item: Shortcut; slot: number };
type Drag = {
  key: string;
  pointerId: number;
  x: number;
  y: number;
  dragging: boolean;
  timer: ReturnType<typeof setTimeout>;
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

export function ChartShortcuts({ toolbar, capacity, shortcuts, isActive, move }: {
  toolbar: RefObject<HTMLDivElement | null>;
  capacity: number;
  shortcuts: PlacedShortcut[];
  isActive: (item: Shortcut) => boolean | undefined;
  move: (key: string, slot: number) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<{ key: string; slot?: number } | null>(null);

  useEffect(() => () => { if (drag.current) clearTimeout(drag.current.timer); }, []);

  function slotAt(x: number, y: number) {
    const bar = toolbar.current;
    if (!bar || !bar.clientWidth) return;
    const box = bar.getBoundingClientRect();
    if (!box.width || x < box.left || x >= box.right || y < box.top || y >= box.bottom) return;
    const slot = Math.floor((x - box.left) * bar.clientWidth / box.width / SLOT_WIDTH);
    if (slot < capacity) return slot;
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
    const timer = setTimeout(() => {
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

  return <div ref={toolbar} className="chart-shortcuts" data-rearranging={preview ? '' : undefined}
    style={{ '--shortcut-width': SLOT_WIDTH + 'px' } as CSSProperties}
    onPointerMove={update} onPointerUp={event => finish(event, true)}
    onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}>
    {preview && Array.from({ length: capacity }, (_, slot) => <span key={slot} aria-hidden="true"
      className="chart-shortcut-slot" data-target={slot === preview.slot ? '' : undefined} style={slotStyle(slot)} />)}
    {shortcuts.map(({ item, slot }) => <button key={item.key} type="button" className="chart-head-button chart-shortcut"
      style={slotStyle(slot)} data-source={preview?.key === item.key ? '' : undefined}
      title={item.label} aria-label={item.label} aria-pressed={isActive(item)} draggable={false}
      onPointerDown={event => start(event, item.key)}
      onClick={event => {
        if (event.detail === 0 || !suppressClick.current) item.activate();
        suppressClick.current = false;
      }}>{item.short}</button>)}
  </div>;
}
