import { useCallback, startTransition, useMemo, useOptimistic, useState, type DragEvent, type MouseEvent } from 'react';
import { AddAppsButton } from '../AddAppsButton.tsx';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import type { DashboardPanel, LocatedDashboard } from '../workspace.ts';
import { AppsCatalog } from './AppsCatalog.tsx';
import { DEMO_MARKET, recordWatchlistHistory, watchLocalDate } from './marketData.ts';
import { FundamentalsPanel, NotesPanel } from './MarketPanels.tsx';
import type { UpdateMarket } from './MarketPanels.tsx';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import { WatchlistSideAction } from './WatchlistDivider.tsx';
import { PanelHeader } from './PanelHeader.tsx';
import { appsWithCustomEntries } from './catalog.ts';
import type { CatalogApp, CatalogEntry, CatalogPreferences } from './catalog.ts';
import { addPanel, GRID_PANEL_DRAG, newPanelPlacement, RESIZE_EDGES, useGridGestures, type ResizeEdge } from './engine/index.ts';

const NO_PANELS: DashboardPanel[] = [];
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'pela borda de cima', s: 'pela borda de baixo', e: 'pela borda direita', w: 'pela borda esquerda',
  ne: 'pelo canto superior direito', nw: 'pelo canto superior esquerdo', se: 'pelo canto inferior direito', sw: 'pelo canto inferior esquerdo',
};

