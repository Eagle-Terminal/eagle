import { useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { MetricDividerStyle } from './metricsProfilePreferences.ts';
import { SeparatorActions } from './SeparatorActions.tsx';

type Resize = { mode: 'length' | 'thickness'; pointerId: number; pointerStart: number; value: number; scale: number; min: number; max: number };

export function MetricSeparator({ style, column, lastColumn, save, remove, betweenColumns = false }: {
  style?: MetricDividerStyle; column: number; lastColumn: boolean; betweenColumns?: boolean; save: (style: MetricDividerStyle) => Promise<boolean>; remove: () => void;
}) {
  const line = useRef<HTMLDivElement>(null);
  const resize = useRef<Resize>(null);
  const [preview, setPreview] = useState<{ mode: Resize['mode']; value: number }>();
  const [menu, setMenu] = useState<MenuAnchor<HTMLDivElement>>();
  const savedOrientation = style?.orientation ?? 'horizontal';
  const orientation = betweenColumns ? 'vertical' : savedOrientation;
  const vertical = orientation === 'vertical';
  const length = preview?.mode === 'length' ? preview.value + 'px' : style?.unit === 'px' || vertical ? (style?.length ?? 65) + 'px' : (style?.length ?? 65) + '%';

  function measure() {
    const element = line.current!;
    const bounds = element.getBoundingClientRect();
    const displayedLength = vertical ? bounds.height : bounds.width;
    const layoutLength = vertical ? element.offsetHeight : element.offsetWidth;
    const scale = displayedLength && layoutLength ? displayedLength / layoutLength : 1;
    const gridRight = element.closest('.market-metrics, .metric-result-divider')?.getBoundingClientRect().right ?? 0;
    const viewportRight = element.closest('.market-metrics-scroll')?.getBoundingClientRect().right ?? 0;
    const rightEdge = Math.max(gridRight, viewportRight);
    return {
      scale,
      length: Math.round(displayedLength / scale) || style?.length || 65,
      limit: vertical || rightEdge <= bounds.left ? Infinity : Math.max(10, Math.floor((rightEdge - bounds.left) / scale)),
    };
  }

  const thickness = style?.thickness ?? 1;

  function pointerPosition(event: PointerEvent<HTMLButtonElement>, mode: Resize['mode']) {
    return vertical === (mode === 'length') ? event.clientY : event.clientX;
  }

  function pointerValue(event: PointerEvent<HTMLButtonElement>, start: Resize) {
    return Math.max(start.min, Math.min(start.max, Math.round(start.value + (pointerPosition(event, start.mode) - start.pointerStart) / start.scale)));
  }

  function saveValue(mode: Resize['mode'], value: number) {
    return mode === 'length' ? save({ ...style, orientation: savedOrientation, length: value, unit: 'px' })
      : save({ orientation: savedOrientation, length: style?.length ?? 65, unit: style?.unit, thickness: value });
  }

  function cancelResize() {
    resize.current = null;
    setPreview(undefined);
  }

  function resizeHandle(mode: Resize['mode']) {
    return <button type="button" className={mode === 'length' ? 'metric-divider-resize' : 'metric-divider-thickness'}
      aria-label={mode === 'length' ? 'Resize metric separator' : 'Adjust metric separator thickness'} onDragStart={event => event.preventDefault()}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          const measured = measure();
          resize.current = { mode, pointerId: event.pointerId, pointerStart: pointerPosition(event, mode),
            value: mode === 'length' ? measured.length : thickness, scale: measured.scale,
            min: mode === 'length' ? 10 : 1, max: mode === 'length' ? measured.limit : 8 };
        }}
        onPointerMove={event => {
          const start = resize.current;
          if (start?.pointerId === event.pointerId) setPreview({ mode: start.mode, value: pointerValue(event, start) });
        }}
        onPointerUp={event => {
          const start = resize.current;
          if (start?.pointerId !== event.pointerId) return;
          const next = pointerValue(event, start);
          resize.current = null;
          if (next === start.value) setPreview(undefined);
          else {
            setPreview({ mode: start.mode, value: next });
            void saveValue(start.mode, next).finally(() => {
              if (!resize.current) setPreview(undefined);
            });
          }
        }}
        onPointerCancel={cancelResize} onLostPointerCapture={() => { if (resize.current) cancelResize(); }}
        onKeyDown={event => {
          const useY = vertical === (mode === 'length');
          const negative = useY ? 'ArrowUp' : 'ArrowLeft';
          const positive = useY ? 'ArrowDown' : 'ArrowRight';
          if (event.key !== negative && event.key !== positive) return;
          event.preventDefault();
          const measured = measure();
          const sign = event.key === positive ? 1 : -1;
          const value = mode === 'length' ? Math.max(10, Math.min(measured.limit, measured.length + sign * 8))
            : Math.max(1, Math.min(8, thickness + sign));
          void saveValue(mode, value);
        }} />;
  }

  return <>
    <div ref={line} className="metric-separator" data-orientation={orientation} data-last-column={lastColumn || undefined}
      tabIndex={0} aria-label="Metric separator" style={{ '--metric-divider-length': length, '--metric-divider-column': column,
        '--metric-divider-thickness': (preview?.mode === 'thickness' ? preview.value : thickness) + 'px' } as CSSProperties}
      {...contextMenuHandlers<HTMLDivElement>(setMenu)}>
      <hr className="metric-divider" aria-orientation={orientation} />
      {resizeHandle('length')}
      {resizeHandle('thickness')}
    </div>
    {menu && <SeparatorActions {...menu} label="Metric separator actions" orientation={orientation} canRotate={() => !betweenColumns}
      onClose={() => setMenu(undefined)} onDelete={remove} onRotate={next => void save({ ...style, orientation: next, length: measure().length, unit: 'px' })} />}
  </>;
}
