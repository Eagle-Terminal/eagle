import { DEFAULT_MARKET } from './dashboard/marketData.ts';
import type { AssetAlertTrigger } from './dashboard/assetAlerts.ts';
import { AlertsPanel } from './dashboard/AlertsPanel.tsx';
import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import type { MouseEvent, RefObject } from 'react';
import { AccessActor } from './access/actor.ts';
import { navigationSections } from './settingsNavigation.ts';
import type { NavigationSection } from './settingsNavigation.ts';
import { MarketStatusWidget, ToolbarFullScreen, ToolbarMagnifier, ToolbarWidgetContext, WidgetActions } from './dashboard/ToolbarWidgets.tsx';
import type { OpenWidgetMenu, ToolbarWidget } from './dashboard/ToolbarWidgets.tsx';
import { AddAppsButton } from './AddAppsButton.tsx';
import { ActionMenu, contextMenuHandlers, SettingsIcon } from './ActionMenu.tsx';
import type { MenuAnchor } from './ActionMenu.tsx';
import { BRAND_DIVIDER, dashboardTabQualifiers, topbarDividerGaps } from './workspace.ts';
import type { Action, AssetAlert, LocatedDashboard, TopbarDivider, Workspace } from './workspace.ts';
import type { ApplyAction } from './useWorkspace.ts';

export type NavigationMenuRequest = MenuAnchor & (
  | { kind: 'brand' }
  | { kind: 'tab'; dashboardId: string; folderId: string | null; tickerEnabled: boolean; label: string; hasLeft: boolean; hasRight: boolean }
  | { kind: 'divider'; dividers: TopbarDivider[] }
);

export function TopNavigation({ state, dashboardTabs, navRef, apply, onMenu, auxiliaryPage }: {
  state: Workspace; dashboardTabs: LocatedDashboard[]; navRef: RefObject<HTMLElement | null>;
  auxiliaryPage?: string; apply: ApplyAction; onMenu: (request: NavigationMenuRequest) => void;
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
      aria-label={afterBrand ? 'Divider after EAGLE' : 'Toolbar divider'} aria-haspopup="menu"
      title="Divider options" onClick={event => open({ anchor: event.currentTarget })} {...contextMenuHandlers(open)} />;
  }

  return <>
    {showBrandDivider && renderDivider(0)}
    <nav ref={navRef} className="topnav" aria-label="Main navigation">
      {dashboardTabs.map(({ id, name, folderName, folderId, ticker }, index) => {
        const qualifier = qualifiers[index];
        const context = qualifier ?? folderName;
        const label = context ? `${name} · ${context}` : name;
        return <Fragment key={id}>
          {(index > 0 || !showBrandDivider) && renderDivider(index)}
          <button type="button" className="topnav-item" aria-haspopup="menu" title={label}
            aria-current={!auxiliaryPage && id === state.activeDashboardId ? 'page' : undefined}
            onClick={() => apply({ type: 'select-dashboard', id })}
            {...contextMenuHandlers(anchor => onMenu({ ...anchor, kind: 'tab', dashboardId: id, folderId, tickerEnabled: ticker?.enabled === true, label, hasLeft: gaps.has(index), hasRight: gaps.has(index + 1) }))}>
            {qualifier ? <><span>{name}</span><span> · {qualifier}</span></> : name}
          </button>
        </Fragment>;
      })}
      {(dashboardTabs.length > 0 || !showBrandDivider) && renderDivider(dashboardTabs.length)}
      {auxiliaryPage && <button type="button" className="topnav-item" aria-current="page">{auxiliaryPage}</button>}
    </nav>
  </>;
}

const dividerOptions = [
  { side: 'left', label: 'Insert divider on the left', path: 'M10 2v14M7 5 3 9l4 4' },
  { side: 'right', label: 'Insert divider on the right', path: 'M8 2v14m3-11 4 4-4 4' },
] as const;

export function NavigationActionMenu({ request, menuRef, onClose, onAction }: {
  request: NavigationMenuRequest; menuRef: RefObject<HTMLDivElement | null>;
  onClose: () => void; onAction: (action: Action) => void;
}) {
  const label = request.kind === 'tab' ? `Options for ${request.label}` : request.kind === 'brand' ? 'EAGLE options' : 'Divider options';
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
    {request.kind === 'tab' && <button type="button" role="menuitem" tabIndex={-1} onClick={() => onAction({
      type: 'set-dashboard-ticker', id: request.dashboardId, folderId: request.folderId, changes: { enabled: !request.tickerEnabled },
    })}>{request.tickerEnabled ? 'Remove ticker' : 'Add ticker'}</button>}
    {request.kind === 'divider' && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => onAction({
        type: 'set-topbar-divider-shape', dividers: request.dividers, shape: request.dividers[0].shape === 'dot' ? 'line' : 'dot',
      })}>{request.dividers[0].shape === 'dot' ? 'Use line' : 'Use dot'}</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-remove"
        onClick={() => onAction({ type: 'remove-topbar-divider', dividers: request.dividers })}>Delete divider</button>
    </>}
  </ActionMenu>;
}

type TopbarDropdown = 'alerts' | 'profile';

