import { dashboardScale } from '../appearance.ts';
import { useCallback, startTransition, useMemo, useOptimistic, useState, type DragEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { MoreActionsButton } from '../ActionMenu.tsx';
import { AddAppsButton } from '../AddAppsButton.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import type { DashboardPanel, LocatedDashboard, PanelSize } from '../workspace.ts';
import { AppsCatalog } from './AppsCatalog.tsx';
import { recordWatchlistHistory, watchLocalDate } from './marketData.ts';
import { PREVIEW_MARKET, withPreviewData } from './marketPreview.ts';
import type { UpdateMarket } from './marketData.ts';
import { MetricsPanel } from './MetricsPanel.tsx';
import { NotesPanel } from './NotesPanel.tsx';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import { usePanelPopups } from './usePanelPopups.ts';
import { useJoinedResize } from './useJoinedResize.ts';
import { SeparatorActions } from './SeparatorActions.tsx';
import type { SeparatorOrientation } from './SeparatorActions.tsx';
import { PanelHeader } from './PanelHeader.tsx';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';
import { appsWithCustomEntries } from './catalog.ts';
import type { CatalogApp, CatalogEntry, CatalogPreferences } from './catalog.ts';
import { addPanel, DEFAULT_GRID, GRID_PANEL_DRAG, newPanelPlacement, RESIZE_EDGES, useGridGestures, type ResizeEdge } from './engine/index.ts';

const NO_PANELS: DashboardPanel[] = [];
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'from the top edge', s: 'from the bottom edge', e: 'from the right edge', w: 'from the left edge',
  ne: 'from the top-right corner', nw: 'from the top-left corner', se: 'from the bottom-right corner', sw: 'from the bottom-left corner',
};

