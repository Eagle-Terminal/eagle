import type { MouseEvent } from 'react';

export function AddAppsButton({ placement, expanded, onOpen }: {
  placement: 'toolbar' | 'empty-dashboard';
  expanded: boolean;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // O botao do meio do dashboard vazio e o mesmo da barra de cima; so nao encolhe para icone em tela estreita.
  const className = `topbar-tool add-apps ${placement === 'toolbar' ? 'topbar-add-apps' : 'dashboard-add-apps'}`;
  return <button type="button" className={className} aria-label="Apps" title="Apps"
    aria-haspopup="dialog" aria-expanded={expanded} aria-controls={expanded ? 'apps-catalog' : undefined} onClick={onOpen}>
    <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
      <path d="M3.5 3.5h5v5h-5zm8 0h5v5h-5zm-8 8h5v5h-5zM14 11.5v5m-2.5-2.5h5" />
    </svg>
    <span>Apps</span>
  </button>;
}
