import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { WING_SIDES } from '../workspace.ts';
import type { DashboardPanel, WingSide } from '../workspace.ts';

/* A asa esquerda da águia do logo do Eagle: o ombro embaixo à direita e cinco penas
   longas e pontudas abrindo em leque para cima e para a esquerda, cada uma afinando
   até a ponta. São cinco, e não as doze do desenho grande, porque neste tamanho penas
   mais finas que isto encostam umas nas outras e o leque vira um borrão. O viewBox é
   apertado em volta do desenho para a asa ocupar a aba inteira; nas outras bordas é a
   mesma asa, virada pelo CSS. */
export function WingIcon() {
  return <svg className="wing-icon" viewBox="1.6 1.4 15.6 37" width="14" height="33" aria-hidden="true">
    <path d="M16.2 35.2Q15.15 20 4.6 2.2Q11.78 21.18 16.2 35.2ZM16.4 35.9Q13.87 23.28 2.4
      10.2Q10.85 24.93 16.4 35.9ZM16.4 36.5Q13.37 26.73 2.6 18.2Q10.85 28.62 16.4 36.5ZM16.1
      37.1Q13.28 29.97 4.2 25.4Q11.28 32.01 16.1 37.1ZM15.6 37.6Q13.72 32.94 7.4 31.6Q12.29
      34.9 15.6 37.6Z" />
  </svg>;
}

/* Vale a borda mais perto do dedo, nunca o meio do gráfico, e a asa fica longe das
   pontas para não vazar pelo canto. O cabeçalho, por onde a asa não anda, é medido no
   próprio elemento: assim há um número só, e ele já vem na mesma escala do resto da
   conta. Como tudo aqui é razão entre pontos do mesmo espaço, o zoom não entra nela. */
function edgeAt(painel: Element, x: number, y: number) {
  const host = painel.getBoundingClientRect();
  const cabecalho = painel.querySelector(':scope > .grid-panel-header')?.getBoundingClientRect().height ?? 0;
  const top = host.top + cabecalho;
  const height = Math.max(1, host.height - cabecalho);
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
    if (host) setDragging(edgeAt(host, event.clientX, event.clientY));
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