/** Grade de painéis e catálogo de Add Apps. */
export function DashboardGrid({ dashboard, apply, catalogAnchor, onCatalog, onToggleCatalog, customApps, catalogPreferences, layout = DEFAULT_PREFERENCES, onPreference, onOpenAppPage, onThemes }: {
  dashboard: LocatedDashboard;
  apply: ApplyAction;
  catalogAnchor: HTMLElement | null;
  customApps?: CatalogEntry[];
  catalogPreferences?: CatalogPreferences;
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: (key: DashboardPreference, value: boolean, scope: PreferenceScope) => void;
  onCatalog: (anchor: HTMLElement | null) => void;
  onThemes: () => void;
  onOpenAppPage: (page: 'builder' | 'public-library') => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [panels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  const market = useMemo(() => dashboard.marketData ? withPreviewData(dashboard.marketData) : PREVIEW_MARKET, [dashboard.marketData]);
  const symbol = market.symbol ?? null;
  const updateMarket: UpdateMarket = useCallback(update => apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id,
    update: current => recordWatchlistHistory(update(withPreviewData(current)), watchLocalDate()),
  }), [apply, dashboard.folderId, dashboard.id]);
  const selectSymbol = (symbol: string) => void updateMarket(current => current.symbol === symbol ? current : { ...current, symbol });
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const [separatorMenu, setSeparatorMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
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

  const selectedSeparator = separatorMenu && panels.find(panel => panel.id === separatorMenu.id);

  function rotateSeparator(panel: DashboardPanel, orientation: SeparatorOrientation) {
    const w = Math.min(DEFAULT_GRID.columns, panel.h);
    const h = Math.min(grid.rows, panel.w);
    save(panels.map(item => item.id === panel.id ? { ...item, separatorOrientation: orientation, w, h,
      x: Math.min(item.x, DEFAULT_GRID.columns - w), y: Math.min(item.y, grid.rows - h) } : item));
  }

  function add(app: CatalogApp) {
    if (app.kind === 'separator') {
      const viewport = grid.containerRef.current?.parentElement;
      const scrollRow = Math.round((viewport?.scrollTop ?? 0) / grid.rowHeight);
      const visibleRows = Math.max(1, Math.floor((viewport?.clientHeight || grid.rowHeight * DEFAULT_GRID.rows) / grid.rowHeight));
      const bottom = Math.max(scrollRow, ...panels.map(panel => panel.y + panel.h));
      const y = bottom + app.h <= scrollRow + visibleRows ? bottom : scrollRow;
      save([...panels, { id: crypto.randomUUID(), kind: app.kind, overlay: true, x: 0,
        y: Math.max(0, Math.min(grid.rows - app.h, y)), w: app.w, h: app.h }]);
      return;
    }
    if (joined) return;
    const { rect, split } = newPanelPlacement(panels, app.w, app.h, verticalScroll ? { ...DEFAULT_GRID, rows: grid.rows } : DEFAULT_GRID);
    save(addPanel(panels, { id: crypto.randomUUID(), kind: app.kind, ...rect }, split));
  }

  function startCatalogDrag(event: DragEvent<HTMLButtonElement>, app: CatalogApp) {
    if (joined) return;
    const panel = { id: crypto.randomUUID(), kind: app.kind, x: 0, y: 0, w: app.w, h: app.h };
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
          if (panel.kind === 'separator') {
            const active = separatorMenu?.id === panel.id;
            const orientation = panel.separatorOrientation ?? 'horizontal';
            return <article key={panel.id} className="grid-panel dashboard-grid-separator" style={grid.position(rect)} data-state={state} data-orientation={orientation}
              aria-label="Separator" data-kind="separator">
              <hr aria-label="Dashboard separator" aria-orientation={orientation} />
              <button type="button" className="separator-move" aria-label="Move separator" {...grid.moveHandleProps(panel.id)} />
              {RESIZE_EDGES.map(edge => <button key={edge} type="button"
                className={`grid-panel-resize grid-panel-resize-${edge}`} aria-label={`Resize separator ${EDGE_LABELS[edge]}`}
                {...grid.resizeHandleProps(panel.id, edge)} />)}
              <MoreActionsButton label="Separator options" expanded={active} onClick={event => {
                setSeparatorMenu(active ? undefined : { id: panel.id, anchor: event.currentTarget });
              }} />
            </article>;
          }
          const app = byKind.get(panel.kind);
          const name = app?.name ?? panel.kind;
          const title = panel.title ?? name;
          const content = app ? `${title} under construction` : `App "${panel.kind}" unavailable`;
          const size = panel.size ?? (panel.large ? 'large' : 'normal');
          const watchlist = panel.kind === 'watchlist';
          const sidebarSize = panel.watchlistSidebarSize ?? size;
          const setWatchlistSize = (part: 'table' | 'sidebar', size: PanelSize) => void apply({
            type: 'set-watchlist-size', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, part, size,
          });
          const popup = panelPopups.popups.get(panel.id);
          const floating = popup?.mode === 'floating' ? panelPopups.floatingHandlers(panel.id, popup) : undefined;
          const scale = dashboardScale(document);
          const style = popup?.mode === 'window' ? undefined : popup?.mode === 'floating'
            ? { left: popup.left / scale, top: popup.top / scale, width: popup.width / scale, height: popup.height / scale,
                zIndex: 10 + [...panelPopups.popups.keys()].indexOf(panel.id) }
            : grid.position(rect);
          const article = <article key={panel.id} className="grid-panel" data-kind={panel.kind} data-size={size}
            aria-label={title} data-state={state} data-popup={popup?.mode} style={style}
            onPointerDownCapture={floating?.raise} onPointerMove={floating?.onPointerMove} onPointerUp={floating?.finish}
            onLostPointerCapture={floating?.finish} onPointerCancel={floating?.finish}>
            <PanelHeader title={title} appName={name}
              onPopup={(mode, anchor) => panelPopups.open(panel.id, title, mode, anchor)}
              onDock={popup ? () => panelPopups.dock(panel.id) : undefined}
              move={floating?.move ?? (joined || popup ? undefined : grid.moveHandleProps(panel.id))} size={size}
              onSize={watchlist ? size => setWatchlistSize('table', size) : joined ? undefined :
                size => save(panels.map(item => item.id === panel.id ? { ...item, size, large: undefined } : item))}
              sidebarSize={watchlist ? { size: sidebarSize, setSize: size => setWatchlistSize('sidebar', size) } : undefined}
              settingsAction={watchlist ? <><button type="button" role="menuitem" tabIndex={-1} onClick={() => {
                void updateMarket(current => ({ ...current, treeOnRight: !current.treeOnRight }));
              }}>Move sidebar to the {market.treeOnRight ? 'left' : 'right'}</button>
              <button type="button" role="menuitemcheckbox" aria-checked={Boolean(market.treeResizable)} tabIndex={-1}
                onClick={() => void updateMarket(current => ({ ...current, treeResizable: !current.treeResizable }))}>Resize sidebar by dragging</button></> : undefined}
              onDelete={joined ? undefined : () => { panelPopups.dock(panel.id); save(panels.filter(item => item.id !== panel.id)); }}
              onRename={title => save(panels.map(item => {
                if (item.id !== panel.id) return item;
                const { title: _, ...rest } = item;
                return title ? { ...rest, title } : rest;
              }))} />
            <div className="grid-panel-content">
              {panel.kind === 'fundamentals' ? <MetricsPanel symbol={symbol} data={market} update={updateMarket} />
                : panel.kind === 'notes' ? <NotesPanel symbol={symbol} data={market} selectSymbol={selectSymbol} update={updateMarket} />
                : panel.kind === 'watchlist' ? <WatchlistPanel apply={apply} tableSize={size} sidebarSize={sidebarSize} floating={popup?.mode === 'floating'} data={market} symbol={symbol} selectSymbol={selectSymbol} update={updateMarket} />
                : <p className="grid-panel-placeholder">{panel.kind === 'chart' && symbol ? `${symbol} · Chart coming soon` : content}</p>}
            </div>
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
    {separatorMenu && selectedSeparator && <SeparatorActions anchor={separatorMenu.anchor} label="Separator actions"
      orientation={selectedSeparator.separatorOrientation ?? 'horizontal'} onRotate={direction => rotateSeparator(selectedSeparator, direction)}
      onDelete={() => save(panels.filter(panel => panel.id !== selectedSeparator.id))} onClose={() => setSeparatorMenu(undefined)} />}
    {catalogOpen && <AppsCatalog onAddSeparator={() => add(byKind.get('separator')!)} onThemes={onThemes} onOpenAppPage={onOpenAppPage} apps={apps} preferences={catalogPreferences} layout={layout} onPreference={onPreference} onAdd={add}
      onDelete={kind => apply({ type: 'delete-catalog-app', kind })} onClose={closeCatalog}
      onMove={(kind, from, to, insertion) => apply({ type: 'move-catalog-app', kind, from, to, insertion })}
      onSetExpanded={(section, expanded) => apply({ type: 'set-catalog-section', section, expanded })}
      onDragStart={startCatalogDrag} onDragEnd={() => setInsertion(undefined)} />}
  </>;
}
