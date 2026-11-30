import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { ActionMenu, contextMenuHandlers } from './ActionMenu.tsx';
import { FlagPalettePreferences } from './dashboard/MarketFlags.tsx';
import { DashboardGrid } from './dashboard/DashboardGrid.tsx';
import { saveDashboardPhoto } from './dashboard/saveDashboardPhoto.ts';
import { MagnifierLens } from './dashboard/MagnifierLens.tsx';
import { ToolbarWidgetContext } from './dashboard/ToolbarWidgets.tsx';
import { DEFAULT_WIDGETS } from './dashboard/widgetPreferences.ts';
import type { WidgetPreferences } from './dashboard/widgetPreferences.ts';
import { NavigationActionMenu, TopbarTools, TopNavigation } from './TopNavigation.tsx';
import type { NavigationMenuRequest } from './TopNavigation.tsx';
import { WorkspaceMenu } from './WorkspaceMenu.tsx';
import { SettingsPage } from './SettingsPage.tsx';
import type { SettingsSection } from './SettingsPage.tsx';
import type { SavePreference } from './dashboard/DashboardPreferenceMenu.tsx';
import { useWorkspace } from './useWorkspace.ts';
import { allDashboards, dashboardPreferences, HOME_DASHBOARD_ID, visibleDashboards } from './workspace.ts';
import type { Action } from './workspace.ts';

export function App() {
  const { state, apply: applyWorkspace, warning } = useWorkspace();
  const [magnified, setMagnified] = useState(false);
  const workspace = useRef<HTMLElement>(null);
  const [fullScreen, setFullScreen] = useState(() => Boolean(document.fullscreenElement));
  const [fullScreenError, setFullScreenError] = useState(false);
  const widgets = state.toolbarWidgets ?? DEFAULT_WIDGETS;
  const fullScreenAvailable = document.fullscreenEnabled === true;

  useEffect(() => {
    const sync = () => { setFullScreen(Boolean(document.fullscreenElement)); setFullScreenError(false); };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  function toggleFullScreen() {
    if (!fullScreenAvailable) return;
    setFullScreenError(false);
    const operation = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    void operation.catch(() => setFullScreenError(true));
  }

  function saveWidgets(changes: Partial<WidgetPreferences>) {
    if (changes.magnifier === false) setMagnified(false);
    if (changes.fullScreen === false && document.fullscreenElement) toggleFullScreen();
    void applyWorkspace({ type: 'set-toolbar-widgets', changes });
  }
  const [settings, setSettings] = useState<SettingsSection>();
  const [open, setOpen] = useState(false);
  const apply = useCallback((action: Action) => {
    if (settings && action.type === 'select-dashboard') {
      setSettings(undefined);
      setOpen(false);
    }
    return applyWorkspace(action);
  }, [applyWorkspace, settings]);
  const [dashboardMenu, setDashboardMenu] = useState<{ anchor: HTMLElement; point: { x: number; y: number } }>();
  const [photoError, setPhotoError] = useState(false);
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
  const layout = dashboardPreferences(state, dashboard);
  const hasPanelGrid = !settings && dashboard !== undefined && dashboard.id !== HOME_DASHBOARD_ID;
  const brandMenu = state.brandDivider === false ? contextMenuHandlers(anchor => setMenuRequest({ ...anchor, kind: 'brand' })) : undefined;
  useEffect(() => { document.title = settings ? 'Settings · Eagle' : dashboard ? `${dashboard.name} · Eagle` : 'Eagle'; }, [dashboard?.name, settings]);
  useEffect(() => { setCatalogAnchor(null); setDashboardMenu(undefined); setPhotoError(false); }, [state.activeDashboardId]);

  const savePreference: SavePreference = (key, value, scope) => {
    if (dashboard) void applyWorkspace({ type: 'set-dashboard-preference', id: dashboard.id, folderId: dashboard.folderId, key, value, scope });
  };

  function showSettings(section: SettingsSection) {
    setSettings(section);
    setOpen(false);
    setCatalogAnchor(null);
  }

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

  return <ToolbarWidgetContext.Provider value={{ settings: widgets, save: saveWidgets,
    magnified: widgets.magnifier && magnified, toggleMagnifier: () => setMagnified(active => !active),
    fullScreen, toggleFullScreen, fullScreenAvailable }}><FlagPalettePreferences.Provider value={{
    favorites: state.favoriteFlags,
    toggleFavorite: flag => void applyWorkspace({ type: 'toggle-favorite-flag', flag }),
  }}>
    <header className="topbar">
      <button ref={brand} type="button" className="brand" aria-label="Open pages and dashboards" aria-expanded={open}
        aria-controls="workspace-dropdown" aria-haspopup="dialog" title="Pages and dashboards" onClick={() => setOpen(value => !value)}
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
      <TopNavigation state={state} dashboardTabs={dashboardTabs} navRef={nav} apply={apply} settingsOpen={Boolean(settings)} onMenu={setMenuRequest} />
      <TopbarTools showAddApps={hasPanelGrid} catalogOpen={catalogAnchor !== null} onAddApps={toggleCatalog}
        onSettings={showSettings} alerts={state.assetAlerts} />
    </header>
    <main ref={workspace} className="workspace" tabIndex={-1} onContextMenu={event => {
      if (!dashboard || settings || event.defaultPrevented || !(event.target instanceof Element) ||
        event.target.closest('.grid-panel, .action-menu, .apps-catalog, .joined-panel-divider')) return;
      event.preventDefault();
      setDashboardMenu({ anchor: event.currentTarget, point: { x: event.clientX, y: event.clientY } });
    }} aria-label={settings ? 'Settings' : dashboard ? `Page ${dashboard.name}` : 'Eagle'}>
      {settings && <SettingsPage section={settings} select={showSettings} />}
      {hasPanelGrid && <DashboardGrid key={dashboard.id} dashboard={dashboard} apply={apply}
        catalogAnchor={catalogAnchor} customApps={state.catalogApps} catalogPreferences={state.catalogPreferences} layout={layout} onPreference={savePreference}
        onCatalog={setCatalogAnchor} onToggleCatalog={toggleCatalog} />}
    </main>
    {dashboardMenu && <ActionMenu {...dashboardMenu} label="Dashboard actions" onClose={() => setDashboardMenu(undefined)}>
      <button type="button" role="menuitem" tabIndex={-1} disabled>Create note</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled>Create alert</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        setDashboardMenu(undefined);
        setPhotoError(false);
        if (workspace.current && dashboard) void saveDashboardPhoto(workspace.current, dashboard.name).catch(() => setPhotoError(true));
      }}>Save photo</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setDashboardMenu(undefined); showSettings('themes'); }}>Settings</button>
    </ActionMenu>}
    {photoError && <div role="alert" className="storage-warning">Could not save the dashboard photo.</div>}
    {widgets.magnifier && magnified && <MagnifierLens workspace={workspace} zoom={widgets.zoom} />}
    {fullScreenError && <div className="storage-warning" role="alert">The browser could not enter or exit full screen.</div>}
    {warning && <div className="storage-warning" role="alert">{warning}</div>}
    {open && <WorkspaceMenu state={state} allItems={allItems} apply={apply} panel={panel} brand={brand} arrow={arrow} />}
    {menuRequest && <NavigationActionMenu request={menuRequest} menuRef={menu} onClose={closeActionMenu} onAction={action => runMenuAction(menuRequest, action)} />}
  </FlagPalettePreferences.Provider></ToolbarWidgetContext.Provider>;
}
