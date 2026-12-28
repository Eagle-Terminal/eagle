import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { dashboardScale } from '../appearance.ts';
import { trackPanelWindow } from '../access/panelWindows.ts';

export type PanelPopupMode = 'floating' | 'window';
type FloatingPanel = { mode: 'floating'; left: number; top: number; width: number; height: number };
type WindowPanel = { mode: 'window'; window: Window; host: HTMLElement; close: () => void };
type PanelPopup = FloatingPanel | WindowPanel;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function position(panel: FloatingPanel, left: number, top: number): FloatingPanel {
  const topbar = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
  const width = Math.min(panel.width, innerWidth);
  const height = Math.min(panel.height, Math.max(0, innerHeight - topbar));
  return { mode: 'floating', width, height,
    left: clamp(left, 0, innerWidth - width), top: clamp(top, topbar, innerHeight - height) };
}

function createWindow(title: string): WindowPanel | undefined {
  const popup = window.open('', '_blank', 'popup,width=720,height=520,resizable=yes');
  if (!popup) return;

  popup.opener = null;
  const target = popup.document;
  target.title = title;
  target.documentElement.lang = document.documentElement.lang;
  function syncTheme() {
    const source = document.documentElement;
    target.documentElement.dataset.theme = source.dataset.theme ?? 'dark';
    for (const key of ['--market-positive', '--market-negative', '--dashboard-scale']) {
      target.documentElement.style.setProperty(key, source.style.getPropertyValue(key));
    }
  }
  syncTheme();
  const themeObserver = new MutationObserver(syncTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  const base = target.createElement('base');
  base.href = document.baseURI;
  target.head.append(base);
  for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    target.head.append(target.importNode(node, true));
  }
  const host = target.createElement('div');
  host.className = 'panel-popup-window';
  target.body.replaceChildren(host);
  const untrack = trackPanelWindow(popup);
  function disconnect() {
    themeObserver.disconnect();
    untrack();
  }
  popup.addEventListener('pagehide', disconnect, { once: true });
  return { mode: 'window', window: popup, host, close() {
    popup.removeEventListener('pagehide', disconnect);
    disconnect();
    popup.close();
  } };
}

export function usePanelPopups(panelIds: readonly string[]) {
  const [popups, setPopups] = useState(new Map<string, PanelPopup>());
  const windows = useRef(new Map<string, WindowPanel>());
  const drag = useRef<{ id: string; pointerId: number; offsetX: number; offsetY: number; next?: FloatingPanel }>(null);

  function dock(id: string) {
    const current = windows.current.get(id);
    windows.current.delete(id);
    current?.close();
    setPopups(previous => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  function put(id: string, popup: PanelPopup) {
    setPopups(previous => {
      const next = new Map(previous);
      next.delete(id);
      next.set(id, popup);
      return next;
    });
  }

  function open(id: string, title: string, mode: PanelPopupMode, anchor: HTMLElement) {
    const current = popups.get(id);
    if (mode === current?.mode) {
      if (current.mode === 'window') current.window.focus();
      return true;
    }
    if (mode === 'window') {
      const popup = createWindow(title);
      if (!popup) return false;
      windows.current.set(id, popup);
      popup.window.addEventListener('pagehide', () => {
        if (windows.current.get(id) !== popup) return;
        windows.current.delete(id);
        dock(id);
      }, { once: true });
      put(id, popup);
    } else {
      const rect = anchor.closest('.grid-panel')?.getBoundingClientRect();
      const fromWindow = current?.mode === 'window';
      if (fromWindow) dock(id);
      put(id, position({
        mode: 'floating', left: 0, top: 0,
        width: clamp(rect?.width ?? 320, 320, innerWidth * .8),
        height: clamp(rect?.height ?? 180, 180, innerHeight * .8),
      }, fromWindow ? 24 : rect?.left ?? 24, fromWindow ? 66 : rect?.top ?? 66));
    }
    return true;
  }

  useEffect(() => {
    const opened = windows.current;
    return () => {
      const closing = [...opened.values()];
      opened.clear();
      closing.forEach(popup => popup.close());
    };
  }, []);

  useLayoutEffect(() => {
    // IAM revalidation hides the tree. Activity preserves state but closes
    // external windows, so return their panels to the grid before repainting.
    for (const [id, popup] of popups) {
      if (!panelIds.includes(id) || (popup.mode === 'window' && !windows.current.has(id))) dock(id);
    }
  }, [panelIds, popups]);

  useEffect(() => {
    function fitViewport() {
      setPopups(previous => new Map([...previous].map(([id, popup]) =>
        [id, popup.mode === 'floating' ? position(popup, popup.left, popup.top) : popup])));
    }
    window.addEventListener('resize', fitViewport);
    return () => window.removeEventListener('resize', fitViewport);
  }, []);

  function floatingHandlers(id: string, popup: FloatingPanel) {
    return {
      raise: () => put(id, popup),
      move: {
        'aria-disabled': false,
        onPointerDown(event: PointerEvent<HTMLElement>) {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag.current = { id, pointerId: event.pointerId, offsetX: event.clientX - popup.left, offsetY: event.clientY - popup.top };
        },
        onKeyDown(event: KeyboardEvent<HTMLElement>) {
          const shifts: Record<string, [number, number]> = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
          const shift = shifts[event.key];
          if (!shift) return;
          event.preventDefault();
          put(id, position(popup, popup.left + shift[0], popup.top + shift[1]));
        },
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const current = drag.current;
        if (current?.id !== id || current.pointerId !== event.pointerId) return;
        // Moves the frame itself and saves the place on release: saving each step would render the whole dashboard.
        const next = current.next = position(popup, event.clientX - current.offsetX, event.clientY - current.offsetY);
        const scale = dashboardScale(event.currentTarget.ownerDocument);
        event.currentTarget.style.left = next.left / scale + 'px';
        event.currentTarget.style.top = next.top / scale + 'px';
      },
      finish(event: PointerEvent<HTMLElement>) {
        const current = drag.current;
        if (current?.pointerId !== event.pointerId) return;
        drag.current = null;
        if (current.next) put(current.id, current.next);
      },
    };
  }

  return { popups, open, dock, floatingHandlers };
}
