import { useRef } from 'react';
import type { PointerEvent } from 'react';
import type { UpdateMarket } from './MarketPanels.tsx';

const MIN_WIDTH = 125;
export const MAX_WATCH_TREE_WIDTH = 174;
const DRAG_THRESHOLD = 4;
const COLLAPSE_AT = 58;

export function WatchlistSideAction({ onRight, update, onClose }: {
  onRight: boolean; update: UpdateMarket; onClose: () => void;
}) {
  return <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
    void update(current => ({ ...current, treeOnRight: !current.treeOnRight }));
    onClose();
  }}>Mover menu para a {onRight ? 'esquerda' : 'direita'}</button>;
}

export function WatchlistDivider({ sidebarId, width, onRight, onPreview, onSave }: {
  sidebarId: string;
  width: number;
  onRight: boolean;
  onPreview: (width: number | undefined) => void;
  onSave: (width: number) => void;
}) {
  const collapsed = width === 0;
  const direction = onRight ? -1 : 1;
  const drag = useRef<{ pointer: number; start: number; width: number; moved: boolean } | null>(null);
  const measure = (element: HTMLDivElement) => element.previousElementSibling?.getBoundingClientRect().width ?? 0;

  function limit(element: HTMLElement, requested: number) {
    const panelWidth = element.parentElement?.getBoundingClientRect().width || MAX_WATCH_TREE_WIDTH;
    const max = Math.min(MAX_WATCH_TREE_WIDTH, Math.max(MIN_WIDTH, panelWidth - 155));
    return requested < COLLAPSE_AT ? 0 : Math.round(Math.min(max, Math.max(MIN_WIDTH, requested)));
  }

  function toggle(element: HTMLDivElement) {
    onSave(collapsed ? limit(element, MAX_WATCH_TREE_WIDTH) : 0);
  }

  function end(event: PointerEvent<HTMLDivElement>, save: boolean) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    const delta = (event.clientX - current.start) * direction;
    if (!save) onPreview(undefined);
    else if (!current.moved && Math.abs(delta) < DRAG_THRESHOLD) toggle(event.currentTarget);
    else if (delta) onSave(limit(event.currentTarget, current.width + delta));
    else onPreview(undefined);
  }

  return <div className="market-watch-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label="Divisão entre pastas e Watchlist" aria-controls={sidebarId} aria-valuemin={0} aria-valuemax={MAX_WATCH_TREE_WIDTH}
    aria-valuenow={width} title="Arraste para ajustar. Clique para abrir ou fechar."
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
      const delta = (event.clientX - current.start) * direction;
      if (Math.abs(delta) >= DRAG_THRESHOLD) current.moved = true;
      if (current.moved) onPreview(limit(event.currentTarget, current.width + delta));
    }}
    onPointerUp={event => end(event, true)} onPointerCancel={event => end(event, false)}
    onLostPointerCapture={event => end(event, false)}
    onClick={event => { if (event.detail === 0) toggle(event.currentTarget); }}
    onKeyDown={event => {
      const current = collapsed ? 0 : measure(event.currentTarget) || width;
      let next: number;
      switch (event.key) {
        case 'Home': next = 0; break;
        case 'End': next = MAX_WATCH_TREE_WIDTH; break;
        case 'Enter': next = collapsed ? MAX_WATCH_TREE_WIDTH : 0; break;
        case 'ArrowLeft':
        case 'ArrowRight': {
          const grow = (event.key === 'ArrowRight') !== onRight;
          next = grow ? Math.max(MIN_WIDTH, current + 16) : current <= MIN_WIDTH ? 0 : current - 16;
          break;
        }
        default: return;
      }
      event.preventDefault();
      onSave(limit(event.currentTarget, next));
    }} />;
}
