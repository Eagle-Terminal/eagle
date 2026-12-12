import { useRef } from 'react';

export function WatchlistDivider({
  sidebarId, collapsed, onToggle, right, resize, onCancelResize,
  label = 'Folders and Watchlist divider', name = 'Watchlist sidebar',
}: {
  sidebarId: string;
  collapsed: boolean;
  onToggle: () => void;
  right?: boolean;
  resize?: (delta: number, final: boolean) => void;
  onCancelResize: () => void;
  /** Como a divisória se chama para quem lê a tela, quando não é a da watchlist. */
  label?: string;
  /** O que ela abre e fecha, para o rótulo que aparece ao parar o ponteiro. */
  name?: string;
}) {
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  return <button type="button" className="market-watch-divider" aria-label={label}
    data-resizable={Boolean(resize) || undefined} aria-controls={sidebarId} aria-expanded={!collapsed}
    title={`${collapsed ? 'Open' : 'Close'} ${name}`}
    onPointerDown={event => {
      if (event.button !== 0) return;
      if (resize) event.currentTarget.setPointerCapture?.(event.pointerId);
      press.current = { x: event.clientX, y: event.clientY, moved: false };
    }}
    onPointerMove={event => {
      const start = press.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 4) start.moved = true;
      if (start?.moved) resize?.((event.clientX - start.x) * (right ? -1 : 1), false);
    }}
    onPointerUp={event => { if (press.current?.moved) resize?.((event.clientX - press.current.x) * (right ? -1 : 1), true); }}
    onPointerCancel={() => { press.current = null; onCancelResize(); }}
    onLostPointerCapture={onCancelResize}
    onPointerLeave={() => { if (!resize && press.current) press.current.moved = true; }}
    onClick={event => {
      const moved = press.current?.moved;
      press.current = null;
      if (event.detail === 0 || !moved) onToggle();
    }} />;
}
