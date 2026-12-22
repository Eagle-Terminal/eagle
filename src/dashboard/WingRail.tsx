import { useEffect } from 'react';
import type { DashboardPanel, WingSide } from '../workspace.ts';

/* Asa de águia vista de lado: o ombro em cima, a ponta em baixo e três penas
   abrindo para dentro da tela. A do lado direito é a mesma, espelhada pelo CSS.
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

export function WingRail({ side, wings, open, appName, onToggle }: {
  side: WingSide;
  wings: readonly DashboardPanel[];
  open?: string;
  appName: (kind: string) => string;
  onToggle: (id: string) => void;
}) {
  if (!wings.length) return null;
  return <div className={`chart-wings chart-wings-${side}`} role="group"
    aria-label={side === 'left' ? 'Left wings' : 'Right wings'}>
    {wings.map(panel => {
      const name = appName(panel.kind);
      return <button key={panel.id} type="button" className="chart-wing" data-open={panel.id === open || undefined}
        aria-expanded={panel.id === open} aria-label={`${name} wing`} title={name}
        onClick={() => onToggle(panel.id)}><WingIcon /></button>;
    })}
  </div>;
}

/** Fecha as asas abertas ao apertar Escape ou ao clicar fora delas e das próprias asas. */
export function useCloseWingsOutside(hasOpen: boolean, closeAll: () => void) {
  useEffect(() => {
    if (!hasOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.chart-wings, .grid-panel[data-wing], .action-menu, dialog')) return;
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
