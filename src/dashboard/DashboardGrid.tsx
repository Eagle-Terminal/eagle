import { dashboardScale } from '../appearance.ts';
import { lazy, Suspense, useCallback, startTransition, useMemo, useOptimistic, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreActionsButton } from '../ActionMenu.tsx';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, withDefaultActions } from '../chart/chartSettings.ts';
import { historyPilot, historySearch } from '../chart/historyPilot.ts';
import { ChartSyncGroup } from '../chart/chartSync.ts';
import type { ChartLibrary } from '../chart/chartSettings.ts';
import type { ChartHeaderControls } from '../chart/ChartPanel.tsx';
import type { ChartCompany } from '../chart/chartInfo.ts';
import { AddAppsButton } from '../AddAppsButton.tsx';
import { useAssetNames } from '../useAssetNames.ts';
import { handleUndoShortcut } from '../useWorkspace.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { Action, DashboardPanel, LocatedDashboard, PanelSize } from '../workspace.ts';
import { AppsCatalog } from './AppsCatalog.tsx';
import { DEFAULT_LINK_COLOR, DEFAULT_MARKET, recordWatchlistHistory, watchLocalDate } from './marketData.ts';
import type { MarketData, UpdateMarket, WatchFlag } from './marketData.ts';
import { MetricsPanel } from './MetricsPanel.tsx';
import { ChartComparison } from './MarketChart.tsx';
import { NotesPanel } from './NotesPanel.tsx';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import { usePanelPopups } from './usePanelPopups.ts';
import { closestGap, panelGaps } from './engine/joinedDividers.ts';
import type { JoinedDivider } from './engine/joinedDividers.ts';
import { useJoinedResize } from './useJoinedResize.ts';
import { SeparatorActions } from './SeparatorActions.tsx';
import type { SeparatorOrientation } from './SeparatorActions.tsx';
import { PanelHeader } from './PanelHeader.tsx';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';
import { appsWithCustomEntries } from './catalog.ts';
import type { CatalogApp, CatalogEntry, CatalogPreferences } from './catalog.ts';
import { addPanel, DEFAULT_GRID, GRID_PANEL_DRAG, newPanelPlacement, RESIZE_EDGES, useGridGestures, type ResizeEdge } from './engine/index.ts';

const ChartPanel = lazy(() => import('../chart/ChartPanel.tsx'));

const separatorAxis = (panel: DashboardPanel) => panel.separatorOrientation === 'vertical' ? 'x' : 'y';

function separatorGap(panel: DashboardPanel, gaps: readonly JoinedDivider[]) {
  const axis = separatorAxis(panel);
  return gaps.find(gap => gap.axis === axis && gap.id === panel.separatorBetween) ?? closestGap(panel, axis, gaps);
}

const NO_PANELS: DashboardPanel[] = [];
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'from the top edge', s: 'from the bottom edge', e: 'from the right edge', w: 'from the left edge',
  ne: 'from the top-right corner', nw: 'from the top-left corner', se: 'from the bottom-right corner', sw: 'from the bottom-left corner',
};

