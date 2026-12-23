import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode, RefObject } from 'react';

export type MenuAnchor<Element extends HTMLElement = HTMLButtonElement> = {
  anchor: Element;
  point?: { x: number; y: number };
};

export const pointOf = (event: { clientX: number; clientY: number }) =>
  event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined;

export function contextMenuHandlers<Element extends HTMLElement = HTMLButtonElement>(open: (anchor: MenuAnchor<Element>) => void):
  Pick<ButtonHTMLAttributes<Element>, 'onContextMenu' | 'onKeyDown'> {
  return {
    onContextMenu(event) {
      event.preventDefault();
      open({ anchor: event.currentTarget, point: pointOf(event) });
    },
    onKeyDown(event) {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        open({ anchor: event.currentTarget });
      }
    },
  };
}

export function MoreActionsButton({ label, expanded, onClick }: {
  label: string;
  expanded: boolean;
  onClick: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
}) {
  return <button type="button" className="dashboard-more" aria-haspopup="menu" aria-expanded={expanded}
    aria-label={label} title={label} onClick={onClick}>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <circle cx="3" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="13" cy="8" r="1.2" />
    </svg>
  </button>;
}

export function SettingsIcon() {
  return <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path d="M12.5 2h-1a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.5.9a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.5.9a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.5-.9a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.5-.9a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>;
}

const menuButtons = 'button:not(:disabled)';

export function ActionMenu({ anchor, point, alignEnd, preferAbove, centerIn, menuRef, label, onClose, children, dialog = false, maxHeight, pinnedHeader, dismissOnAnchor = false }: Omit<MenuAnchor, 'anchor'> & {
  anchor: HTMLElement;
  alignEnd?: boolean;
  preferAbove?: boolean;
  centerIn?: HTMLElement;
  dialog?: boolean;
  dismissOnAnchor?: boolean;
  maxHeight?: number;
  pinnedHeader?: ReactNode;
  menuRef?: RefObject<HTMLDivElement | null>;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = menuRef ?? ownRef;
  const ownerDocument = anchor.ownerDocument;
  const view = ownerDocument.defaultView ?? window;

  useLayoutEffect(() => {
    const element = ref.current!;
    const inTopLayer = typeof element.showPopover === 'function';
    if (inTopLayer) {
      element.setAttribute('popover', 'manual');
      element.showPopover();
    }
    function positionMenu() {
      const margin = 8;
      const anchorRect = anchor.getBoundingClientRect();
      // Viewport rectangles are already scaled by CSS zoom, while style offsets are not.
      const initialWidth = element.getBoundingClientRect().width;
      const scale = initialWidth && element.offsetWidth ? initialWidth / element.offsetWidth : 1;
      const viewportWidth = view.innerWidth - 2 * margin;
      element.style.maxWidth = Math.max(0, viewportWidth) / scale + 'px';

      const scrolling = element.querySelector('.action-menu-scroll') ?? element;
      const contentHeight = (element.offsetHeight + Math.max(0, scrolling.scrollHeight - scrolling.clientHeight)) * scale;
      const desiredHeight = Math.min(maxHeight ?? Infinity, contentHeight);
      const bottomEdge = point?.y ?? anchorRect.bottom;
      const topEdge = point?.y ?? anchorRect.top;
      const below = Math.max(0, view.innerHeight - bottomEdge - margin);
      const above = Math.max(0, topEdge - margin);
      const opensAbove = preferAbove ? above >= desiredHeight || above >= below : desiredHeight > below && above > below;
      const available = opensAbove ? above : below;
      const availableHeight = centerIn ? view.innerHeight - 2 * margin : available;
      element.style.maxHeight = Math.max(0, Math.min(maxHeight ?? Infinity, availableHeight)) / scale + 'px';

      const { width, height } = element.getBoundingClientRect();
      const centerRect = centerIn?.getBoundingClientRect();
      const left = centerRect ? centerRect.left + (centerRect.width - width) / 2 :
        point?.x ?? (alignEnd ? anchorRect.right - width : anchorRect.left);
      const top = centerRect ? centerRect.top + (centerRect.height - height) / 2 : opensAbove ? topEdge - height : bottomEdge;
      element.style.left = Math.max(margin, Math.min(left, view.innerWidth - width - margin)) / scale + 'px';
      element.style.top = Math.max(margin, Math.min(top, view.innerHeight - height - margin)) / scale + 'px';
    }
    positionMenu();
    const first = element.querySelector<HTMLElement>(dialog ? 'input' : 'input[type="search"]') ??
      (dialog ? null : element.querySelector<HTMLElement>(menuButtons)) ?? element;
    first.focus({ preventScroll: true });
    const observer = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(positionMenu) : undefined;
    observer?.observe(element);
    if (centerIn) observer?.observe(centerIn);
    const mutations = new view.MutationObserver(positionMenu);
    mutations.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      observer?.disconnect();
      mutations.disconnect();
      if (inTopLayer) element.removeAttribute('popover');
    };
  }, [alignEnd, anchor, centerIn, dialog, maxHeight, point, preferAbove, ref, view]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof view.Node && !ref.current?.contains(event.target) &&
        (dismissOnAnchor || !anchor.contains(event.target))) onClose();
    }
    function onScroll(event: Event) {
      if (event.target instanceof view.Node && event.target.contains(anchor)) onClose();
    }
    ownerDocument.addEventListener('pointerdown', onPointerDown, true);
    ownerDocument.addEventListener('scroll', onScroll, true);
    view.addEventListener('resize', onClose);
    return () => {
      ownerDocument.removeEventListener('pointerdown', onPointerDown, true);
      ownerDocument.removeEventListener('scroll', onScroll, true);
      view.removeEventListener('resize', onClose);
    };
  }, [anchor, dismissOnAnchor, onClose, ownerDocument, ref, view]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      anchor.focus({ preventScroll: true });
      return;
    }
    if (dialog || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (event.target instanceof view.HTMLSelectElement) return;
    if (event.target instanceof view.HTMLInputElement && (event.key === 'Home' || event.key === 'End')) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(menuButtons)];
    if (!buttons.length) return;
    const index = buttons.findIndex(button => button === event.target);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      index < 0 ? (step > 0 ? 0 : buttons.length - 1) : (index + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return <div ref={ref} className="action-menu" data-pinned-header={pinnedHeader ? true : undefined} style={maxHeight === undefined ? undefined : { scrollbarWidth: 'thin' }} role={dialog ? 'dialog' : 'menu'} aria-label={label} tabIndex={-1} onKeyDown={onKeyDown} onBlur={event => {
    const next = event.relatedTarget;
    if (next && !event.currentTarget.contains(next) && next !== anchor) onClose();
  }}>{pinnedHeader ? <>{pinnedHeader}<div className="action-menu-scroll">{children}</div></> : children}</div>;
}
