import { lazy, Suspense, useCallback, startTransition, useMemo, useOptimistic, useState, type DragEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, withDefaultActions } from '../chart/chartSettings.ts';
import { historyPilot, historySearch } from '../chart/historyPilot.ts';
import { ChartSyncGroup } from '../chart/chartSync.ts';
import type { ChartLibrary } from '../chart/chartSettings.ts';
import type { ChartHeaderControls } from '../chart/ChartPanel.tsx';
import { AddAppsButton } from '../AddAppsButton.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import type { DashboardPanel, LocatedDashboard, PanelSize } from '../workspace.ts';
import { AppsCatalog } from './AppsCatalog.tsx';
import { DEFAULT_LINK_COLOR, DEFAULT_MARKET, recordWatchlistHistory, watchLocalDate } from './marketData.ts';
import type { UpdateMarket, WatchFlag } from './marketData.ts';
import { MetricsPanel } from './MetricsPanel.tsx';
import { NotesPanel } from './NotesPanel.tsx';
import { PositionSizePanel } from './PositionSizePanel.tsx';
import { defaultPositionSize } from './positionSize.ts';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import { usePanelPopups } from './usePanelPopups.ts';
import { useJoinedResize } from './useJoinedResize.ts';
import { PanelHeader } from './PanelHeader.tsx';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';
import { appsWithCustomEntries } from './catalog.ts';
import type { CatalogApp, CatalogEntry, CatalogPreferences } from './catalog.ts';
import { addPanel, DEFAULT_GRID, GRID_PANEL_DRAG, newPanelPlacement, RESIZE_EDGES, useGridGestures, type ResizeEdge } from './engine/index.ts';

const ChartPanel = lazy(() => import('../chart/ChartPanel.tsx'));

const NO_PANELS: DashboardPanel[] = [];
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'from the top edge', s: 'from the bottom edge', e: 'from the right edge', w: 'from the left edge',
  ne: 'from the top-right corner', nw: 'from the top-left corner', se: 'from the bottom-right corner', sw: 'from the bottom-left corner',
};