/** Grade de painéis e catálogo de Add Apps. */
export function DashboardGrid({ dashboard, apply, undo, catalogAnchor, onCatalog, onToggleCatalog, customApps, catalogPreferences, chartLibrary = DEFAULT_CHART_LIBRARY, layout = DEFAULT_PREFERENCES, onPreference, onOpenAppPage, themeSettings }: {
  dashboard: LocatedDashboard;
  apply: ApplyAction;
  undo?: () => Promise<boolean>;
  catalogAnchor: HTMLElement | null;
  customApps?: CatalogEntry[];
  catalogPreferences?: CatalogPreferences;
  chartLibrary?: ChartLibrary;
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: (key: DashboardPreference, value: boolean, scope: PreferenceScope) => void;
  onCatalog: (anchor: HTMLElement | null) => void;
  themeSettings: ReactNode;
  onOpenAppPage: (page: 'builder' | 'public-library') => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [panels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  const market = dashboard.marketData ?? DEFAULT_MARKET;
  const symbol = market.symbol ?? null;
  const updateMarket: UpdateMarket = useCallback((update, options) => apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id, ...options,
    update: current => recordWatchlistHistory(update(current), watchLocalDate()),
  }), [apply, dashboard.folderId, dashboard.id]);
  const selectSymbol = (symbol: string) => void updateMarket(current => current.symbol === symbol ? current : { ...current, symbol }, { undoable: false });
  const chartSync = useMemo(() => new ChartSyncGroup(), [dashboard.id]);
  const chartCount = panels.filter(panel => panel.kind === 'chart').length;
  const assetNames = useAssetNames(historyPilot && (chartCount > 0 || panels.some(panel => panel.kind === 'watchlist')));
  const chartSymbols = useMemo(() => {
    const companies = market.companies ?? {};
    if (historyPilot) return historySearch.map(item => ({ ...item, name: assetNames[item.ticker], theme: companies[item.ticker]?.theme }));
    const tickers = new Set<string>([
      ...market.lists.flatMap(list => list.symbols),
      ...Object.keys(market.watchMetrics ?? {}),
      ...Object.keys(companies),
    ]);
    return [...tickers].sort().map(ticker => ({ ticker, theme: companies[ticker]?.theme }));
  }, [assetNames, market.lists, market.watchMetrics, market.companies]);
  // Empresa do ativo para a marca d'água do gráfico. O Eagle não guarda nome de empresa;
  // Industry vem do tema e Type da classe do ativo, que são os campos equivalentes aqui.
  const chartCompany = (data: MarketData, ticker: string | null): ChartCompany | undefined => {
    const info = ticker ? data.companies?.[ticker] : undefined;
    return info && { description: info.history, sector: info.sector, industry: info.theme, type: info.assetClass };
  };
  // Grupos de link por cor: o grupo amarelo (padrão) usa `symbol`; as demais cores usam `linkSymbols`.
  const symbolFor = (color: WatchFlag): string | null =>
    (color === DEFAULT_LINK_COLOR ? market.symbol : market.linkSymbols?.[color]) ?? null;
  const selectSymbolFor = (color: WatchFlag) => (symbol: string) => void updateMarket(current => {
    if (color === DEFAULT_LINK_COLOR) return current.symbol === symbol ? current : { ...current, symbol };
    return current.linkSymbols?.[color] === symbol ? current
      : { ...current, linkSymbols: { ...current.linkSymbols, [color]: symbol } };
  }, { undoable: false });
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const [separatorMenu, setSeparatorMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const apps = useMemo(() => appsWithCustomEntries(customApps), [customApps]);
  const byKind = useMemo(() => new Map(apps.map(app => [app.kind, app])), [apps]);
  const appName = (kind: string) => byKind.get(kind)?.name ?? kind;
  const catalogOpen = catalogAnchor !== null;
  const { joined, verticalScroll } = layout;
  const panelPopups = usePanelPopups(panels.map(panel => panel.id));

  const gaps = useMemo(() => panelGaps(panels.filter(panel => !panelPopups.popups.has(panel.id))), [panels, panelPopups.popups]);
  const save = (next: DashboardPanel[], presentation?: Extract<Action, { type: 'set-dashboard-panels' }>['presentation']) => startTransition(async () => {
    const nextGaps = panelGaps(next);
    next = next.map(panel => {
      if (panel.kind !== 'separator') return panel;
      const previous = panels.find(item => item.id === panel.id);
      if (!previous || previous === panel ||
        (previous.x === panel.x && previous.y === panel.y && previous.w === panel.w && previous.h === panel.h &&
          previous.separatorOrientation === panel.separatorOrientation)) return panel;
      return { ...panel, separatorBetween: closestGap(panel, separatorAxis(panel), nextGaps)?.id };
    });
    showPanels(next);
    await apply({ type: 'set-dashboard-panels', folderId: dashboard.folderId, id: dashboard.id, panels: next, presentation });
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

  const selectableGaps = joined ? joinedResize.dividers : gaps;
  const joinedHighlights = new Set(joined ? panels.filter(panel => panel.kind === 'separator')
    .map(panel => separatorGap(panel, joinedResize.dividers)?.id) : []);
  const selectedSeparator = separatorMenu && panels.find(panel => panel.id === separatorMenu.id);

  function rotateSeparator(panel: DashboardPanel, orientation: SeparatorOrientation) {
    const w = Math.min(DEFAULT_GRID.columns, panel.h);
    const h = Math.min(grid.rows, panel.w);
    if (!gaps.some(gap => gap.axis === (orientation === 'vertical' ? 'x' : 'y'))) return;
    save(panels.map(item => item.id === panel.id ? { ...item, separatorOrientation: orientation, w, h,
      x: Math.min(item.x, DEFAULT_GRID.columns - w), y: Math.min(item.y, grid.rows - h) } : item));
  }

  function add(app: CatalogApp) {
    if (app.kind === 'separator') {
      const gap = selectableGaps.find(candidate => !panels.some(panel => panel.kind === 'separator' && separatorGap(panel, selectableGaps)?.id === candidate.id))
        ?? selectableGaps[0];
      if (!gap) return;
      const vertical = gap.axis === 'x';
      const w = vertical ? 1 : Math.max(1, gap.end - gap.start);
      const h = vertical ? Math.max(1, gap.end - gap.start) : 1;
      const x = vertical ? Math.min(DEFAULT_GRID.columns - 1, Math.floor(gap.position)) : gap.start;
      const y = vertical ? gap.start : Math.min(grid.rows - 1, Math.floor(gap.position));
      save([...panels, { id: crypto.randomUUID(), kind: app.kind, overlay: true, separatorBetween: gap.id,
        separatorOrientation: vertical ? 'vertical' : 'horizontal', x, y, w, h }]);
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

  function linePosition(panel: DashboardPanel, gap: JoinedDivider) {
    const vertical = gap.axis === 'x';
    const length = Math.min(vertical ? panel.h : panel.w, gap.end - gap.start);
    const start = Math.max(gap.start, Math.min(gap.end - length, vertical ? panel.y : panel.x));
    const percent = (columns: number) => columns / DEFAULT_GRID.columns * 100 + '%';
    return vertical ? {
      left: percent(gap.position), top: start * grid.rowHeight, width: 6, height: length * grid.rowHeight,
    } : {
      left: percent(start), top: gap.position * grid.rowHeight, width: percent(length), height: 6,
    };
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
            if (joined) return null;
            const current = state === 'resize' ? { ...panel, separatorBetween: undefined } : { ...panel, ...rect };
            const gap = separatorGap(current, gaps);
            if (!gap) return null;
            const active = separatorMenu?.id === panel.id;
            const orientation = panel.separatorOrientation ?? 'horizontal';
            return <article key={panel.id} className="dashboard-grid-separator" style={linePosition(current, gap)} data-state={state} data-orientation={orientation}
              aria-label="Separator" data-kind="separator">
              <hr aria-label="Dashboard separator" aria-orientation={orientation} />
              <button type="button" className="separator-move" aria-label="Move separator" {...grid.moveHandleProps(panel.id)} />
              {(orientation === 'vertical' ? ['n', 's'] as const : ['w', 'e'] as const).map(edge => <button key={edge} type="button"
                className={`grid-panel-resize grid-panel-resize-${edge}`} aria-label={`Resize separator ${EDGE_LABELS[edge]}`}
                {...grid.resizeHandleProps(panel.id, edge)} />)}
              <MoreActionsButton label="Separator options" expanded={active} onClick={event => {
                setSeparatorMenu(active ? undefined : { id: panel.id, anchor: event.currentTarget });
              }} />
            </article>;
          }
          const app = byKind.get(panel.kind);
          const name = app?.name ?? panel.kind;
          const title = panel.kind === 'chart' ? name : panel.title ?? name;
          const content = app ? `${title} under construction` : `App "${panel.kind}" unavailable`;
          const size = panel.size ?? (panel.large ? 'large' : 'normal');
          const watchlist = panel.kind === 'watchlist';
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
          const popup = panelPopups.popups.get(panel.id);
          const floating = popup?.mode === 'floating' ? panelPopups.floatingHandlers(panel.id, popup) : undefined;
          const scale = dashboardScale(document);
          const style = popup?.mode === 'window' ? undefined : popup?.mode === 'floating'
            ? { left: popup.left / scale, top: popup.top / scale, width: popup.width / scale, height: popup.height / scale,
                zIndex: 10 + [...panelPopups.popups.keys()].indexOf(panel.id) }
            : grid.position(rect);
          const header = (controls?: ChartHeaderControls) => <PanelHeader title={title} appName={name} chartTools={controls}
              color={linkColor} onColor={setPanelColor}
              onPopup={(mode, anchor) => panelPopups.open(panel.id, title, mode, anchor)}
              onDock={popup ? () => panelPopups.dock(panel.id) : undefined}
              move={floating?.move ?? (joined || popup ? undefined : grid.moveHandleProps(panel.id))} size={size}
              onSize={watchlist ? size => setWatchlistSize('table', size) : joined ? undefined :
                size => save(panels.map(item => item.id === panel.id ? { ...item, size, large: undefined } : item), { panelId: panel.id, size })}
              sidebarSize={watchlist ? { size: sidebarSize, setSize: size => setWatchlistSize('sidebar', size) } : undefined}
              settingsAction={watchlist ? <><button type="button" role="menuitem" tabIndex={-1} onClick={() => {
                void updateMarket(current => ({ ...current, treeOnRight: !current.treeOnRight }));
              }}>Move sidebar to the {market.treeOnRight ? 'left' : 'right'}</button>
              <button type="button" role="menuitemcheckbox" aria-checked={Boolean(market.treeResizable)} tabIndex={-1}
                onClick={() => void updateMarket(current => ({ ...current, treeResizable: !current.treeResizable }))}>Resize sidebar by dragging</button></> : undefined}
              onDelete={joined ? undefined : () => { panelPopups.dock(panel.id); save(panels.filter(item => item.id !== panel.id)); }}
              onRename={panel.kind === 'chart' ? undefined : title => save(panels.map(item => {
                if (item.id !== panel.id) return item;
                const { title: _, ...rest } = item;
                return title ? { ...rest, title } : rest;
              }), { panelId: panel.id, title })} />;
          const article = <article key={panel.id} className="grid-panel" data-kind={panel.kind} data-size={size}
            onKeyDown={popup?.mode === 'window' && undo ? event => handleUndoShortcut(event.nativeEvent, undo) : undefined}
            aria-label={title} data-state={state} data-popup={popup?.mode} style={style}
            onPointerDownCapture={floating?.raise} onPointerMove={floating?.onPointerMove} onPointerUp={floating?.finish}
            onLostPointerCapture={floating?.finish} onPointerCancel={floating?.finish}>
            {panel.kind === 'chart' ? <Suspense fallback={<>{header()}<p className="grid-panel-placeholder" role="status">Loading chart…</p></>}>
              <ChartPanel symbol={panelSymbol} header={header} settings={panel.chartSettings ?? DEFAULT_CHART} library={withDefaultActions(chartLibrary)}
                panelId={panel.id} size={size} selectSymbol={panelSelectSymbol} searchSymbols={chartSymbols} syncGroup={chartSync} syncSettings={dashboard.chartSync}
                company={chartCompany(market, panelSymbol)}
                fundamentals={panelSymbol ? market.fundamentals?.[panelSymbol] : undefined}
                setSync={chartCount > 1 ? (key, enabled) => void apply({ type: 'set-chart-sync', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, key, enabled }) : undefined}
                applyToDashboard={chartCount > 1 ? section => void apply({ type: 'apply-chart-appearance', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, section }) : undefined}
                update={(update, symbol) => apply({ type: 'update-chart-settings', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, update, symbol })}
                views={panel.chartView}
                saveView={view => void apply({ type: 'set-chart-view', folderId: dashboard.folderId, id: dashboard.id, panelId: panel.id, view })}
                updateLibrary={update => void apply({ type: 'update-chart-library', update })} />
            </Suspense> : <>
              {header()}
              <div className="grid-panel-content">
                {panel.kind === 'fundamentals' ? <MetricsPanel symbol={panelSymbol} data={market} update={updateMarket} />
                  : panel.kind === 'notes' ? <NotesPanel symbol={panelSymbol} data={market} selectSymbol={panelSelectSymbol} update={updateMarket} />
                  : watchlist ? <WatchlistPanel apply={apply} tableSize={size} sidebarSize={sidebarSize}
                    floating={popup?.mode === 'floating'} data={market} symbol={panelSymbol} assetCatalog={chartSymbols} linkColor={linkColor}
                    selectSymbol={panelSelectSymbol} update={updateMarket} />
                  : <p className="grid-panel-placeholder">{content}</p>}
              </div>
            </>}
            {panel.kind === 'chart' && panelSymbol && market.comparisonSymbols?.some(ticker => ticker !== panelSymbol) &&
              <div className="market-chart-content"><ChartComparison data={market} primary={panelSymbol} /></div>}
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
            data-highlighted={joinedHighlights.has(id) || undefined}
            aria-label={`Resize divider between ${before.title ?? appName(before.kind)} and ${after.title ?? appName(after.kind)}`}
            style={{ ...grid.position(rect), ...(vertical ? { width: 10 } : { height: 10 }) }} {...joinedResize.handleProps(divider, grid.rowHeight)} />;
        })}
        {grid.preview?.rect.kind === 'separator' && !joined && (() => {
          const candidate = grid.preview.rect;
          const gap = closestGap(candidate, separatorAxis(candidate), gaps);
          return gap && <div className="dashboard-grid-separator" data-orientation={candidate.separatorOrientation ?? 'horizontal'}
            style={linePosition(candidate, gap)} aria-hidden="true"><hr /></div>;
        })()}
        {grid.preview && grid.preview.rect.kind !== 'separator' && <div className="grid-preview" data-invalid={grid.preview.invalid || undefined} style={grid.position(grid.preview.rect)}
          aria-hidden="true">{appName(grid.preview.rect.kind)}</div>}
      </section>
    </div>
    {separatorMenu && selectedSeparator && <SeparatorActions anchor={separatorMenu.anchor} label="Separator actions"
      orientation={selectedSeparator.separatorOrientation ?? 'horizontal'} canRotate={direction => gaps.some(gap => gap.axis === (direction === 'vertical' ? 'x' : 'y'))}
      onRotate={direction => rotateSeparator(selectedSeparator, direction)}
      onDelete={() => save(panels.filter(panel => panel.id !== selectedSeparator.id))} onClose={() => setSeparatorMenu(undefined)} />}
    {catalogOpen && <AppsCatalog onAddSeparator={selectableGaps.length ? () => add(byKind.get('separator')!) : undefined} themeSettings={themeSettings} onOpenAppPage={onOpenAppPage} apps={apps} preferences={catalogPreferences} layout={layout} onPreference={onPreference} onAdd={add}
      onDelete={kind => apply({ type: 'delete-catalog-app', kind })} onClose={closeCatalog}
      onMove={(kind, from, to, insertion) => apply({ type: 'move-catalog-app', kind, from, to, insertion })}
      onSetExpanded={(section, expanded) => apply({ type: 'set-catalog-section', section, expanded })}
      onDragStart={startCatalogDrag} onDragEnd={() => setInsertion(undefined)} />}
  </>;
}