export function TopbarTools({ showAddApps, catalogOpen, onAddApps, onSettings, alerts, alertHistory, dashboard, apply, photo }: {
  showAddApps: boolean; catalogOpen: boolean; onAddApps: (event: MouseEvent<HTMLButtonElement>) => void;
  onSettings: (section: NavigationSection) => void;
  alerts?: AssetAlert[];
  alertHistory?: AssetAlertTrigger[];
  dashboard?: LocatedDashboard;
  apply: ApplyAction;
  photo?: string;
}) {
  const [widgetAction, setWidgetAction] = useState<(MenuAnchor & { widget: ToolbarWidget })>();
  const openWidgetMenu: OpenWidgetMenu = (widget, anchor) => {
    setWidgetAction({ ...anchor, widget });
    setWidgetSettings(undefined);
    setActive(null);
  };
  const { settings: widgets } = useContext(ToolbarWidgetContext);
  const actor = useContext(AccessActor);
  const [widgetSettings, setWidgetSettings] = useState<HTMLButtonElement>();
  const [now, setNow] = useState(() => new Date());
  const [active, setActive] = useState<{ kind: TopbarDropdown; anchor: HTMLButtonElement } | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!widgets.marketStatus) return;
    setNow(new Date());
    const interval = window.setInterval(() => setNow(new Date()), 5_000);
    return () => window.clearInterval(interval);
  }, [widgets.marketStatus]);

  useEffect(() => {
    if (!active) return;
    if (!widgetSettings) panel.current?.focus({ preventScroll: true });

    function pointerdown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !panel.current?.contains(target) && !active?.anchor.contains(target)) {
        setWidgetSettings(undefined);
        setActive(null);
      }
    }
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || widgetSettings) return;
      if (event.target instanceof Element && event.target.closest('.action-menu')) return;
      event.preventDefault();
      active?.anchor.focus();
      setActive(null);
    }

    document.addEventListener('pointerdown', pointerdown);
    document.addEventListener('keydown', keydown, true);
    return () => {
      document.removeEventListener('pointerdown', pointerdown);
      document.removeEventListener('keydown', keydown, true);
    };
  }, [active, widgetSettings]);

  const selectAlertSymbol = dashboard ? (symbol: string) => void apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id, undoable: false,
    update: current => current.symbol === symbol ? current : { ...current, symbol },
  }) : undefined;

  function toggle(kind: TopbarDropdown, anchor: HTMLButtonElement) {
    setWidgetAction(undefined);
    setWidgetSettings(undefined);
    setActive(current => current?.kind === kind ? null : { kind, anchor });
  }

  return <div className="topbar-tools" role="group" aria-label="Toolbar controls">
    {widgets.marketStatus && <MarketStatusWidget now={now} openMenu={openWidgetMenu} />}
    {showAddApps && <AddAppsButton placement="toolbar" expanded={catalogOpen} onOpen={onAddApps} />}
    {widgets.magnifier && <ToolbarMagnifier openMenu={openWidgetMenu} />}
    {widgets.fullScreen && <ToolbarFullScreen openMenu={openWidgetMenu} />}
    <button type="button" className="topbar-tool topbar-alerts" aria-label="Alerts" title="Alerts"
      aria-haspopup="dialog" aria-expanded={active?.kind === 'alerts'} aria-controls={active?.kind === 'alerts' ? 'topbar-dropdown' : undefined}
      onClick={event => toggle('alerts', event.currentTarget)}>
      <svg viewBox="2.45 2.5 15.1 15.1" aria-hidden="true">
        <path d="M10 2.5a1 1 0 0 1 1 1v.3a4.7 4.7 0 0 1 3.7 4.6v1.8c0 1.4.6 2.6 1.6 3.5.3.3.1.8-.3.8H4c-.4 0-.6-.5-.3-.8 1-.9 1.6-2.1 1.6-3.5V8.4A4.7 4.7 0 0 1 9 3.8v-.3a1 1 0 0 1 1-1Zm-1.8 13.3h3.6a1.8 1.8 0 0 1-3.6 0Z" />
      </svg>
    </button>
    <button type="button" className="topbar-tool topbar-profile" aria-label="Profile picture" title="Profile picture"
      aria-haspopup="dialog" aria-expanded={active?.kind === 'profile'} aria-controls={active?.kind === 'profile' ? 'topbar-dropdown' : undefined}
      onClick={event => toggle('profile', event.currentTarget)}>
      {photo ? <img src={photo} alt="" /> : <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <circle cx="10" cy="7" r="3" />
        <path d="M4.3 16a5.7 4.3 0 0 1 11.4 0" />
      </svg>}
    </button>
    {active && <div ref={panel} id="topbar-dropdown" className={'workspace-dropdown topbar-dropdown topbar-dropdown-' + active.kind} role="dialog"
      aria-label={active.kind === 'alerts' ? 'Alerts' : 'Account menu'} tabIndex={-1}>
      {active.kind === 'alerts' && <div className="section-heading topbar-dropdown-heading">
        <h2>Alerts</h2>
        <button type="button" className="apps-settings-button" aria-label="Alert settings"
          title="Alert settings" aria-haspopup="dialog" aria-expanded={Boolean(widgetSettings)}
          onClick={event => setWidgetSettings(widgetSettings ? undefined : event.currentTarget)}><SettingsIcon /></button>
      </div>}
      {active.kind === 'alerts' ? <AlertsPanel alerts={alerts} history={alertHistory} apply={apply}
        data={dashboard?.marketData ?? DEFAULT_MARKET}
        selected={dashboard?.marketData?.symbol ?? null} selectSymbol={selectAlertSymbol} />
        : navigationSections(actor).map(({ id, label, icon }) => <button type="button" className="dashboard-link topbar-profile-link" key={id}
          onClick={() => {
            if (id === 'sign-out') active.anchor.focus({ preventScroll: true });
            setActive(null);
            onSettings(id);
          }}><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d={icon} /></svg>{label}</button>)}
      {active.kind === 'alerts' && widgetSettings && <ActionMenu anchor={widgetSettings} alignEnd dialog label="Alert settings" onClose={() => setWidgetSettings(undefined)}>{null}</ActionMenu>}
    </div>}
    {widgetAction && <WidgetActions key={widgetAction.widget} {...widgetAction} onClose={() => setWidgetAction(undefined)} />}
  </div>;
}
