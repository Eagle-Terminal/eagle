import { useLayoutEffect, useRef } from 'react';
import { dashboardScale } from '../appearance.ts';
import type { ZoomLevel } from './widgetPreferences.ts';

export type MagnifierPoint = { x: number; y: number };

export function MagnifierLens({ origin, zoom, size }: { origin: MagnifierPoint; zoom: ZoomLevel; size?: number }) {
  const lens = useRef<HTMLDivElement>(null);
  const pointer = useRef(origin);

  useLayoutEffect(() => {
    const glass = lens.current;
    const source = glass?.parentElement;
    if (!source || !glass) return;
    const document = source.ownerDocument;
    const view = document.defaultView ?? window;
    let mirror: HTMLElement | undefined;
    let pairs: [Element, Element][] = [];
    let dirty = true;
    let scrollChanged = true;
    let frame = 0;

    function snapshot(source: HTMLElement, glass: HTMLElement) {
      const copy = source.cloneNode(false) as HTMLElement;
      pairs = [];
      for (const original of source.children) {
        if (original === glass) continue;
        const clone = original.cloneNode(true) as Element;
        pairs.push([original, clone]);
        const children = clone.querySelectorAll('*');
        original.querySelectorAll('*').forEach((element, index) => pairs.push([element, children[index]]));
        copy.append(clone);
      }
      copy.removeAttribute('id');
      for (const [original, clone] of pairs) {
        clone.removeAttribute('id');
        clone.removeAttribute('autofocus');
        if (original.hasAttribute('popover') && original.matches(':popover-open')) clone.removeAttribute('popover');
      }
      copy.classList.add('magnifier-mirror');
      glass.replaceChildren(copy);
      dirty = false;
      scrollChanged = true;
      return copy;
    }

    function update() {
      frame = 0;
      if (!source || !glass) return;
      if (dirty || !mirror) mirror = snapshot(source, glass);

      const bounds = source.getBoundingClientRect();
      const scale = dashboardScale(document);
      const point = pointer.current;
      glass.style.left = point.x / scale - glass.offsetWidth / 2 + 'px';
      glass.style.top = point.y / scale - glass.offsetHeight / 2 + 'px';
      mirror.style.width = bounds.width / scale + 'px';
      const x = glass.clientWidth / 2 - (point.x - bounds.left) * zoom / scale;
      const y = glass.clientHeight / 2 - (point.y - bounds.top) * zoom / scale;
      mirror.style.transform = 'translate(' + x + 'px, ' + y + 'px) scale(' + zoom + ')';

      if (scrollChanged) {
        for (const [original, copy] of pairs) {
          copy.scrollTop = original.scrollTop;
          copy.scrollLeft = original.scrollLeft;
        }
        scrollChanged = false;
      }
    }

    function schedule() {
      if (!frame) frame = view.requestAnimationFrame(update);
    }
    function scroll() {
      scrollChanged = true;
      schedule();
    }
    function move(event: PointerEvent) {
      pointer.current = { x: event.clientX, y: event.clientY };
      schedule();
    }
    function onToggle(event: Event) {
      if (!glass || event.target === glass || !(event.target instanceof Node) || !source?.contains(event.target)) return;
      if ((event as ToggleEvent).newState === 'open' && typeof glass.showPopover === 'function') {
        glass.hidePopover();
        glass.showPopover();
      }
      dirty = true;
      schedule();
    }

    if (typeof glass.showPopover === 'function') {
      glass.setAttribute('popover', 'manual');
      glass.showPopover();
    }
    const observer = new MutationObserver(records => {
      if (records.every(record => record.target === glass || glass.contains(record.target))) return;
      dirty = true;
      schedule();
    });
    observer.observe(source, { attributes: true, childList: true, characterData: true, subtree: true });
    document.addEventListener('pointermove', move, true);
    document.addEventListener('scroll', scroll, true);
    document.addEventListener('toggle', onToggle, true);
    view.addEventListener('resize', schedule);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('toggle', onToggle, true);
      view.removeEventListener('resize', schedule);
      view.cancelAnimationFrame(frame);
      glass.removeAttribute('popover');
      glass.replaceChildren();
    };
  }, [zoom, size]);

  return <div ref={lens} className="magnifier-lens" data-magnification={zoom} style={{ width: size, height: size }} aria-hidden="true" inert />;
}
