import { useLayoutEffect, useRef } from 'react';
import { dashboardScale } from '../appearance.ts';
import type { RefObject } from 'react';
import type { ZoomLevel } from './widgetPreferences.ts';

export function MagnifierLens({ workspace, zoom }: { workspace: RefObject<HTMLElement | null>; zoom: ZoomLevel }) {
  const lens = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const source = workspace.current;
    const glass = lens.current;
    if (!source || !glass) return;
    const view = source.ownerDocument.defaultView ?? window;
    let pointer: { x: number; y: number } | undefined;
    let mirror: HTMLElement | undefined;
    let pairs: [Element, Element][] = [];
    let dirty = true;
    let scrollChanged = true;
    let frame = 0;

    function update() {
      frame = 0;
      if (!pointer || !source || !glass) return;
      const bounds = source.getBoundingClientRect();
      if (!bounds.width || pointer.x < bounds.left || pointer.x > bounds.right || pointer.y < bounds.top || pointer.y > bounds.bottom) {
        glass.hidden = true;
        return;
      }
      if (dirty || !mirror) {
        mirror = source.cloneNode(true) as HTMLElement;
        const copies = mirror.querySelectorAll('*');
        pairs = Array.from(source.querySelectorAll('*'), (element, index) => [element, copies[index]]);
        mirror.removeAttribute('id');
        for (const [, copy] of pairs) {
          copy.removeAttribute('id');
          copy.removeAttribute('autofocus');
        }
        mirror.classList.add('magnifier-mirror');
        glass.replaceChildren(mirror);
        dirty = false;
        scrollChanged = true;
      }

      glass.hidden = false;
      const scale = dashboardScale(source.ownerDocument);
      const size = glass.clientWidth;
      const diameter = glass.offsetWidth * scale;
      const left = pointer.x + diameter <= view.innerWidth ? pointer.x : pointer.x - diameter;
      const top = Math.min(view.innerHeight - diameter, pointer.y - diameter / 2);
      glass.style.left = Math.max(0, left) / scale + 'px';
      glass.style.top = Math.max(0, top) / scale + 'px';
      mirror.style.width = bounds.width / scale + 'px';
      const x = size / 2 - (pointer.x - bounds.left) * zoom / scale;
      const y = size / 2 - (pointer.y - bounds.top) * zoom / scale;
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
      if (pointer && !frame) frame = view.requestAnimationFrame(update);
    }
    function scroll() {
      scrollChanged = true;
      schedule();
    }
    function move(event: PointerEvent) {
      pointer = { x: event.clientX, y: event.clientY };
      schedule();
    }
    function leave() {
      pointer = undefined;
      if (glass) glass.hidden = true;
    }
    const observer = new MutationObserver(() => { dirty = true; schedule(); });
    observer.observe(source, { attributes: true, childList: true, characterData: true, subtree: true });

    source.addEventListener('pointermove', move);
    source.addEventListener('pointerleave', leave);
    source.ownerDocument.addEventListener('scroll', scroll, true);
    view.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      source.removeEventListener('pointermove', move);
      source.removeEventListener('pointerleave', leave);
      source.ownerDocument.removeEventListener('scroll', scroll, true);
      view.removeEventListener('resize', schedule);
      view.cancelAnimationFrame(frame);
      glass.replaceChildren();
      glass.hidden = true;
    };
  }, [workspace, zoom]);

  return <div ref={lens} className="magnifier-lens" data-magnification={zoom} aria-hidden="true" inert hidden />;
}