/** Grade de painéis e catálogo de Add Apps. */
export function DashboardGrid({ dashboard, apply, catalogAnchor, onCatalog, onToggleCatalog, customApps, catalogPreferences }: {
  dashboard: LocatedDashboard;
  apply: ApplyAction;
  catalogAnchor: HTMLElement | null;
  customApps?: CatalogEntry[];
  catalogPreferences?: CatalogPreferences;
  onCatalog: (anchor: HTMLElement | null) => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [panels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  const market = dashboard.marketData ?? DEMO_MARKET;
  const symbol = market.symbol ?? null;
  const updateMarket: UpdateMarket = useCallback(update => apply({
    type: 'update-market-data', folderId: dashboard.folderId, id: dashboard.id,
    update: current => recordWatchlistHistory(update(current), watchLocalDate()),
  }), [apply, dashboard.folderId, dashboard.id]);
  const selectSymbol = (symbol: string) => void updateMarket(current => current.symbol === symbol ? current : { ...current, symbol });
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const [watchlistMenu, setWatchlistMenu] = useState<(MenuAnchor<HTMLElement> & { panelId: string }) | null>(null);
  const apps = useMemo(() => appsWithCustomEntries(customApps), [customApps]);
  const byKind = useMemo(() => new Map(apps.map(app => [app.kind, app])), [apps]);
  const appName = (kind: string) => byKind.get(kind)?.name ?? kind;
  const catalogOpen = catalogAnchor !== null;

  const save = (next: DashboardPanel[]) => startTransition(async () => {
    showPanels(next);
    await apply({ type: 'set-dashboard-panels', folderId: dashboard.folderId, id: dashboard.id, panels: next });
  });
  // Como no DeepVue: 6 px entre painéis e 3 px entre o painel e a borda da grade.
  const grid = useGridGestures({ panels, onChange: save, insertion, gap: 6 });

  function closeCatalog() {
    const opener = catalogAnchor?.isConnected ? catalogAnchor : document.querySelector<HTMLElement>('.topbar-add-apps');
    opener?.focus();
    onCatalog(null);
  }

  function add(app: CatalogApp) {
    const { rect, split } = newPanelPlacement(panels, app.w, app.h);
    save(addPanel(panels, { id: crypto.randomUUID(), kind: app.kind, ...rect }, split));
  }

  function startCatalogDrag(event: DragEvent<HTMLButtonElement>, app: CatalogApp) {
    const panel = { id: crypto.randomUUID(), kind: app.kind, x: 0, y: 0, w: app.w, h: app.h };
    event.dataTransfer.setData(GRID_PANEL_DRAG, panel.id);
    event.dataTransfer.effectAllowed = 'copyMove';
    setInsertion(panel);
  }

  return <>
    {/* The scrollable viewport sets the row height; the grid container must be its direct child. */}
    <div className="dashboard-grid-viewport" data-catalog-open={catalogOpen || undefined}>
      <section ref={grid.containerRef} className="dashboard-grid" aria-label={`Painéis de ${dashboard.name}`}
        data-gesture={grid.gesture} style={grid.containerStyle} {...grid.containerProps}>
        {!panels.length && !grid.adding && <div className="dashboard-grid-empty">
          <AddAppsButton placement="empty-dashboard" expanded={catalogOpen} onOpen={onToggleCatalog} />
        </div>}
        {grid.items.map(({ panel, rect, state }) => {
          const app = byKind.get(panel.kind);
          const name = app?.name ?? panel.kind;
          const title = panel.title ?? name;
          const content = app ? `${title} em construção` : `App "${panel.kind}" indisponível`;
          return <article key={panel.id} className="grid-panel" data-kind={panel.kind} aria-label={title} data-state={state} style={grid.position(rect)}
            onContextMenu={panel.kind === 'watchlist' ? event => {
              if (event.defaultPrevented) { setWatchlistMenu(null); return; }
              if (!(event.target instanceof Element)) return;
              event.preventDefault();
              if (event.target.closest('.action-menu')) return;
              const anchor = event.target.closest<HTMLElement>('button, input, [tabindex]') ??
                (event.target instanceof HTMLElement ? event.target : event.currentTarget);
              const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined;
              setWatchlistMenu({ panelId: panel.id, anchor, point });
            } : undefined}>
            <PanelHeader title={title} appName={name} content={content} move={grid.moveHandleProps(panel.id)}
              onDelete={() => save(panels.filter(item => item.id !== panel.id))}
              onRename={title => save(panels.map(item => {
                if (item.id !== panel.id) return item;
                const { title: _, ...rest } = item;
                return title ? { ...rest, title } : rest;
              }))} />
            <div className="grid-panel-content">
              {panel.kind === 'fundamentals' ? <FundamentalsPanel symbol={symbol} />
                : panel.kind === 'notes' ? <NotesPanel symbol={symbol} notes={market.notes} selectSymbol={selectSymbol} update={updateMarket} />
                : panel.kind === 'watchlist' ? <WatchlistPanel data={market} symbol={symbol} selectSymbol={selectSymbol} update={updateMarket} />
                : <p className="grid-panel-placeholder">{panel.kind === 'chart' && symbol ? `${symbol} · Gráfico em breve` : content}</p>}
            </div>
            {panel.kind === 'watchlist' && watchlistMenu?.panelId === panel.id && <ActionMenu {...watchlistMenu} alignEnd
              label="Posição do menu de pastas e watchlists" onClose={() => setWatchlistMenu(null)}>
              <WatchlistSideAction onRight={market.treeOnRight === true} update={updateMarket} onClose={() => setWatchlistMenu(null)} />
            </ActionMenu>}
            {RESIZE_EDGES.map(edge => <button key={edge} type="button" className={`grid-panel-resize grid-panel-resize-${edge}`}
              aria-label={`Redimensionar ${title} ${EDGE_LABELS[edge]}`} {...grid.resizeHandleProps(panel.id, edge)} />)}
          </article>;
        })}
        {grid.preview && <div className="grid-preview" data-invalid={grid.preview.invalid || undefined} style={grid.position(grid.preview.rect)}
          aria-hidden="true">{appName(grid.preview.rect.kind)}</div>}
      </section>
    </div>
    {catalogOpen && <AppsCatalog apps={apps} preferences={catalogPreferences} onAdd={add}
      onCreate={app => apply({ type: 'create-catalog-app', app })}
      onDelete={kind => apply({ type: 'delete-catalog-app', kind })} onClose={closeCatalog}
      onMove={(kind, from, to, insertion) => apply({ type: 'move-catalog-app', kind, from, to, insertion })}
      onSetExpanded={(section, expanded) => apply({ type: 'set-catalog-section', section, expanded })}
      onDragStart={startCatalogDrag} onDragEnd={() => setInsertion(undefined)} />}
  </>;
}
