import { useEffect } from 'react';
import { WING_SIDES } from '../workspace.ts';
import type { DashboardPanel, WingSide } from '../workspace.ts';

/* A asa é uma asa de águia vista de lado, com o ombro em cima e a ponta em baixo,
   apontando para dentro da tela. A do lado direito é a mesma, espelhada pelo CSS.
   São penas separadas porque um bico só, nesse tamanho, vira um borrão. */
export function WingIcon() {
  return <svg className="wing-icon" viewBox="0 0 22 46" width="16" height="34" aria-hidden="true">
    <path d="M0 1h3v44H0z" />
    <path d="M3 2c7 1 12 6 14 13-4-4-8-6-14-7z" />
    <path d="M3 14c9 1 15 6 18 14-5-5-11-7-18-8z" />
    <path d="M3 27c7 1 12 4 15 11-4-4-9-6-15-6z" />
    <path d="M3 38c5 0 8 2 10 6-3-2-6-3-10-3z" />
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
  return <div className={`dashboard-wings dashboard-wings-${side}`} role="group"
    aria-label={side === 'left' ? 'Left wings' : 'Right wings'}>
    {wings.map(panel => {
      const name = appName(panel.kind);
      return <button key={panel.id} type="button" className="dashboard-wing" data-open={panel.id === open || undefined}
        aria-expanded={panel.id === open} aria-label={`${name} wing`} title={name}
        onClick={() => onToggle(panel.id)}><WingIcon /></button>;
    })}
  </div>;
}

/** Fecha a asa aberta ao apertar Escape ou ao clicar fora dela e da própria asa. */
export function useCloseWingsOutside(hasOpen: boolean, close: (side: WingSide) => void) {
  useEffect(() => {
    if (!hasOpen) return;
    const closeAll = () => WING_SIDES.forEach(close);
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.dashboard-wings, .grid-panel[data-wing], .action-menu, dialog')) return;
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
  }, [hasOpen, close]);
}
