import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { defaultAppearance } from './appearance.ts';
import type { DirectionColor, Theme } from './appearance.ts';
import { MarketTicker } from './MarketTicker.tsx';
import { contextMenuHandlers } from './ActionMenu.tsx';
import { FlagPalettePreferences } from './dashboard/MarketFlags.tsx';
import { AppStudio } from './dashboard/AppStudio.tsx';
import { appPages, isAppPage, isSettingsPageId } from './settingsNavigation.ts';
import { DashboardGrid } from './dashboard/DashboardGrid.tsx';
import { MagnifierLens } from './dashboard/MagnifierLens.tsx';
import type { MagnifierPoint } from './dashboard/MagnifierLens.tsx';
import { ToolbarWidgetContext } from './dashboard/ToolbarWidgets.tsx';
import { DEFAULT_WIDGETS } from './dashboard/widgetPreferences.ts';
import type { WidgetPreferences } from './dashboard/widgetPreferences.ts';
import { NavigationActionMenu, TopbarTools, TopNavigation } from './TopNavigation.tsx';
import type { NavigationMenuRequest } from './TopNavigation.tsx';
import { WorkspaceMenu } from './WorkspaceMenu.tsx';
import { AccountDialog, DashboardTour } from './AccountPages.tsx';
import { SettingsPage } from './SettingsPage.tsx';
import type { SettingsSection } from './settingsNavigation.ts';
import type { SavePreference } from './dashboard/DashboardPreferenceMenu.tsx';
import { useWorkspace } from './useWorkspace.ts';
import { allDashboards, dashboardPreferences, HOME_DASHBOARD_ID, MARKETS_DASHBOARD_ID, visibleDashboards } from './workspace.ts';
import type { Action } from './workspace.ts';

function movementColor({ color, bright }: DirectionColor, theme: Theme) {
  if (theme === 'light') return 'color-mix(in srgb, ' + color + ', black ' + (bright ? '54%' : '40%') + ')';
  return bright ? 'color-mix(in srgb, ' + color + ', white 18%)' : color;
}

const signedOutKey = 'eagle.signed-out';

export function App() {
  const workspace = useWorkspace();
  const [entering, setEntering] = useState(false);
  const [signedOut, setSignedOut] = useState(() => {
    try { return localStorage.getItem(signedOutKey) === '1'; }
    catch { return false; }
  });
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === signedOutKey || event.key === null) setSignedOut(event.newValue === '1');
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    if (signedOut) document.title = 'Eagle Terminal';
  }, [signedOut]);

  function changeSession(signedOut: boolean) {
    try {
      if (signedOut) localStorage.setItem(signedOutKey, '1');
      else localStorage.removeItem(signedOutKey);
    } catch { /* Keep the exit state in this tab when storage is unavailable. */ }
    setSignedOut(signedOut);
  }

  if (signedOut) return <main className="eagle-start">
    <div>
      <img src="/assets/eagle.png" alt="" />
      <h1>Eagle Terminal</h1>
      <p>Follow your watchlists, research markets, and keep your notes in one workspace.</p>
      <button type="button" className="settings-button account-primary" disabled={entering} onClick={async () => {
        setEntering(true);
        await workspace.apply({ type: 'reset-view' });
        changeSession(false);
        setEntering(false);
      }}>Open Terminal</button>
    </div>
  </main>;

  return <Terminal workspace={workspace} onSignOut={() => changeSession(true)} />;
}

