import { useRef } from 'react';

export function WatchlistDivider({ sidebarId, collapsed, onToggle }: {
  sidebarId: string;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  return <button type="button" className="market-watch-divider" aria-label="Divisão entre pastas e Watchlist"
    aria-controls={sidebarId} aria-expanded={!collapsed} title={collapsed ? 'Abrir menu da Watchlist' : 'Fechar menu da Watchlist'}
    onPointerDown={event => {
      press.current = { x: event.clientX, y: event.clientY, moved: false };
    }}
    onPointerMove={event => {
      const start = press.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 4) start.moved = true;
    }}
    onPointerLeave={() => { if (press.current) press.current.moved = true; }}
    onClick={event => {
      const moved = press.current?.moved;
      press.current = null;
      if (event.detail === 0 || !moved) onToggle();
    }} />;
}
