import { useDelivery } from './monitor/delivery.ts';
import { EagleLoading } from './EagleLoading.tsx';
import { lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { accountLocal, matchesStorageChange } from './accountStorage.ts';
import type { MouseEvent } from 'react';
import { AccessActor } from './access/actor.ts';
import { Persistence } from './persistence/Persistence.tsx';
import { AccountGate, type EagleAccount } from './accounts/AccountGate.tsx';
import { defaultAppearance } from './appearance.ts';
import { MarketTicker } from './MarketTicker.tsx';
import { contextMenuHandlers, pointOf } from './ActionMenu.tsx';
import type { MenuAnchor } from './ActionMenu.tsx';
import { FlagPalettePreferences } from './dashboard/MarketFlags.tsx';
import { appPages, isAppPage, isSettingsPageId, managesUsers } from './settingsNavigation.ts';
import { allJournalDates } from './dashboard/journalView.ts';
import type { JournalRange } from './dashboard/journalView.ts';
import { meter } from './eagleTimings.ts';
import { DashboardGrid } from './dashboard/DashboardGrid.tsx';
import { AssetAlertNotice } from './dashboard/AlertsPanel.tsx';
import { ThemeSettings } from './dashboard/ThemeSettings.tsx';
import { MagnifierLens } from './dashboard/MagnifierLens.tsx';
import type { MagnifierPoint } from './dashboard/MagnifierLens.tsx';
import { ToolbarWidgetContext } from './dashboard/ToolbarWidgets.tsx';
import { DEFAULT_WIDGETS } from './dashboard/widgetPreferences.ts';
import type { WidgetPreferences } from './dashboard/widgetPreferences.ts';
import { NavigationActionMenu, TopbarTools, TopNavigation } from './TopNavigation.tsx';
import type { NavigationMenuRequest } from './TopNavigation.tsx';
import { WorkspaceMenu } from './WorkspaceMenu.tsx';
import { AccountDialog, DashboardTour } from './AccountPages.tsx';
import { lazyPart } from './lazyPart.tsx';
import type { NavigationSection } from './settingsNavigation.ts';
import type { SavePreference } from './dashboard/DashboardPreferenceMenu.tsx';
import { handleUndoShortcut, useWorkspace } from './useWorkspace.ts';
import { allDashboards, dashboardPreferences, locateOnce, MARKETS_DASHBOARD_ID, visibleDashboards } from './workspace.ts';
import type { Action } from './workspace.ts';

const signedOutKey = 'eagle.signed-out';
const monitorPath = '/admin/monitor';
const TestGrid = import.meta.env?.EAGLE_ACCESS_ENV === 'staging' && meter &&
  new URLSearchParams(location.search).has('testGrid')
  ? lazy(() => import('./PreviewGrid.tsx')) : null;
const SettingsPage = lazyPart(() => import('./SettingsPage.tsx'), 'SettingsPage');
const AppStudio = lazy(async () => ({ default: (await import('./dashboard/AppStudio.tsx')).AppStudio }));

const navigationActions = new Set<Action['type']>(['select-dashboard', 'select-folder', 'create-dashboard', 'open-settings', 'reset-view']);

// Only the IAM gate supplies an actor. The standalone development terminal
// is selected by main.tsx on loopback, never by a missing Team setting.
export function App({ onSignOut }: { onSignOut?: () => void } = {}) {
  useDelivery('auth', 'terminal', 'ok');
  const actor = useContext(AccessActor);
  if (!actor && !onSignOut) return <LocalTerminal />;
  if (!actor || !onSignOut) return <main className="eagle-start" role="alert">Could not verify access.</main>;
  return <AccountGate key={actor.id} id={actor.id} signOut={onSignOut}>
    {account => TestGrid ? <Suspense fallback={null}><TestGrid /></Suspense>
      : <ConnectedTerminal account={account} onSignOut={onSignOut} />}
  </AccountGate>;
}

function ConnectedTerminal({ account, onSignOut }: { account: EagleAccount; onSignOut: () => void }) {
  const workspace = useWorkspace();
  return <Persistence accountId={account.profile.id} workspace={workspace}>
    <Terminal workspace={workspace} account={account} onSignOut={onSignOut} />
  </Persistence>;
}

function LocalTerminal() {
  const workspace = useWorkspace();
  const [entering, setEntering] = useState(false);
  const [signedOut, setSignedOut] = useState(() => {
    try { return accountLocal.getItem(signedOutKey) === '1'; }
    catch { return false; }
  });
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (matchesStorageChange(event, signedOutKey)) setSignedOut(event.newValue === '1');
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    if (signedOut) document.title = 'Eagle Terminal';
  }, [signedOut]);

  function changeSession(signedOut: boolean) {
    try {
      if (signedOut) accountLocal.setItem(signedOutKey, '1');
      else accountLocal.removeItem(signedOutKey);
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

function Terminal({ workspace: { state, apply: saveWorkspace, commitBuilderProject, undo, warning }, onSignOut, account }: {
  workspace: ReturnType<typeof useWorkspace>; onSignOut: () => void; account?: EagleAccount;
}) {
  // Admin views live in the current tab only, outside workspace storage and undo.
  const [usersOpen, setUsersOpen] = useState(false);
  const [monitorOpen, setMonitorOpen] = useState(() => window.location.pathname === monitorPath);
  const canManageUsers = managesUsers(useContext(AccessActor));
  const showUsers = !monitorOpen && usersOpen && canManageUsers;
  const closeMonitor = useCallback(() => {
    if (window.location.pathname === monitorPath) {
      window.history.replaceState(window.history.state, '', '/' + window.location.search + window.location.hash);
    }
    setMonitorOpen(false);
  }, []);
  useEffect(() => {
    const sync = () => setMonitorOpen(window.location.pathname === monitorPath);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useEffect(() => { if (!canManageUsers) setUsersOpen(false); }, [canManageUsers]);
  const applyWorkspace = useCallback((action: Action) => {
    if (navigationActions.has(action.type)) {
      closeMonitor();
      setUsersOpen(false);
    }
    return saveWorkspace(action);
  }, [saveWorkspace, closeMonitor]);
  // Builder and Library read the same verified handle as Team. Keep it out
  // of local workspace writes so it cannot overwrite a later account change.
  const username = account?.profile.username;
  const studioState = useMemo(() => username ? { ...state, profile: { ...state.profile, username } } : state, [state, username]);
  const profile = studioState.profile;
  const applyProfile: typeof applyWorkspace = action => {
    if (account && action.type === 'update-profile') {
      const { username } = action.changes;
      if (username !== undefined) return account.setUsername(username);
    }
    return applyWorkspace(action);
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handleUndoShortcut(event, undo);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [undo]);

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
  const journalRange = state.journalDateRange ?? allJournalDates;
  const [openedDashboards, setOpenedDashboards] = useState<string[]>([]);
  const appPage = !monitorOpen && !showUsers && isAppPage(state.settingsSection) ? state.settingsSection : undefined;
  const settings = monitorOpen ? 'monitor' : showUsers ? 'users' : isSettingsPageId(state.settingsSection) ? state.settingsSection : undefined;
  const auxiliaryPage = appPage ? appPages[appPage] : showUsers || monitorOpen ? 'Users' : settings ? 'Settings' : undefined;
  const [accountDialog, setAccountDialog] = useState<'sign-out' | 'tour'>();
  const [open, setOpen] = useState(false);
  const [navigationLoading, setNavigationLoading] = useState(false);
  const navigationTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    window.clearTimeout(navigationTimer.current);
    navigationTimer.current = undefined;
  }, []);
  const apply = useCallback(async (action: Action) => {
    if (settings && action.type === 'select-dashboard') setOpen(false);
    const changesPage = action.type === 'select-dashboard' ||
      action.type === 'create-dashboard' || (action.type === 'delete-dashboard' && action.id === state.activeDashboardId);
    if (!changesPage) return applyWorkspace(action);
    if (action.type === 'select-dashboard' && action.id !== state.activeDashboardId) meter?.begin('switch');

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
  const [appsMenu, setAppsMenu] = useState<MenuAnchor<HTMLElement> | null>(null);
  const openAppPage = useCallback((page: keyof typeof appPages) => {
    setCatalogAnchor(null);
    void applyWorkspace({ type: 'open-settings', section: page });
  }, [applyWorkspace]);
  // Direct studio links use the same workspace navigation as Apps → Settings.
  useEffect(() => {
    function openStudioLink() {
      const page = window.location.hash.slice(1);
      if (!isAppPage(page)) return;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      openAppPage(page);
    }
    openStudioLink();
    window.addEventListener('hashchange', openStudioLink);
    return () => window.removeEventListener('hashchange', openStudioLink);
  }, [openAppPage]);
  const brand = useRef<HTMLButtonElement>(null);
  const arrow = useRef<SVGSVGElement>(null);
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if ((!appPage && !monitorOpen) || !nav.current) return;
    const navigation = nav.current;
    const reveal = () => {
      if (navigation.scrollWidth > navigation.clientWidth) navigation.scrollLeft = navigation.scrollWidth;
    };
    reveal();
    window.addEventListener('resize', reveal);
    return () => window.removeEventListener('resize', reveal);
  }, [appPage, monitorOpen]);
  const panel = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const allItems = useMemo(() => allDashboards(state, locateOnce), [state.looseDashboards, state.folders]);
  const dashboardTabs = visibleDashboards(state, allItems);
  const visibleIds = new Set(dashboardTabs.map(item => item.id));
  if (state.activeFolderId === null) dashboardTabs.push(...allItems.filter(item => openedDashboards.includes(item.id) && !visibleIds.has(item.id)));
  const dashboard = allItems.find(item => item.id === state.activeDashboardId);
  useLayoutEffect(() => {
    if (dashboard) return meter?.mark('layout');
  }, [state.activeDashboardId]);
  const layout = useMemo(() => dashboardPreferences(state, dashboard), [state.dashboardDefaults, dashboard?.preferences]);
  const appearance = state.appearance ?? defaultAppearance;
  const theme = (settings ? undefined : dashboard?.theme) ?? appearance.theme;
  const showTicker = !auxiliaryPage && dashboard?.ticker?.enabled === true;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.setProperty('--dashboard-scale', String(appearance.scale));
    root.classList.toggle('has-market-ticker', showTicker);
    return () => {
      delete root.dataset.theme;
      root.style.removeProperty('--dashboard-scale');
      root.classList.remove('has-market-ticker');
    };
  }, [appearance, theme, showTicker]);
  const hasPanelGrid = !auxiliaryPage && dashboard !== undefined;
  const inJournal = hasPanelGrid && dashboard.folderName === 'Journal';
  const brandMenu = state.brandDivider === false ? contextMenuHandlers(anchor => setMenuRequest({ ...anchor, kind: 'brand' })) : undefined;
  useEffect(() => { document.title = monitorOpen ? 'API Monitor · Eagle' : auxiliaryPage ? auxiliaryPage + ' · Eagle' : dashboard ? `${dashboard.name} · Eagle` : 'Eagle'; }, [dashboard?.name, auxiliaryPage, monitorOpen]);
  useEffect(() => {
    setCatalogAnchor(null);
    setAppsMenu(null);
  }, [state.activeDashboardId]);

  // DashboardGrid is memoized: everything it receives below keeps its identity while the page only opens a menu or ticks a clock.
  const dashboardId = dashboard?.id, folderId = dashboard?.folderId ?? null;
  const savePreference: SavePreference = useCallback((key, value, scope) => {
    if (dashboardId) void applyWorkspace({ type: 'set-dashboard-preference', id: dashboardId, folderId, key, value, scope });
  }, [applyWorkspace, dashboardId, folderId]);
  const saveJournalRange = useCallback((range: JournalRange) => { void apply({ type: 'set-journal-date-range', range }); }, [apply]);
  const team = useMemo(() => account && { profile: account.profile, dashboards: allItems, theme: appearance.theme }, [account?.profile, allItems, appearance.theme]);
  const drawingSources = useMemo(() => allItems.flatMap(item =>
    (item.panels ?? []).flatMap(panel => panel.kind === 'chart' && panel.chartSettings?.drawingBook ? [{
      chartId: panel.id, dashboardId: item.id, folderId: item.folderId,
      label: item.name + ' · Chart', book: panel.chartSettings.drawingBook,
    }] : [])), [allItems]);
  const themeSettings = useMemo(() => dashboardId && <ThemeSettings appearance={appearance} dashboardId={dashboardId} dashboards={allItems} apply={applyWorkspace} />,
    [appearance, dashboardId, allItems, applyWorkspace]);
  const showAppsMenu = useCallback((request?: MenuAnchor<HTMLElement>) => setAppsMenu(request ?? null), []);

  function showSettings(section: NavigationSection) {
    if (section === 'sign-out') setAccountDialog('sign-out');
    else if (section === 'monitor') {
      if (!canManageUsers) return;
      if (!monitorOpen) window.history.pushState(null, '', monitorPath + window.location.search);
      setMonitorOpen(true);
    } else if (section === 'users') {
      closeMonitor();
      setUsersOpen(true);
    } else void applyWorkspace({ type: 'open-settings', section });
    setOpen(false);
    setCatalogAnchor(null);
  }

  /* No vazio da barra de cima o botão direito abre o mesmo menu da engrenagem do Add
     Apps: é o menu da página, e a barra é dela. Em cima de um botão não, que lá o menu
     é o daquele botão, e numa página sem grade nenhuma também não. */
  function topbarMenu(event: MouseEvent<HTMLDivElement>) {
    if (!hasPanelGrid || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    event.preventDefault();
    setAppsMenu({ anchor: event.currentTarget, point: pointOf(event) });
  }

  const toggleCatalog = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const anchor = event.currentTarget;
    setCatalogAnchor(current => current ? null : anchor);
  }, []);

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
      <div className="topbar" data-studio={appPage} onContextMenu={topbarMenu}>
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
        {appPage && <button className="studio-page-link" type="button"
          onClick={() => openAppPage(appPage === 'builder' ? 'public-library' : 'builder')}
          aria-label={appPage === 'builder' ? 'Public Library' : 'Back to Builder'}
          title={appPage === 'builder' ? 'Public Library' : 'Back to Builder'}>
          <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"
            strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true">
            <path d={appPage === 'builder' ? 'M2 5Q7 3 12 6Q17 3 22 5V20Q17 18 12 21Q7 18 2 20ZM12 6V21' : 'm8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16'}/>
          </svg>
          <span>{appPage === 'builder' ? 'Public Library' : 'Builder'}</span>
        </button>}
        <TopbarTools showAddApps={hasPanelGrid} catalogOpen={catalogAnchor !== null} onAddApps={toggleCatalog}
          onSettings={showSettings} alerts={state.assetAlerts} alertHistory={state.assetAlertTriggers}
          dashboard={dashboard} apply={apply} photo={state.profile?.photo} />
      </div>
      {showTicker && <MarketTicker key={dashboard.id} dashboard={dashboard} dashboards={allItems}
        onChange={changes => void apply({ type: 'set-dashboard-ticker', id: dashboard.id, folderId: dashboard.folderId, changes })} />}
    </header>
    <main className="workspace" aria-busy={navigationLoading || undefined} aria-label={auxiliaryPage ?? (dashboard ? `Page ${dashboard.name}` : 'Eagle')}>
      {settings && <Suspense fallback={null}><SettingsPage section={settings} select={showSettings} apply={settings === 'profile' ? applyProfile : apply} profile={profile} supportHistory={state.supportHistory}
        onStartTour={() => setAccountDialog('tour')} /></Suspense>}
      {appPage && <Suspense fallback={null}><AppStudio key={appPage} page={appPage} state={studioState} commit={commitBuilderProject}
        openBuilder={() => openAppPage('builder')} /></Suspense>}
      {hasPanelGrid && <DashboardGrid key={dashboard.id} dashboard={dashboard} apply={apply} undo={undo}
        alerts={state.assetAlerts} alertHistory={state.assetAlertTriggers} openPositions={state.openPositions} journalTrades={state.journalTrades}
        journalRange={inJournal ? journalRange : undefined}
        onJournalRange={inJournal ? saveJournalRange : undefined}
        journalNotebook={state.journalNotebook} journalModelBooks={state.journalModelBooks}
        journalTheses={state.journalTheses} strategies={state.strategies} strategyFolders={state.strategyFolders} journalAuthor={account ? '@' + account.profile.username : state.profile?.name?.trim() || 'Notebook owner'}
        team={team}
        journalMarket={allItems.find(item => item.id === MARKETS_DASHBOARD_ID)?.marketData} aiTerminal={state.aiTerminal}
        catalogAnchor={catalogAnchor} customApps={state.catalogApps} catalogPreferences={state.catalogPreferences} chartLibrary={state.chartLibrary} drawingSources={drawingSources} layout={layout} onPreference={savePreference}
        appSounds={appearance.appSounds !== false}
        themeSettings={themeSettings}
        appsMenu={appsMenu ?? undefined} onAppsMenu={showAppsMenu}
        onCatalog={setCatalogAnchor} onToggleCatalog={toggleCatalog} onOpenAppPage={openAppPage} />}
    </main>
    <AssetAlertNotice history={state.assetAlertTriggers} />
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
    {navigationLoading && <EagleLoading />}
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
