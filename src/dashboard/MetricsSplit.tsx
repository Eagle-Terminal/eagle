
import { useRef } from 'react';
import type { PointerEvent } from 'react';
import type { MetricsSplitSide } from './metricsProfilePreferences.ts';

type Drag = { y: number; height: number; scale: number; limit: number; pointerId: number };

export function MetricsSplit({ side, preview, save }: {
  side: MetricsSplitSide; preview: (height?: number) => void; save: (height: number) => Promise<boolean>;
}) {
  const drag = useRef<Drag>(null);
  const direction = side === 'above' ? 1 : -1;
  function measure(line: HTMLHRElement) {
    const group = (side === 'above' ? line.previousElementSibling : line.nextElementSibling) as HTMLElement;
    const viewport = line.closest<HTMLElement>('.grid-panel-content') ?? line.parentElement!;
    const toolbar = line.closest('.market-fundamentals')?.querySelector<HTMLElement>('.fundamentals-tools');
    const scale = viewport.offsetHeight ? viewport.getBoundingClientRect().height / viewport.offsetHeight || 1 : 1;
    const groupHeight = group.getBoundingClientRect().height;
    const height = (side === 'below' && !line.parentElement?.hasAttribute('data-resized')
      ? Math.max(groupHeight, viewport.getBoundingClientRect().bottom - line.getBoundingClientRect().bottom)
      : groupHeight) / scale;
    const limit = Math.max(0, Math.floor(viewport.getBoundingClientRect().height / scale - (toolbar?.offsetHeight ?? 18) - line.offsetHeight));
    return { height, limit, scale };
  }
  function nextHeight(start: Drag, event: PointerEvent<HTMLHRElement>) {
    return Math.max(0, Math.min(start.limit, Math.round(start.height + direction * (event.clientY - start.y) / start.scale)));
  }
  function cancel() {
    drag.current = null;
    preview();
  }

  return <hr className="metric-divider metrics-fixed-divider" role="separator" aria-label="Resize results and metrics"
    aria-orientation="horizontal" tabIndex={0} onPointerDown={event => {
      if (event.button !== 0) return;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = { ...measure(event.currentTarget), y: event.clientY, pointerId: event.pointerId };
    }} onPointerMove={event => {
      if (drag.current?.pointerId === event.pointerId) preview(nextHeight(drag.current, event));
    }} onPointerUp={event => {
      const current = drag.current;
      if (current?.pointerId !== event.pointerId) return;
      const height = nextHeight(current, event);
      drag.current = null;
      if (event.clientY === current.y) { preview(); return; }
      void save(height).finally(() => { if (!drag.current) preview(); });
    }} onPointerCancel={cancel} onLostPointerCapture={() => { if (drag.current) cancel(); }} onKeyDown={event => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const { height, limit } = measure(event.currentTarget);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? limit :
        Math.max(0, Math.min(limit, Math.round(height + direction * (event.key === 'ArrowDown' ? 8 : -8))));
      void save(next);
    }} />;
}