function Terminal({ workspace: { state, apply: applyWorkspace, warning }, onSignOut }: {
  workspace: ReturnType<typeof useWorkspace>; onSignOut: () => void;
}) {
  const [magnifierOrigin, setMagnifierOrigin] = useState<MagnifierPoint>();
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
    if (changes.magnifier === false) setMagnifierOrigin(undefined);
    if (changes.fullScreen === false && document.fullscreenElement) toggleFullScreen();
    void applyWorkspace({ type: 'set-toolbar-widgets', changes });
  }
  const [openedDashboards, setOpenedDashboards] = useState<string[]>([]);
  const appPage = isAppPage(state.settingsSection) ? state.settingsSection : undefined;
  const settings = isSettingsPageId(state.settingsSection) ? state.settingsSection : undefined;
  const auxiliaryPage = appPage ? appPages[appPage] : settings ? 'Settings' : undefined;
  const [accountDialog, setAccountDialog] = useState<'sign-out' | 'tour'>();
  const [themePreviewId, setThemePreviewId] = useState(() => settings === 'themes' ? state.activeDashboardId ?? undefined : undefined);
  const [open, setOpen] = useState(false);
  const [navigationLoading, setNavigationLoading] = useState(false);
  const navigationTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    window.clearTimeout(navigationTimer.current);
    navigationTimer.current = undefined;
  }, []);
  const apply = useCallback(async (action: Action) => {
    if (settings && action.type === 'select-dashboard') setOpen(false);
    const changesPage = action.type === 'select-dashboard' || action.type === 'select-folder' ||
      action.type === 'create-dashboard' || (action.type === 'delete-dashboard' && action.id === state.activeDashboardId);
    if (!changesPage) return applyWorkspace(action);

    window.clearTimeout(navigationTimer.current);
    const timer = window.setTimeout(() => setNavigationLoading(true), 650);
    navigationTimer.current = timer;
    try {
      return await applyWorkspace(action);
    } finally {
      if (navigationTimer.current === timer) {
        window.clearTimeout(timer);
        navigationTimer.current = undefined;
        setNavigationLoading(false);
      }
    }
  }, [applyWorkspace, settings, state.activeDashboardId]);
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
  const visibleIds = new Set(dashboardTabs.map(item => item.id));
  dashboardTabs.push(...allItems.filter(item => openedDashboards.includes(item.id) && !visibleIds.has(item.id)));
  const dashboard = allItems.find(item => item.id === state.activeDashboardId);
  const layout = dashboardPreferences(state, dashboard);
  const appearance = state.appearance ?? defaultAppearance;
  const themedDashboard = settings === 'themes' ? allItems.find(item => item.id === themePreviewId) : settings ? undefined : dashboard;
  const theme = themedDashboard?.theme ?? appearance.theme;
  const showTicker = !auxiliaryPage && dashboard?.ticker?.enabled === true;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.setProperty('--dashboard-scale', String(appearance.scale));
    root.style.setProperty('--market-positive', movementColor(appearance.positive, theme));
    root.style.setProperty('--market-negative', movementColor(appearance.negative, theme));
    root.classList.toggle('has-market-ticker', showTicker);
    return () => {
      delete root.dataset.theme;
      for (const property of ['--dashboard-scale', '--market-positive', '--market-negative']) root.style.removeProperty(property);
      root.classList.remove('has-market-ticker');
    };
  }, [appearance, theme, showTicker]);
  const hasPanelGrid = !auxiliaryPage && dashboard !== undefined && dashboard.id !== HOME_DASHBOARD_ID;
  const brandMenu = state.brandDivider === false ? contextMenuHandlers(anchor => setMenuRequest({ ...anchor, kind: 'brand' })) : undefined;
  useEffect(() => { document.title = auxiliaryPage ? auxiliaryPage + ' · Eagle' : dashboard ? `${dashboard.name} · Eagle` : 'Eagle'; }, [dashboard?.name, auxiliaryPage]);
  useEffect(() => setCatalogAnchor(null), [state.activeDashboardId]);

  const savePreference: SavePreference = (key, value, scope) => {
    if (dashboard) void applyWorkspace({ type: 'set-dashboard-preference', id: dashboard.id, folderId: dashboard.folderId, key, value, scope });
  };

  function showSettings(section: SettingsSection) {
    if (section === 'sign-out') setAccountDialog('sign-out');
    else {
      void applyWorkspace({ type: 'open-settings', section });
      setThemePreviewId(section === 'themes' ? dashboard?.id : undefined);
    }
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
    magnified: widgets.magnifier && magnifierOrigin !== undefined,
    toggleMagnifier: origin => setMagnifierOrigin(active => active ? undefined : origin),
    fullScreen, toggleFullScreen, fullScreenAvailable }}><FlagPalettePreferences.Provider value={{
    favorites: state.favoriteFlags,
    toggleFavorite: flag => void applyWorkspace({ type: 'toggle-favorite-flag', flag }),
  }}>
    <header className="site-header">
      <div className="topbar">
        <button ref={brand} type="button" className="brand" aria-label="Open pages and dashboards" aria-expanded={open}
          aria-controls="workspace-dropdown" aria-haspopup="dialog" title="Pages and dashboards" onClick={() => setOpen(value => !value)}
          onContextMenu={brandMenu?.onContextMenu} onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); }
            else brandMenu?.onKeyDown?.(event);
          }}>
          <img src="/assets/eagle.png" className="brand-eagle" alt="" />
          {theme === 'golden-hour' ? <span className="brand-wordmark brand-wordmark-sunset" role="img" aria-label="EAGLE" />
            : <img src="/assets/eagle-wordmark.svg" className="brand-wordmark" alt="EAGLE" />}
          <svg ref={arrow} className="brand-arrow" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M3.6 3.75 6 7.85 8.4 3.75" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
          </svg>
        </button>
        <TopNavigation state={state} dashboardTabs={dashboardTabs} navRef={nav} apply={apply} auxiliaryPage={auxiliaryPage} onMenu={setMenuRequest} />
        <TopbarTools showAddApps={hasPanelGrid} catalogOpen={catalogAnchor !== null} onAddApps={toggleCatalog}
          onSettings={showSettings} alerts={state.assetAlerts} photo={state.profile?.photo} />
      </div>
      {showTicker && <MarketTicker key={dashboard.id} dashboard={dashboard} dashboards={allItems}
        onChange={changes => void apply({ type: 'set-dashboard-ticker', id: dashboard.id, folderId: dashboard.folderId, changes })} />}
    </header>
    <main className="workspace" aria-busy={navigationLoading || undefined} aria-label={auxiliaryPage ?? (dashboard ? `Page ${dashboard.name}` : 'Eagle')}>
      {settings && <SettingsPage section={settings} select={showSettings} apply={apply} profile={state.profile}
        appearance={appearance} dashboard={dashboard} dashboards={allItems} onThemePreview={setThemePreviewId}
        onStartTour={() => setAccountDialog('tour')} />}
      {appPage && <AppStudio key={appPage} page={appPage} dashboard={dashboard} apps={state.catalogApps ?? []} apply={apply} />}
      {hasPanelGrid && <DashboardGrid key={dashboard.id} dashboard={dashboard} apply={apply}
        catalogAnchor={catalogAnchor} customApps={state.catalogApps} catalogPreferences={state.catalogPreferences} layout={layout} onPreference={savePreference}
        onCatalog={setCatalogAnchor} onToggleCatalog={toggleCatalog} onOpenAppPage={page => {
          setCatalogAnchor(null);
          void applyWorkspace({ type: 'open-settings', section: page });
        }} />}
    </main>
    {accountDialog === 'sign-out' && <AccountDialog title="Sign out of Eagle" onCancel={() => setAccountDialog(undefined)}>
      <p>Are you sure you want to sign out of Eagle Terminal?</p>
      <div className="account-actions">
        <button type="button" className="settings-button" autoFocus onClick={() => setAccountDialog(undefined)}>Cancel</button>
        <button type="button" className="settings-button account-primary" onClick={onSignOut}>Sign out</button>
      </div>
    </AccountDialog>}
    {accountDialog === 'tour' && <DashboardTour onClose={() => setAccountDialog(undefined)} openMarkets={() => {
      setAccountDialog(undefined);
      void apply({ type: 'select-dashboard', id: MARKETS_DASHBOARD_ID });
    }} />}
    {navigationLoading && <div className="eagle-loading" role="status" aria-label="Loading Eagle">
      <img src="/assets/eagle.png" alt="" />
    </div>}
    {fullScreenError && <div className="storage-warning" role="alert">The browser could not enter or exit full screen.</div>}
    {warning && <div className="storage-warning" role="alert">{warning}</div>}
    {open && <WorkspaceMenu state={state} allItems={allItems} apply={apply} panel={panel} brand={brand} arrow={arrow} onOpenDashboards={ids => {
      setOpenedDashboards(ids);
      setOpen(false);
      if (ids[0]) void apply({ type: 'select-dashboard', id: ids[0] });
    }} />}
    {menuRequest && <NavigationActionMenu request={menuRequest} menuRef={menu} onClose={closeActionMenu} onAction={action => runMenuAction(menuRequest, action)} />}
    {widgets.magnifier && magnifierOrigin && <MagnifierLens origin={magnifierOrigin} zoom={widgets.zoom} size={widgets.lensSize} />}
  </FlagPalettePreferences.Provider></ToolbarWidgetContext.Provider>;
}
