import { useCallback, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** Lists up to this size are mounted whole, exactly as before. */
export const WINDOWED_ROWS = 60;
const OVERSCAN = 12;
// The window moves in steps, so a scroll event only renders when it crosses one.
const STEP = 6;

/** Row indexes to mount, with the empty space before each one and after the last. */
export function rowWindow(total: number, scrollTop: number, viewHeight: number, rowHeight: number, kept: readonly number[] = []) {
  const top = Math.floor(Math.max(0, scrollTop) / rowHeight / STEP) * STEP;
  const start = Math.min(Math.max(0, top - OVERSCAN), Math.max(0, total - 1));
  const end = Math.min(total, top + Math.ceil(viewHeight / rowHeight) + STEP + OVERSCAN);
  const indexes = new Set(kept.filter(index => index >= 0 && index < total && (index < start || index >= end)));
  for (let index = start; index < end; index++) indexes.add(index);
  let next = 0;
  const rows = [...indexes].sort((a, b) => a - b).map(index => {
    const skipped = index - next;
    next = index + 1;
    return { index, skipped };
  });
  return { rows, after: total - next };
}

/**
 * Mounts only the rows near the visible part of a long table. Every row has the same height, read from the first one.
 * `kept` rows stay mounted out of view: removing the row being dragged or holding the focus would drop the gesture.
 */
export function useRowWindow(viewport: RefObject<HTMLElement | null>, total: number, rowSelector: string, kept: readonly number[]) {
  const enabled = total > WINDOWED_ROWS;
  const [view, setView] = useState({ top: 0, height: 600, row: 28 });
  const measure = useCallback(() => {
    const element = viewport.current;
    const row = element?.querySelector<HTMLElement>(rowSelector);
    if (!element || !row?.offsetHeight) return;
    const next = { top: Math.floor(element.scrollTop / row.offsetHeight / STEP) * STEP * row.offsetHeight, height: element.clientHeight, row: row.offsetHeight };
    setView(current => current.top === next.top && current.height === next.height && current.row === next.row ? current : next);
  }, [viewport, rowSelector]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!enabled || !element) return;
    element.addEventListener('scroll', measure, { passive: true });
    if (typeof ResizeObserver !== 'function') { measure(); return () => element.removeEventListener('scroll', measure); }
    // Reports after the browser's own layout, first size included, so nothing here forces one. The table changes size
    // with the row height, which columns, density and zoom affect.
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => {
      element.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [enabled, measure, viewport]);
  if (!enabled) return undefined;
  return { ...rowWindow(total, view.top, view.height, view.row, kept), rowHeight: view.row };
}