/** Grade de painéis e catálogo de Add Apps. */
export function DashboardGrid({ dashboard, apply, catalogAnchor, onCatalog, onToggleCatalog, customApps, catalogPreferences, chartLibrary = DEFAULT_CHART_LIBRARY, layout = DEFAULT_PREFERENCES, onPreference }: {
  dashboard: LocatedDashboard;
  apply: ApplyAction;
  catalogAnchor: HTMLElement | null;
  customApps?: CatalogEntry[];
  catalogPreferences?: CatalogPreferences;
  chartLibrary?: ChartLibrary;
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: (key: DashboardPreference, value: boolean, scope: PreferenceScope) => void;
  onCatalog: (anchor: HTMLElement | null) => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [panels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  const market = dashboard.marketData ?? DEFAULT_MARKET;
  const chartSync = useMemo(() => new ChartSyncGroup(), [dashboard.id]);
  const chartCount = panels.filter(panel => panel.kind === 'chart').length;
  const chartSymbols = useMemo(() => {
    const companies = market.companies ?? {};
    const tickers = new Set<string>([
      ...market.lists.flatMap(list => list.symbols),
      ...Object.keys(market.watchMetrics ?? {}),
      ...Object.keys(companies),
    ]);
    // With the history service the search covers every asset with history, under the tickers the rest of the app uses.
    if (historyPilot) return historySearch.map(item => ({ ...item, theme: companies[item.ticker]?.theme }));
    return [...tickers].sort().map(ticker => ({ ticker, theme: companies[ticker]?.theme }));
  }, [market.lists, market.watchMetrics, market.companies]);
  const updateMarket: UpdateMarket = useCallback(update => apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id,
    update: current => recordWatchlistHistory(update(current), watchLocalDate()),
  }), [apply, dashboard.folderId, dashboard.id]);
  // Grupos de link por cor: o grupo amarelo (padrão) usa `symbol`; as demais cores usam `linkSymbols`.
  const symbolFor = (color: WatchFlag): string | null =>
    (color === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[color]) ?? null;
  const selectSymbolFor = (color: WatchFlag) => (symbol: string) => void updateMarket(current => {
    if (color === DEFAULT_LINK_COLOR) return current.symbol === symbol ? current : { ...current, symbol };
    return current.linkSymbols?.[color] === symbol ? current
      : { ...current, linkSymbols: { ...current.linkSymbols, [color]: symbol } };
  });
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const apps = useMemo(() => appsWithCustomEntries(customApps), [customApps]);
  const byKind = useMemo(() => new Map(apps.map(app => [app.kind, app])), [apps]);
  const appName = (kind: string) => byKind.get(kind)?.name ?? kind;
  const catalogOpen = catalogAnchor !== null;
  const { joined, verticalScroll } = layout;
  const panelPopups = usePanelPopups(panels.map(panel => panel.id));

  const save = (next: DashboardPanel[]) => startTransition(async () => {
    showPanels(next);
    await apply({ type: 'set-dashboard-panels', folderId: dashboard.folderId, id: dashboard.id, panels: next });
  });
  const joinedResize = useJoinedResize(joined ? panels : NO_PANELS, (divider, delta, next) => startTransition(async () => {
    showPanels(next);
    await apply({ type: 'resize-joined-divider', folderId: dashboard.folderId, id: dashboard.id,
      dividerId: divider.id, position: divider.position, delta });
  }));
  const grid = useGridGestures({
    panels: joined ? joinedResize.panels : panels, onChange: save, insertion, gap: joined ? 0 : 6, disabled: joined,
    viewportMode: verticalScroll ? 'scroll' : 'fit',
  });

  function closeCatalog() {
    const opener = catalogAnchor?.isConnected ? catalogAnchor : document.querySelector<HTMLElement>('.topbar-add-apps');
    opener?.focus();
    onCatalog(null);
  }

  function add(app: CatalogApp) {
    if (joined) return;
    const { rect, split } = newPanelPlacement(panels, app.w, app.h, verticalScroll ? { ...DEFAULT_GRID, rows: grid.rows } : DEFAULT_GRID);
    save(addPanel(panels, { id: crypto.randomUUID(), kind: app.kind, ...rect }, split));
  }

  function startCatalogDrag(event: DragEvent<HTMLButtonElement>, app: CatalogApp) {
    const panel = { id: crypto.randomUUID(), kind: app.kind, x: 0, y: 0, w: app.w, h: app.h };
    if (joined) return;
    event.dataTransfer.setData(GRID_PANEL_DRAG, panel.id);
    event.dataTransfer.effectAllowed = 'copyMove';
    setInsertion(panel);
  }

  return <>
    {/* The scrollable viewport sets the row height; the grid container must be its direct child. */}
    <div className="dashboard-grid-viewport" data-catalog-open={catalogOpen || undefined} data-scroll={verticalScroll || undefined}>
      <section ref={grid.containerRef} className="dashboard-grid" aria-label={`Panels for ${dashboard.name}`}
        data-gesture={grid.gesture} data-joined={joined || undefined} style={grid.containerStyle} {...grid.containerProps}>
        {!panels.length && !grid.adding && <div className="dashboard-grid-empty">
          <AddAppsButton placement="empty-dashboard" expanded={catalogOpen} onOpen={onToggleCatalog} />
        </div>}
        {grid.items.map(({ panel, rect, state }) => {
          const app = byKind.get(panel.kind);
          const name = app?.name ?? panel.kind;
          const title = panel.kind === 'chart' ? name : panel.title ?? name;
          const content = app ? `${title} under construction` : `App "${panel.kind}" unavailable`;
          const size = panel.size ?? (panel.large ? 'large' : 'normal');
          const watchlist = panel.kind === 'watchlist';
          const calculator = panel.kind === 'position-size';
          const calculatorSettings = calculator ? panel.positionSize ?? defaultPositionSize(market) : undefined;
          const sidebarSize = panel.watchlistSidebarSize ?? size;
          const linkColor = panel.color ?? DEFAULT_LINK_COLOR;
          const panelSymbol = symbolFor(linkColor);
          const panelSelectSymbol = selectSymbolFor(linkColor);
          const setPanelColor = (color: WatchFlag) => void apply({
            type: 'set-panel-color', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, color,
          });
          const setWatchlistSize = (part: 'table' | 'sidebar', size: PanelSize) => void apply({
            type: 'set-watchlist-size', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, part, size,
          });
          const changeSize = watchlist ? (size: PanelSize) => setWatchlistSize('table', size) : joined ? undefined :
            (size: PanelSize) => save(panels.map(item => item.id === panel.id ? { ...item, size, large: undefined } : item));
          const popup = panelPopups.popups.get(panel.id);
          const floating = popup?.mode === 'floating' ? panelPopups.floatingHandlers(panel.id, popup) : undefined;
          const style = popup?.mode === 'window' ? undefined : popup?.mode === 'floating'
            ? { left: popup.left, top: popup.top, width: popup.width, height: popup.height,
                zIndex: 10 + [...panelPopups.popups.keys()].indexOf(panel.id) }
            : grid.position(rect);
          const header = (controls?: ChartHeaderControls) => <PanelHeader title={title} appName={name} chartTools={controls}
              shareText={calculatorSettings ? `Position Size Calculator${calculatorSettings.symbol ? ' · $' + calculatorSettings.symbol : ''} · Eagle` : undefined}
              color={linkColor} onColor={setPanelColor}
              onPopup={(mode, anchor) => panelPopups.open(panel.id, title, mode, anchor)}
              onDock={popup ? () => panelPopups.dock(panel.id) : undefined}
              move={floating?.move ?? (joined || popup ? undefined : grid.moveHandleProps(panel.id))} size={size}
              onSize={changeSize}
              sidebarSize={watchlist ? { size: sidebarSize, setSize: size => setWatchlistSize('sidebar', size) } : undefined}
              settingsAction={watchlist ? <button type="button" className="create-submit" onClick={() => {
                void updateMarket(current => ({ ...current, treeOnRight: !current.treeOnRight }));
              }}>Move sidebar to the {market.treeOnRight ? 'left' : 'right'}</button> : undefined}
              onDelete={joined ? undefined : () => { panelPopups.dock(panel.id); save(panels.filter(item => item.id !== panel.id)); }}
              onRename={panel.kind === 'chart' ? undefined : title => save(panels.map(item => {
                if (item.id !== panel.id) return item;
                const { title: _, ...rest } = item;
                return title ? { ...rest, title } : rest;
              }))} />;
          const article = <article key={panel.id} className="grid-panel" data-kind={panel.kind} data-size={size}
            aria-label={title} data-state={state} data-popup={popup?.mode} style={style}
            onPointerDownCapture={floating?.raise} onPointerMove={floating?.onPointerMove} onPointerUp={floating?.finish}
            onLostPointerCapture={floating?.finish} onPointerCancel={floating?.finish}>
            {panel.kind === 'chart' ? <Suspense fallback={<>{header()}<p className="grid-panel-placeholder" role="status">Loading chart…</p></>}>
              <ChartPanel symbol={panelSymbol} header={header} settings={panel.chartSettings ?? DEFAULT_CHART} library={withDefaultActions(chartLibrary)}
                panelId={panel.id} size={size} selectSymbol={panelSelectSymbol} searchSymbols={chartSymbols} syncGroup={chartSync} syncSettings={dashboard.chartSync}
                setSync={chartCount > 1 ? (key, enabled) => void apply({ type: 'set-chart-sync', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, key, enabled }) : undefined}
                applyToDashboard={chartCount > 1 ? () => void apply({ type: 'apply-chart-appearance', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id }) : undefined}
                update={(update, symbol) => apply({ type: 'update-chart-settings', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, update, symbol })}
                views={panel.chartView}
                saveView={view => void apply({ type: 'set-chart-view', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, view })}
                updateLibrary={update => void apply({ type: 'update-chart-library', update })} />
            </Suspense> : <>
              {header()}
              <div className="grid-panel-content">
                {panel.kind === 'fundamentals' ? <MetricsPanel symbol={panelSymbol} data={market} update={updateMarket} />
                  : panel.kind === 'notes' ? <NotesPanel symbol={panelSymbol} data={market} selectSymbol={panelSelectSymbol} update={updateMarket} />
                  : calculatorSettings ? <PositionSizePanel market={market} settings={calculatorSettings}
                    update={changes => apply({ type: 'update-position-size', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, changes })} />
                  : watchlist ? <WatchlistPanel apply={apply} tableSize={size} sidebarSize={sidebarSize}
                    floating={popup?.mode === 'floating'} data={market} symbol={panelSymbol}
                    selectSymbol={panelSelectSymbol} update={updateMarket} />
                  : <p className="grid-panel-placeholder">{content}</p>}
              </div>
            </>}
            {!joined && !popup && RESIZE_EDGES.map(edge => <button key={edge} type="button" className={`grid-panel-resize grid-panel-resize-${edge}`}
              aria-label={`Resize ${title} ${EDGE_LABELS[edge]}`} {...grid.resizeHandleProps(panel.id, edge)} />)}
          </article>;
          return popup?.mode === 'window' ? createPortal(article, popup.host, panel.id) : article;
        })}
        {joinedResize.dividers.map(divider => {
          if (panelPopups.popups.has(divider.before) || panelPopups.popups.has(divider.after)) return null;
          const { id, axis, position, start, end } = divider;
          const vertical = axis === 'x';
          const rect = vertical ? { id, x: position, y: start, w: 0, h: end - start }
            : { id, x: start, y: position, w: end - start, h: 0 };
          const before = panels.find(panel => panel.id === divider.before)!;
          const after = panels.find(panel => panel.id === divider.after)!;
          return <button key={id} type="button" className="joined-panel-divider" data-axis={axis}
            aria-label={`Resize divider between ${before.title ?? appName(before.kind)} and ${after.title ?? appName(after.kind)}`}
            style={{ ...grid.position(rect), ...(vertical ? { width: 10 } : { height: 10 }) }} {...joinedResize.handleProps(divider, grid.rowHeight)} />;
        })}
        {grid.preview && <div className="grid-preview" data-invalid={grid.preview.invalid || undefined} style={grid.position(grid.preview.rect)}
          aria-hidden="true">{appName(grid.preview.rect.kind)}</div>}
      </section>
    </div>
    {catalogOpen && <AppsCatalog apps={apps} preferences={catalogPreferences} layout={layout} onPreference={onPreference} onAdd={add}
      onCreate={app => apply({ type: 'create-catalog-app', app })}
      onDelete={kind => apply({ type: 'delete-catalog-app', kind })} onClose={closeCatalog}
      onMove={(kind, from, to, insertion) => apply({ type: 'move-catalog-app', kind, from, to, insertion })}
      onSetExpanded={(section, expanded) => apply({ type: 'set-catalog-section', section, expanded })}
      onDragStart={startCatalogDrag} onDragEnd={() => setInsertion(undefined)} />}
  </>;
}
