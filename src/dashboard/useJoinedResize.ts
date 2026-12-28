import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { dashboardScale } from '../appearance.ts';
import type { DashboardPanel } from '../workspace.ts';
import { DEFAULT_GRID } from './engine/core.ts';
import { joinedDividers, resizeJoinedDivider } from './engine/joinedDividers.ts';
import type { JoinedDivider } from './engine/joinedDividers.ts';

type Drag = {
  divider: JoinedDivider;
  source: DashboardPanel[];
  handle: HTMLButtonElement;
  pointerId: number;
  start: number;
  step: number;
  delta?: number;
};

function pointerPosition(event: PointerEvent<HTMLButtonElement>, divider: JoinedDivider, bounds: DOMRect) {
  return divider.axis === 'x' ? event.clientX - bounds.left : event.clientY - bounds.top;
}

export function useJoinedResize(
  panels: DashboardPanel[],
  onCommit: (divider: JoinedDivider, delta: number, next: DashboardPanel[]) => void,
) {
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ source: DashboardPanel[]; panels: DashboardPanel[] }>();
  const dividers = useMemo(() => joinedDividers(panels), [panels]);
  const displayed = preview?.source === panels ? preview.panels : panels;

  const cancel = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    setPreview(undefined);
    if (active?.handle.hasPointerCapture?.(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
  }, []);

  useEffect(() => {
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || !drag.current) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
    };
  }, [cancel]);

  function resize(event: PointerEvent<HTMLButtonElement>, finish: boolean) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const bounds = active.handle.parentElement?.getBoundingClientRect();
    if (!bounds || active.source !== panels) return cancel();
    const delta = Math.round((pointerPosition(event, active.divider, bounds) - active.start) / active.step);
    const next = resizeJoinedDivider(panels, dividers, active.divider, delta);
    if (finish) {
      cancel();
      if (next !== panels) onCommit(active.divider, delta, next);
    } else if (delta !== active.delta) {
      active.delta = delta;
      setPreview({ source: panels, panels: next });
    }
  }

  function handleProps(divider: JoinedDivider, rowHeight: number) {
    return {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        const handle = event.currentTarget;
        const bounds = handle.parentElement?.getBoundingClientRect();
        if (!bounds || drag.current || event.button !== 0) return;
        const step = divider.axis === 'x' ? bounds.width / DEFAULT_GRID.columns : rowHeight * dashboardScale(handle.ownerDocument);
        if (!step) return;
        event.preventDefault();
        handle.setPointerCapture?.(event.pointerId);
        drag.current = { divider, source: panels, handle, pointerId: event.pointerId, start: pointerPosition(event, divider, bounds), step };
      },
      onPointerMove: (event: PointerEvent<HTMLButtonElement>) => resize(event, false),
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => resize(event, true),
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (drag.current) return;
        const [back, forward] = divider.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (event.key !== back && event.key !== forward) return;
        event.preventDefault();
        const delta = event.key === back ? -1 : 1;
        const next = resizeJoinedDivider(panels, dividers, divider, delta);
        if (next !== panels) onCommit(divider, delta, next);
      },
    };
  }

  return { panels: displayed, dividers: displayed === panels ? dividers : joinedDividers(displayed), handleProps };
}
