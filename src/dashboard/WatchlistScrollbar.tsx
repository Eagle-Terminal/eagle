import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';

export function WatchlistScrollbar({ viewport, contentWidth }: {
  viewport: RefObject<HTMLDivElement | null>; contentWidth: number;
}) {
  const drag = useRef<{ pointer: number; x: number; scale: number } | null>(null);
  const [scroll, setScroll] = useState({ left: 0, max: 0, visibleRatio: 1 });

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;

    function sync() {
      if (!element) return;
      const { clientWidth, scrollWidth, scrollLeft } = element;
      const max = Math.max(0, scrollWidth - clientWidth);
      const visibleRatio = scrollWidth ? clientWidth / scrollWidth : 1;
      setScroll(current => current.left === scrollLeft && current.max === max && current.visibleRatio === visibleRatio
        ? current : { left: scrollLeft, max, visibleRatio });
    }

    sync();
    element.addEventListener('scroll', sync);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : undefined;
    observer?.observe(element);
    const table = element.firstElementChild;
    if (table) observer?.observe(table);
    return () => {
      element.removeEventListener('scroll', sync);
      observer?.disconnect();
    };
  }, [viewport, contentWidth]);

  function scrollTo(element: HTMLDivElement, left: number) {
    element.scrollLeft = left;
    const actual = element.scrollLeft;
    setScroll(current => current.left === actual ? current : { ...current, left: actual });
  }

  const hasOverflow = scroll.max > 0;
  useLayoutEffect(() => {
    const element = viewport.current;
    const watchlist = element?.closest<HTMLElement>('.market-watchlist');
    if (!element || !watchlist || !hasOverflow) return;
    const ViewElement = element.ownerDocument.defaultView?.Element ?? Element;
    function scrollWithWheel(event: WheelEvent) {
      if (!element || event.ctrlKey || event.metaKey || !(event.target instanceof ViewElement)) return;
      if (!event.target.closest('.market-watch-content, .market-watch-divider') ||
        event.target.closest('.action-menu, textarea, dialog, .market-search-results')) return;
      const horizontalGesture = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (event.target.closest('.market-stock-row, .market-stock-spacer') && !event.shiftKey && !horizontalGesture) return;
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1;
      const delta = horizontalGesture ? event.deltaX : event.deltaY || event.deltaX;
      if (!delta) return;
      event.preventDefault();
      scrollTo(element, element.scrollLeft + delta * units);
    }
    watchlist.addEventListener('wheel', scrollWithWheel, { passive: false });
    return () => watchlist.removeEventListener('wheel', scrollWithWheel);
  }, [viewport, hasOverflow]);

  function step(direction: number) {
    const element = viewport.current;
    if (element) scrollTo(element, element.scrollLeft + direction * 100);
  }

  if (!hasOverflow) return null;
  return <div className="market-watch-scrollbar" style={{ '--watch-thumb-width': `${100 * scroll.visibleRatio}%` } as CSSProperties}>
    <button type="button" aria-label="Scroll columns left" disabled={scroll.left <= 0} onClick={() => step(-1)}>
      <svg width="5" height="6" viewBox="0 0 5 6" aria-hidden="true"><path d="M5 0 0 3l5 3Z" fill="currentColor" /></svg>
    </button>
    <input type="range" aria-label="Horizontal column scroll" min={0} max={scroll.max} value={scroll.left}
      onPointerDown={event => {
        const element = viewport.current;
        if (!element || event.button !== 0) return;
        event.preventDefault();
        const input = event.currentTarget;
        const rect = input.getBoundingClientRect();
        const thumbWidth = Math.max(14, rect.width * scroll.visibleRatio);
        const travel = Math.max(1, rect.width - thumbWidth);
        const x = event.clientX - rect.left;
        const thumbLeft = element.scrollLeft / scroll.max * travel;
        if (x < thumbLeft || x > thumbLeft + thumbWidth) {
          scrollTo(element, (x - thumbWidth / 2) * scroll.max / travel);
        }
        drag.current = { pointer: event.pointerId, x: event.clientX, scale: Math.max(2, scroll.max / travel) };
        input.focus({ preventScroll: true });
        input.setPointerCapture(event.pointerId);
      }} onPointerMove={event => {
        const element = viewport.current;
        const gesture = drag.current;
        if (!element || gesture?.pointer !== event.pointerId) return;
        scrollTo(element, element.scrollLeft + (event.clientX - gesture.x) * gesture.scale);
        gesture.x = event.clientX;
      }} onLostPointerCapture={() => { drag.current = null; }}
      onChange={event => {
        const element = viewport.current;
        if (element) scrollTo(element, event.currentTarget.valueAsNumber);
      }} />
    <button type="button" aria-label="Scroll columns right" disabled={scroll.left >= scroll.max - 0.5} onClick={() => step(1)}>
      <svg width="5" height="6" viewBox="0 0 5 6" aria-hidden="true"><path d="M0 0l5 3-5 3Z" fill="currentColor" /></svg>
    </button>
  </div>;
}
