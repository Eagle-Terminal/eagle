import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { WING_SIDES } from '../workspace.ts';
import type { DashboardPanel, WingSide } from '../workspace.ts';

/* Asa de águia vista de lado: o ombro em cima, a ponta em baixo e três penas
   abrindo para dentro da tela. Nas outras bordas é a mesma, girada pelo CSS.
   É uma silhueta só, com os entalhes entre as penas recortados nela: penas soltas,
   neste tamanho, viram um pente. O viewBox é apertado em volta do desenho para a
   asa ocupar a aba inteira. */
export function WingIcon() {
  return <svg className="wing-icon" viewBox="3 2 12 24.4" width="12" height="24" aria-hidden="true">
    <path d="M3.4 2.6C5.1 8.4 6.4 16 7.8 25.4 10.2 23.8 11.8 21.9 12.8 19.6 11.6 19.9 10.4
      19.9 9.2 19.6 12 17.8 13.8 15.4 14.6 12.4 13.4 12.9 12.2 13.2 11 13.2 13.1 11 14.1 8.4
      13.9 5.4 12.9 6.2 11.8 6.8 10.6 7.2 11.4 5.6 11.3 4.1 10.4 2.8Z" />
  </svg>;
}

/** Quanto do topo do painel é cabeçalho: a asa anda pela área do gráfico, não por ele. */
const WING_HEAD = 23;

/* Vale a borda mais perto do dedo, nunca o meio do gráfico, e a asa fica longe das
   pontas para não vazar pelo canto. Como a conta é razão entre pontos do mesmo
   espaço, o zoom da página não entra nela. */
function edgeAt(host: DOMRect, x: number, y: number) {
  const top = host.top + WING_HEAD;
  const height = Math.max(1, host.height - WING_HEAD);
  const gaps: Record<WingSide, number> = {
    left: x - host.left, right: host.right - x, top: y - top, bottom: host.bottom - y,
  };
  const side = WING_SIDES.reduce((best, item) => gaps[item] < gaps[best] ? item : best);
  const along = side === 'left' || side === 'right'
    ? (y - top) / height : (x - host.left) / Math.max(1, host.width);
  return { side, at: Math.min(0.94, Math.max(0.06, along)) };
}

export function WingTab({ panel, open, appName, onToggle, onGrab, onMove }: {
  panel: DashboardPanel;
  open: boolean;
  appName: (kind: string) => string;
  onToggle: (id: string) => void;
  onGrab: (id: string) => void;
  onMove: (id: string, side: WingSide, at: number) => void;
}) {
  const wing = panel.wing!;
  // Enquanto arrasta, a asa segue o dedo; o lugar só é gravado ao soltar.
  const [dragging, setDragging] = useState<{ side: WingSide; at: number } | null>(null);
  const from = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const name = appName(panel.kind);
  const spot = dragging ?? wing;

  function down(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    from.current = { x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: ReactPointerEvent<HTMLButtonElement>) {
    const start = from.current;
    if (!start) return;
    // Um tremido de dedo ainda é um toque: só vira arrasto depois de sair do lugar.
    if (!start.moved && Math.abs(event.clientX - start.x) < 4 && Math.abs(event.clientY - start.y) < 4) return;
    // A gaveta abre centrada na asa, então sai de cena assim que a asa começa a andar.
    if (!start.moved) onGrab(panel.id);
    start.moved = true;
    const host = event.currentTarget.closest('.grid-panel');
    if (host) setDragging(edgeAt(host.getBoundingClientRect(), event.clientX, event.clientY));
  }

  function up() {
    const start = from.current;
    const place = dragging;
    from.current = null;
    if (!start?.moved || !place) { setDragging(null); return; }
    // O clique vem logo depois de soltar: este não pode abrir a asa que acabou de andar.
    dragged.current = true;
    // Soltou onde já estava: não há nada para gravar, e esperar a volta travaria a prévia.
    if (place.side === wing.side && Math.abs(place.at - wing.at) < 1e-6) { setDragging(null); return; }
    onMove(panel.id, place.side, place.at);
  }

  /* A prévia só sai quando o lugar gravado chega. Largá-la ao soltar devolve a asa ao
     ponto de onde ela saiu por um quadro, e é isso que se vê como uma piscada. */
  useEffect(() => setDragging(null), [wing.side, wing.at]);

  return <button type="button" className="chart-wing" data-side={spot.side} data-open={open || undefined}
    data-dragging={dragging ? '' : undefined} style={{ '--wing-at': spot.at } as CSSProperties}
    aria-expanded={open} aria-label={`${name} wing`} title={name}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    onClick={() => {
      if (dragged.current) { dragged.current = false; return; }
      onToggle(panel.id);
    }}><WingIcon /></button>;
}

/** Fecha as asas abertas ao apertar Escape ou ao clicar fora delas e das próprias asas. */
export function useCloseWingsOutside(hasOpen: boolean, closeAll: () => void) {
  useEffect(() => {
    if (!hasOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.chart-wing, .grid-panel[data-wing], .action-menu, dialog')) return;
      closeAll();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) closeAll();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [hasOpen, closeAll]);
}
