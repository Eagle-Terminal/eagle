import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { MetricDividerStyle, MetricsSplitSide } from './metricsProfilePreferences.ts';
import { SeparatorActions } from './SeparatorActions.tsx';

type Resize = { mode: 'length' | 'thickness' | 'position'; pointerId: number; pointerStart: number; value: number; scale: number; min: number; max: number; direction?: number };

export function MetricSeparator({ style, column, lastColumn, save, remove, betweenColumns = false, split, boundary, place, rotate }: {
  style?: MetricDividerStyle; column: number; lastColumn: boolean; betweenColumns?: boolean;
  save: (style: MetricDividerStyle) => Promise<boolean>; remove: () => void;
  split?: { offset: number; preview: (offset?: number) => void };
  boundary?: { side: MetricsSplitSide; preview: (height?: number) => void; save: (height: number) => Promise<boolean> };
  place: (point?: { x: number; y: number; commit?: boolean }) => void;
  rotate?: () => void;
}) {
  const line = useRef<HTMLDivElement>(null);
  const resize = useRef<Resize>(null);
  const releaseMove = useRef<() => void>(undefined);
  useEffect(() => () => releaseMove.current?.(), []);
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
    let rightEdge = Math.max(gridRight, viewportRight);
    if (boundary) {
      const availableRight = element.parentElement?.getBoundingClientRect().right ?? 0;
      const maxWidth = parseFloat(element.ownerDocument.defaultView?.getComputedStyle(element).getPropertyValue('--results-width') ?? '');
      rightEdge = Math.min(availableRight, bounds.left + (maxWidth || Infinity) * scale);
    }
    return {
      scale,
      length: Math.round(displayedLength / scale) || style?.length || 65,
      limit: vertical || rightEdge <= bounds.left ? Infinity : Math.max(10, Math.floor((rightEdge - bounds.left) / scale)),
    };
  }

  const thickness = style?.thickness ?? 1;

  function pointerPosition(event: Pick<PointerEvent, 'clientX' | 'clientY'>, mode: Resize['mode']) {
    return vertical === (mode === 'length') ? event.clientY : event.clientX;
  }

  function pointerValue(event: Pick<PointerEvent, 'clientX' | 'clientY'>, start: Resize) {
    return Math.max(start.min, Math.min(start.max, Math.round(start.value + (pointerPosition(event, start.mode) - start.pointerStart) * (start.direction ?? 1) / start.scale)));
  }

  function saveValue(mode: Resize['mode'], value: number) {
    if (mode === 'position' && boundary) return boundary.save(value);
    const saved = { orientation: savedOrientation, length: 65, ...style };
    if (mode === 'length') return save({ ...saved, length: value, unit: 'px' });
    return save({ ...saved, [mode === 'position' ? 'offset' : 'thickness']: value });
  }

  function showPreview(mode: Resize['mode'], value?: number) {
    if (mode === 'position' && boundary) boundary.preview(value);
    else if (mode === 'position' && split) split.preview(value);
    else setPreview(value === undefined ? undefined : { mode, value });
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const start = resize.current;
    if (start?.pointerId === event.pointerId) showPreview(start.mode, pointerValue(event, start));
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const start = resize.current;
    if (start?.pointerId !== event.pointerId) return;
    const value = pointerValue(event, start);
    resize.current = null;
    if (value === start.value) {
      showPreview(start.mode);
      return;
    }
    showPreview(start.mode, value);
    void saveValue(start.mode, value).finally(() => { if (!resize.current) showPreview(start.mode); });
  }

  function cancelDrag(event: PointerEvent<HTMLDivElement>) {
    const start = resize.current;
    if (start?.pointerId !== event.pointerId) return;
    resize.current = null;
    showPreview(start.mode);
  }

  function resizeHandle(mode: 'length' | 'thickness') {
    return <button type="button" className={mode === 'length' ? 'metric-divider-resize' : 'metric-divider-thickness'}
      aria-label={mode === 'length' ? 'Resize metric separator' : 'Adjust metric separator thickness'} onDragStart={event => event.preventDefault()}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          const measured = measure();
          resize.current = { mode, pointerId: event.pointerId, pointerStart: pointerPosition(event, mode),
            value: mode === 'length' ? measured.length : thickness, scale: measured.scale,
            min: mode === 'length' ? 10 : 1, max: mode === 'length' ? measured.limit : 8 };
        }}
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

  const offset = style?.offset ?? 0;
  function positionLimits(element: HTMLElement) {
    if (boundary) {
      const above = boundary.side === 'above';
      const group = above ? element.previousElementSibling : element.nextElementSibling;
      const viewport = element.closest<HTMLElement>('.grid-panel-content') ?? element.parentElement!;
      const bounds = viewport.getBoundingClientRect();
      const toolbar = element.closest('.market-fundamentals')?.querySelector<HTMLElement>('.fundamentals-tools');
      const scale = viewport.offsetHeight ? bounds.height / viewport.offsetHeight || 1 : 1;
      const groupHeight = group?.getBoundingClientRect().height ?? 0;
      const remaining = bounds.bottom - element.getBoundingClientRect().bottom;
      const height = above || element.parentElement?.hasAttribute('data-resized') ? groupHeight : Math.max(groupHeight, remaining);
      return { value: height / scale, scale, min: 0, direction: above ? 1 : -1,
        max: Math.max(0, Math.floor(bounds.height / scale - (toolbar?.offsetHeight ?? 18) - element.offsetHeight)) };
    }
    const viewport = element.closest('.market-metrics-scroll, .metric-result-group') ?? element.parentElement!;
    const box = element.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    const { scale } = measure();
    const group = betweenColumns ? element.closest('.metric-result-divider') : element.closest('dl');
    const left = betweenColumns || lastColumn ? group?.previousElementSibling : group;
    const right = betweenColumns || !lastColumn ? group?.nextElementSibling : group;
    const leftWidth = left?.getBoundingClientRect().width ?? 0;
    const rightWidth = right?.getBoundingClientRect().width ?? 0;
    const splitMeasured = split && group?.parentElement && left && right && (leftWidth || rightWidth);
    // Use the rendered split if a narrower panel already clamped the saved offset.
    let value = offset;
    if (splitMeasured && (leftWidth === 0 || rightWidth === 0)) {
      const tracks = betweenColumns ? [left, right] : [...group.parentElement.children];
      const widths = tracks.map(track => track.getBoundingClientRect().width);
      const index = tracks.indexOf(left) + 1;
      const actual = widths.slice(0, index).reduce((sum, width) => sum + width, 0);
      const even = widths.reduce((sum, width) => sum + width, 0) * index / widths.length;
      value += Math.round((actual - even) / scale) - split.offset;
    }
    const before = splitMeasured ? -leftWidth : vertical ? bounds.left - box.left : bounds.top - box.top;
    const after = splitMeasured ? rightWidth : vertical ? bounds.right - box.right : bounds.bottom - box.bottom;
    return { value, scale, min: value + Math.min(0, Math.ceil(before / scale)), max: value + Math.max(0, Math.floor(after / scale)) };
  }

  function startMove(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || releaseMove.current) return;
    event.preventDefault();
    const element = event.currentTarget;
    element.focus({ preventScroll: true });
    const owner = element.ownerDocument;
    const { pointerId, clientX, clientY } = event;
    const reorder = (!vertical && !boundary) || (event.target as Element).closest('.metric-separator-move') !== null;
    let mode: 'place' | 'position' | undefined;
    let position: Resize | undefined;

    function detach() {
      owner.removeEventListener('pointermove', move);
      owner.removeEventListener('pointerup', finish);
      owner.removeEventListener('pointercancel', cancelPointer);
      owner.defaultView?.removeEventListener('blur', cancel);
      releaseMove.current = undefined;
    }

    function move(pointer: globalThis.PointerEvent) {
      if (pointer.pointerId !== pointerId) return;
      if (!mode) {
        const dx = Math.abs(pointer.clientX - clientX);
        const dy = Math.abs(pointer.clientY - clientY);
        if (Math.max(dx, dy) < 4) return;
        mode = reorder || (vertical ? dy > dx : dx > dy) ? 'place' : 'position';
        if (mode === 'position') position = { mode, pointerId, pointerStart: vertical ? clientX : clientY, ...positionLimits(element) };
      }
      if (position) showPreview('position', pointerValue(pointer, position));
      else place({ x: pointer.clientX, y: pointer.clientY });
    }

    function finish(pointer: globalThis.PointerEvent) {
      if (pointer.pointerId !== pointerId) return;
      detach();
      if (mode === 'place') place({ x: pointer.clientX, y: pointer.clientY, commit: true });
      if (!position) return;
      const value = pointerValue(pointer, position);
      if (value === position.value) { showPreview('position'); return; }
      showPreview('position', value);
      void saveValue('position', value).finally(() => { if (!releaseMove.current) showPreview('position'); });
    }

    function cancel() {
      detach();
      if (mode === 'place') place();
      if (position) showPreview('position');
    }

    function cancelPointer(pointer: globalThis.PointerEvent) {
      if (pointer.pointerId === pointerId) cancel();
    }

    releaseMove.current = detach;
    owner.addEventListener('pointermove', move);
    owner.addEventListener('pointerup', finish);
    owner.addEventListener('pointercancel', cancelPointer);
    owner.defaultView?.addEventListener('blur', cancel);
  }

  const menuHandlers = contextMenuHandlers<HTMLDivElement>(setMenu);
  return <>
    <div ref={line} className="metric-separator" {...menuHandlers} data-orientation={orientation} data-last-column={lastColumn || undefined}
      tabIndex={0} aria-label={boundary ? "Resize results and metrics" : "Metric separator"} style={{ '--metric-divider-length': length, '--metric-divider-column': column,
        '--metric-divider-thickness': (preview?.mode === 'thickness' ? preview.value : thickness) + 'px',
        '--metric-divider-offset': split ? undefined : (preview?.mode === 'position' ? preview.value : offset) + 'px' } as CSSProperties}
      data-split-track={Boolean(split) || undefined} data-boundary={Boolean(boundary) || undefined}
      onPointerDown={startMove} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        menuHandlers.onKeyDown?.(event);
        if (event.defaultPrevented) return;
        const negative = vertical ? 'ArrowLeft' : 'ArrowUp';
        const positive = vertical ? 'ArrowRight' : 'ArrowDown';
        const boundaryJump = boundary && (event.key === 'Home' || event.key === 'End');
        if (!boundaryJump && event.key !== negative && event.key !== positive) return;
        event.preventDefault();
        const { value, min, max, direction = 1 } = positionLimits(event.currentTarget);
        const next = boundaryJump ? event.key === 'Home' ? min : max :
          Math.max(min, Math.min(max, Math.round(value + (event.key === positive ? 8 : -8) * direction)));
        if (next !== value) void saveValue('position', next);
      }}>
      <hr className="metric-divider" aria-orientation={orientation} />
      {(vertical || boundary) && <span className="metric-separator-move" title="Drag to place separator" />}
      {resizeHandle('length')}
      {resizeHandle('thickness')}
    </div>
    {menu && <SeparatorActions {...menu} label="Metric separator actions" orientation={orientation} canRotate={() => !betweenColumns}
      onClose={() => setMenu(undefined)} onDelete={remove} onRotate={next => {
        if (rotate) rotate();
        else void save({ ...style, orientation: next, length: measure().length, unit: 'px', offset: style?.offset === undefined ? undefined : 0 });
      }} />}
  </>;
}
