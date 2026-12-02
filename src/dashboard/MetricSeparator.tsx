import { useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { MetricDividerStyle } from './metricsProfilePreferences.ts';
import { SeparatorActions } from './SeparatorActions.tsx';

type Resize = { pointerId: number; pointerStart: number; length: number; scale: number; limit: number };

export function MetricSeparator({ style, columnsAhead, save, remove }: {
  style?: MetricDividerStyle; columnsAhead: number; save: (style: MetricDividerStyle) => Promise<boolean>; remove: () => void;
}) {
  const line = useRef<HTMLDivElement>(null);
  const resize = useRef<Resize>(null);
  const [preview, setPreview] = useState<number>();
  const [menu, setMenu] = useState<MenuAnchor<HTMLDivElement>>();
  const orientation = style?.orientation ?? 'horizontal';
  const vertical = orientation === 'vertical';
  const length = preview !== undefined ? preview + 'px' : style?.unit === 'px' || vertical ? (style?.length ?? 65) + 'px' : (style?.length ?? 65) + '%';

  function measure() {
    const element = line.current!;
    const bounds = element.getBoundingClientRect();
    const displayedLength = vertical ? bounds.height : bounds.width;
    const layoutLength = vertical ? element.offsetHeight : element.offsetWidth;
    const scale = displayedLength && layoutLength ? displayedLength / layoutLength : 1;
    const panelWidth = element.closest('.market-metrics')?.getBoundingClientRect().right ?? 0;
    return {
      scale,
      length: Math.round(displayedLength / scale) || style?.length || 65,
      limit: vertical || panelWidth <= bounds.left ? Infinity : Math.max(10, Math.floor((panelWidth - bounds.left) / scale)),
    };
  }

  function pointerLength(event: PointerEvent<HTMLButtonElement>, start: Resize) {
    const pointer = vertical ? event.clientY : event.clientX;
    return Math.max(10, Math.min(start.limit, Math.round(start.length + (pointer - start.pointerStart) / start.scale)));
  }

  function cancelResize() {
    resize.current = null;
    setPreview(undefined);
  }

  return <>
    <div ref={line} className="metric-separator" data-orientation={orientation} tabIndex={0} aria-label="Metric separator"
      style={{ '--metric-divider-length': length, '--metric-divider-columns': columnsAhead } as CSSProperties}
      {...contextMenuHandlers<HTMLDivElement>(setMenu)}>
      <hr className="metric-divider" aria-orientation={orientation} />
      <button type="button" className="metric-divider-resize" aria-label="Resize metric separator" onDragStart={event => event.preventDefault()}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          resize.current = { ...measure(), pointerId: event.pointerId, pointerStart: vertical ? event.clientY : event.clientX };
        }}
        onPointerMove={event => {
          const start = resize.current;
          if (start?.pointerId === event.pointerId) setPreview(pointerLength(event, start));
        }}
        onPointerUp={event => {
          const start = resize.current;
          if (start?.pointerId !== event.pointerId) return;
          const next = pointerLength(event, start);
          resize.current = null;
          if (next === start.length) setPreview(undefined);
          else {
            setPreview(next);
            void save({ orientation, length: next, unit: 'px' }).finally(() => {
              if (!resize.current) setPreview(undefined);
            });
          }
        }}
        onPointerCancel={cancelResize} onLostPointerCapture={() => { if (resize.current) cancelResize(); }}
        onKeyDown={event => {
          const negative = vertical ? 'ArrowUp' : 'ArrowLeft';
          const positive = vertical ? 'ArrowDown' : 'ArrowRight';
          if (event.key !== negative && event.key !== positive) return;
          event.preventDefault();
          const measured = measure();
          void save({ orientation, length: Math.max(10, Math.min(measured.limit, measured.length + (event.key === positive ? 8 : -8))), unit: 'px' });
        }} />
    </div>
    {menu && <SeparatorActions {...menu} label="Metric separator actions" orientation={orientation}
      onClose={() => setMenu(undefined)} onDelete={remove} onRotate={next => void save({ orientation: next, length: measure().length, unit: 'px' })} />}
  </>;
}
