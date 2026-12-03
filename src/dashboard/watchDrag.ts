import { useState } from 'react';
import type { DragEvent } from 'react';
import type { DropSide } from './marketData.ts';

type DragKind = 'folder' | 'list' | 'symbol' | 'column' | 'note' | 'result';
type Source = { kind: DragKind; id: string };
type Target = { id: string; side: DropSide | 'inside' };
const WATCH_DRAG = 'application/x-eagle-watchlist';

export function useWatchDrag() {
  const [source, setSource] = useState<Source | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  function end() {
    setSource(null);
    setTarget(null);
  }

  function drag(kind: DragKind, id: string) {
    return {
      draggable: true,
      onDragStart(event: DragEvent) {
        event.stopPropagation();
        event.dataTransfer.setData(WATCH_DRAG, id);
        event.dataTransfer.effectAllowed = 'move';
        setSource({ kind, id });
      },
      onDragEnd: end,
    };
  }

  function drop(id: string, accepts: (source: Source) => boolean, onMove: (source: Source, side: Target['side']) => void,
    axis: 'horizontal' | 'vertical' = 'vertical', isInside?: (source: Source, event: DragEvent) => boolean) {
    function side(event: DragEvent): Target['side'] {
      if (source && isInside?.(source, event)) return 'inside';
      const box = event.currentTarget.getBoundingClientRect();
      return (axis === 'horizontal' ? event.clientX < box.left + box.width / 2 : event.clientY < box.top + box.height / 2)
        ? 'before' : 'after';
    }
    return {
      'data-watch-drop': target?.id === id ? target?.side : undefined,
      onDragOver(event: DragEvent) {
        if (!source || !accepts(source) || !event.dataTransfer.types.includes(WATCH_DRAG)) return;
        event.stopPropagation();
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const position = side(event);
        if (target?.id !== id || target.side !== position) setTarget({ id, side: position });
      },
      onDragLeave(event: DragEvent) {
        const ViewNode = event.currentTarget.ownerDocument.defaultView?.Node ?? Node;
        if (event.relatedTarget instanceof ViewNode && event.currentTarget.contains(event.relatedTarget)) return;
        setTarget(current => current?.id === id ? null : current);
      },
      onDrop(event: DragEvent) {
        if (!source || !accepts(source) || event.dataTransfer.getData(WATCH_DRAG) !== source.id) return;
        event.stopPropagation();
        event.preventDefault();
        onMove(source, side(event));
        end();
      },
    };
  }

  return { drag, drop, source };
}
