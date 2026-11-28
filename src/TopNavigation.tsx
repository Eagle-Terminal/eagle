import { Fragment } from 'react';
import type { MouseEvent, RefObject } from 'react';
import { AddAppsButton } from './AddAppsButton.tsx';
import { ActionMenu, contextMenuHandlers } from './ActionMenu.tsx';
import type { MenuAnchor } from './ActionMenu.tsx';
import { BRAND_DIVIDER, dashboardTabQualifiers, topbarDividerGaps } from './workspace.ts';
import type { Action, LocatedDashboard, TopbarDivider, Workspace } from './workspace.ts';
import type { ApplyAction } from './useWorkspace.ts';

export type NavigationMenuRequest = MenuAnchor & (
  | { kind: 'brand' }
  | { kind: 'tab'; dashboardId: string; label: string; hasLeft: boolean; hasRight: boolean }
  | { kind: 'divider'; dividers: TopbarDivider[] }
);

export function TopNavigation({ state, dashboardTabs, navRef, apply, onMenu }: {
  state: Workspace; dashboardTabs: LocatedDashboard[]; navRef: RefObject<HTMLElement | null>;
  apply: ApplyAction; onMenu: (request: NavigationMenuRequest) => void;
}) {
  const qualifiers = dashboardTabQualifiers(dashboardTabs);
  const gaps = topbarDividerGaps(dashboardTabs.map(tab => tab.id), state);
  const showBrandDivider = state.brandDivider !== false;

  function renderDivider(index: number) {
    const dividers = gaps.get(index);
    if (!dividers) return null;
    const open = (anchor: MenuAnchor) => onMenu({ ...anchor, kind: 'divider', dividers });
    const afterBrand = index === 0 && showBrandDivider;
    return <button type="button" className="topnav-divider" data-shape={dividers[0].shape}
      aria-label={afterBrand ? 'Divisória após EAGLE' : 'Divisória da barra'} aria-haspopup="menu"
      title="Opções da divisória" onClick={event => open({ anchor: event.currentTarget })} {...contextMenuHandlers(open)} />;
  }

  return <>
    {showBrandDivider && renderDivider(0)}
    <nav ref={navRef} className="topnav" aria-label="Navegação principal">
      {dashboardTabs.map(({ id, name, folderName }, index) => {
        const qualifier = qualifiers[index];
        const context = qualifier ?? folderName;
        const label = context ? `${name} · ${context}` : name;
        return <Fragment key={id}>
          {(index > 0 || !showBrandDivider) && renderDivider(index)}
          <button type="button" className="topnav-item" aria-haspopup="menu" title={label}
            aria-current={id === state.activeDashboardId ? 'page' : undefined}
            onClick={() => apply({ type: 'select-dashboard', id })}
            {...contextMenuHandlers(anchor => onMenu({ ...anchor, kind: 'tab', dashboardId: id, label, hasLeft: gaps.has(index), hasRight: gaps.has(index + 1) }))}>
            {qualifier ? <><span>{name}</span><span> · {qualifier}</span></> : name}
          </button>
        </Fragment>;
      })}
      {(dashboardTabs.length > 0 || !showBrandDivider) && renderDivider(dashboardTabs.length)}
    </nav>
  </>;
}

const dividerOptions = [
  { side: 'left', label: 'Inserir divisória à esquerda', path: 'M10 2v14M7 5 3 9l4 4' },
  { side: 'right', label: 'Inserir divisória à direita', path: 'M8 2v14m3-11 4 4-4 4' },
] as const;

export function NavigationActionMenu({ request, menuRef, onClose, onAction }: {
  request: NavigationMenuRequest; menuRef: RefObject<HTMLDivElement | null>;
  onClose: () => void; onAction: (action: Action) => void;
}) {
  const label = request.kind === 'tab' ? `Opções de ${request.label}` : request.kind === 'brand' ? 'Opções do EAGLE' : 'Opções da divisória';
  const options = request.kind === 'tab' ? dividerOptions : request.kind === 'brand' ? [dividerOptions[1]] : [];
  return <ActionMenu anchor={request.anchor} point={request.point} menuRef={menuRef} label={label} onClose={onClose}>
    {options.map(({ side, label: optionLabel, path }) => {
      const divider = request.kind === 'tab' ? { dashboardId: request.dashboardId, side } : BRAND_DIVIDER;
      const occupied = request.kind === 'tab' && (side === 'left' ? request.hasLeft : request.hasRight);
      return <button key={side} type="button" role="menuitem" tabIndex={-1} className="menu-divider-option"
        disabled={occupied} onClick={() => onAction({ type: 'add-topbar-divider', divider })}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d={path} /></svg>{optionLabel}
      </button>;
    })}
    {request.kind === 'divider' && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => onAction({
        type: 'set-topbar-divider-shape', dividers: request.dividers, shape: request.dividers[0].shape === 'dot' ? 'line' : 'dot',
      })}>{request.dividers[0].shape === 'dot' ? 'Usar linha' : 'Usar bolinha'}</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-remove"
        onClick={() => onAction({ type: 'remove-topbar-divider', dividers: request.dividers })}>Excluir divisória</button>
    </>}
  </ActionMenu>;
}

export function TopbarTools({ showAddApps, catalogOpen, onAddApps }: {
  showAddApps: boolean; catalogOpen: boolean; onAddApps: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return <div className="topbar-tools" role="group" aria-label="Controles da barra">
    {showAddApps && <AddAppsButton placement="toolbar" expanded={catalogOpen} onOpen={onAddApps} />}
    <button type="button" className="topbar-tool topbar-alerts" aria-label="Alertas" title="Alertas" disabled>
      <svg viewBox="2.45 2.5 15.1 15.1" aria-hidden="true">
        <path d="M10 2.5a1 1 0 0 1 1 1v.3a4.7 4.7 0 0 1 3.7 4.6v1.8c0 1.4.6 2.6 1.6 3.5.3.3.1.8-.3.8H4c-.4 0-.6-.5-.3-.8 1-.9 1.6-2.1 1.6-3.5V8.4A4.7 4.7 0 0 1 9 3.8v-.3a1 1 0 0 1 1-1Zm-1.8 13.3h3.6a1.8 1.8 0 0 1-3.6 0Z" />
      </svg>
    </button>
    <button type="button" className="topbar-tool topbar-profile" aria-label="Foto de perfil" title="Foto de perfil" disabled>
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <circle cx="10" cy="7" r="3" />
        <path d="M4.3 16a5.7 4.3 0 0 1 11.4 0" />
      </svg>
    </button>
  </div>;
}
