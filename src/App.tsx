import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { contextMenuHandlers } from './ActionMenu.tsx';
import { DashboardGrid } from './dashboard/DashboardGrid.tsx';
import { NavigationActionMenu, TopbarTools, TopNavigation } from './TopNavigation.tsx';
import type { NavigationMenuRequest } from './TopNavigation.tsx';
import { WorkspaceMenu } from './WorkspaceMenu.tsx';
import { useWorkspace } from './useWorkspace.ts';
import { allDashboards, isFixedDashboard, visibleDashboards } from './workspace.ts';
import type { Action } from './workspace.ts';

export function App() {
  const { state, apply, warning } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [menuRequest, setMenuRequest] = useState<NavigationMenuRequest | null>(null);
  const [catalogAnchor, setCatalogAnchor] = useState<HTMLElement | null>(null);
  const brand = useRef<HTMLButtonElement>(null);
  const arrow = useRef<SVGSVGElement>(null);
  const nav = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const allItems = allDashboards(state);
  const dashboardTabs = visibleDashboards(state, allItems);
  const dashboard = allItems.find(item => item.id === state.activeDashboardId);
  const customDashboard = dashboard !== undefined && !isFixedDashboard(dashboard.id);
  const brandMenu = state.brandDivider === false ? contextMenuHandlers(anchor => setMenuRequest({ ...anchor, kind: 'brand' })) : undefined;
  useEffect(() => { document.title = dashboard ? `${dashboard.name} · Eagle` : 'Eagle'; }, [dashboard?.name]);
  useEffect(() => setCatalogAnchor(null), [state.activeDashboardId]);

  function toggleCatalog(event: MouseEvent<HTMLButtonElement>) {
    const anchor = event.currentTarget;
    setCatalogAnchor(current => current ? null : anchor);
  }

  const closeActionMenu = useCallback(() => setMenuRequest(null), []);
  const closeWorkspaceMenu = useCallback(() => {
    setOpen(false);
    setMenuRequest(null);
    brand.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !panel.current?.contains(target) && !brand.current?.contains(target) && !menu.current?.contains(target)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) closeWorkspaceMenu();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closeWorkspaceMenu]);

  useLayoutEffect(() => {
    const anchor = returnFocus.current;
    if (menuRequest || !anchor) return;
    returnFocus.current = null;
    const target = anchor.isConnected ? anchor : nav.current?.querySelector<HTMLButtonElement>('[aria-current="page"]') ?? brand.current;
    target?.focus({ preventScroll: true });
  }, [menuRequest]);

  async function runMenuAction(request: NavigationMenuRequest, action: Action) {
    const activeMenu = menu.current;
    await apply(action);
    if (activeMenu && activeMenu === menu.current) {
      if (activeMenu.contains(document.activeElement)) returnFocus.current = request.anchor;
      closeActionMenu();
    }
  }

  return <>
    <header className="topbar">
      <button ref={brand} type="button" className="brand" aria-label="Abrir páginas e dashboards" aria-expanded={open}
        aria-controls="workspace-dropdown" aria-haspopup="dialog" title="Páginas e dashboards" onClick={() => setOpen(value => !value)}
        onContextMenu={brandMenu?.onContextMenu} onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); }
          else brandMenu?.onKeyDown?.(event);
        }}>
        <img src="/assets/eagle.png" className="brand-eagle" alt="" />
        <img src="/assets/eagle-wordmark.svg" className="brand-wordmark" alt="EAGLE" />
        <svg ref={arrow} className="brand-arrow" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M3.6 3.75 6 7.85 8.4 3.75" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
        </svg>
      </button>
      <TopNavigation state={state} dashboardTabs={dashboardTabs} navRef={nav} apply={apply} onMenu={setMenuRequest} />
      <TopbarTools showAddApps={customDashboard} catalogOpen={catalogAnchor !== null} onAddApps={toggleCatalog} />
    </header>
    <main className="workspace" aria-label={dashboard ? `Página ${dashboard.name}` : 'Eagle'}>
      {customDashboard && <DashboardGrid key={dashboard.id} dashboard={dashboard} apply={apply}
        catalogAnchor={catalogAnchor} customApps={state.catalogApps} catalogPreferences={state.catalogPreferences}
        onCatalog={setCatalogAnchor} onToggleCatalog={toggleCatalog} />}
    </main>
    {warning && <div className="storage-warning" role="alert">{warning}</div>}
    {open && <WorkspaceMenu state={state} allItems={allItems} apply={apply} panel={panel} brand={brand} arrow={arrow} />}
    {menuRequest && <NavigationActionMenu request={menuRequest} menuRef={menu} onClose={closeActionMenu} onAction={action => runMenuAction(menuRequest, action)} />}
  </>;
}
