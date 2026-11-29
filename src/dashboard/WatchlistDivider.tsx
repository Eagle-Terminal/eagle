import { useRef } from 'react';
import type { PointerEvent } from 'react';

const MIN_WIDTH = 125;
const COMPACT_WIDTH = 136;
const DRAG_THRESHOLD = 4;
export const MAX_WATCH_TREE_WIDTH = 720;
const COLLAPSE_AT = 58;
const DEFAULT_WIDTH = 175;

export function WatchlistDivider({ sidebarId, collapsed, width, onPreview, onSave }: {
  sidebarId: string;
  collapsed: boolean;
  width?: number;
  onPreview: (width: number | undefined) => void;
  onSave: (width: number) => void;
}) {
  const drag = useRef<{ pointer: number; start: number; width: number; moved: boolean } | null>(null);
  const measure = (element: HTMLDivElement) => element.previousElementSibling?.getBoundingClientRect().width ?? 0;

  function limit(element: HTMLElement, requested: number) {
    const panelWidth = element.parentElement?.getBoundingClientRect().width || MAX_WATCH_TREE_WIDTH;
    const max = Math.min(MAX_WATCH_TREE_WIDTH, Math.max(MIN_WIDTH, panelWidth - 155));
    return requested < COLLAPSE_AT ? 0 : Math.round(Math.min(max, Math.max(MIN_WIDTH, requested)));
  }

  function toggle(element: HTMLDivElement) {
    onSave(collapsed ? limit(element, COMPACT_WIDTH) : 0);
  }

  function end(event: PointerEvent<HTMLDivElement>, save: boolean) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    const delta = event.clientX - current.start;
    if (!save) onPreview(undefined);
    else if (!current.moved && Math.abs(delta) < DRAG_THRESHOLD) toggle(event.currentTarget);
    else if (delta) onSave(limit(event.currentTarget, current.width + delta));
    else onPreview(undefined);
  }

  return <div className="market-watch-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label="Divisão entre pastas e Watchlist" aria-controls={sidebarId} aria-valuemin={0} aria-valuemax={MAX_WATCH_TREE_WIDTH}
    aria-valuenow={collapsed ? 0 : width ?? DEFAULT_WIDTH} title="Arraste para ajustar. Clique para abrir ou fechar."
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      drag.current = { pointer: event.pointerId, start: event.clientX, width: collapsed ? 0 : measure(event.currentTarget), moved: false };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onPointerMove={event => {
      const current = drag.current;
      if (!current || current.pointer !== event.pointerId) return;
      const delta = event.clientX - current.start;
      if (Math.abs(delta) >= DRAG_THRESHOLD) current.moved = true;
      if (current.moved) onPreview(limit(event.currentTarget, current.width + delta));
    }}
    onPointerUp={event => end(event, true)} onPointerCancel={event => end(event, false)}
    onLostPointerCapture={event => end(event, false)}
    onClick={event => { if (event.detail === 0) toggle(event.currentTarget); }}
    onKeyDown={event => {
      const current = collapsed ? 0 : measure(event.currentTarget) || width || DEFAULT_WIDTH;
      let next: number;
      switch (event.key) {
        case 'Home': next = 0; break;
        case 'End': next = MAX_WATCH_TREE_WIDTH; break;
        case 'Enter': next = collapsed ? COMPACT_WIDTH : 0; break;
        case 'ArrowLeft': next = current <= MIN_WIDTH ? 0 : current - 16; break;
        case 'ArrowRight': next = collapsed ? MIN_WIDTH : current + 16; break;
        default: return;
      }
      event.preventDefault();
      onSave(limit(event.currentTarget, next));
    }} />;
}
