import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode, RefObject } from 'react';

export type MenuAnchor = {
  anchor: HTMLButtonElement;
  point?: { x: number; y: number };
};

export function contextMenuHandlers(open: (anchor: MenuAnchor) => void): Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'onContextMenu' | 'onKeyDown'> {
  return {
    onContextMenu(event) {
      event.preventDefault();
      const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined;
      open({ anchor: event.currentTarget, point });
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

export function ActionMenu({ anchor, point, alignEnd, menuRef, label, onClose, children, dialog = false, maxHeight, pinnedHeader }: MenuAnchor & {
  alignEnd?: boolean;
  dialog?: boolean;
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
    function positionMenu() {
      const { width, height } = element.getBoundingClientRect();
      const rect = anchor.getBoundingClientRect();
      const left = point?.x ?? (alignEnd ? rect.right - width : rect.left);
      const top = point?.y ?? (alignEnd && rect.bottom + height + 8 > view.innerHeight ? rect.top - height : rect.bottom);
      element.style.left = `${Math.max(8, Math.min(left, view.innerWidth - width - 8))}px`;
      element.style.top = `${Math.max(8, Math.min(top, view.innerHeight - height - 8))}px`;
    }
    positionMenu();
    const first = element.querySelector<HTMLElement>(dialog ? 'input' : 'input[type="search"]') ??
      (dialog ? null : element.querySelector<HTMLElement>(menuButtons)) ?? element;
    first.focus({ preventScroll: true });
    if (typeof view.ResizeObserver !== 'function') return;
    const observer = new view.ResizeObserver(positionMenu);
    observer.observe(element);
    return () => observer.disconnect();
  }, [alignEnd, anchor, dialog, point, ref, view]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof view.Node && !ref.current?.contains(event.target) && !anchor.contains(event.target)) onClose();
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
  }, [anchor, onClose, ownerDocument, ref, view]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      anchor.focus({ preventScroll: true });
      return;
    }
    if (dialog || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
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

  return <div ref={ref} className="action-menu" data-pinned-header={pinnedHeader ? true : undefined} style={maxHeight === undefined ? undefined : {
    maxHeight: `min(${maxHeight}px, calc(100dvh - 16px))`, scrollbarWidth: 'thin',
  }} role={dialog ? 'dialog' : 'menu'} aria-label={label} tabIndex={-1} onKeyDown={onKeyDown} onBlur={event => {
    const next = event.relatedTarget;
    if (next && !event.currentTarget.contains(next) && next !== anchor) onClose();
  }}>{pinnedHeader ? <>{pinnedHeader}<div className="action-menu-scroll">{children}</div></> : children}</div>;
}
