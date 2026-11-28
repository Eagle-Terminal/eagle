import { startTransition, useEffect, useLayoutEffect, useMemo, useOptimistic, useRef, useState, type MouseEvent } from 'react';
import { AddAppsButton } from '../AddAppsButton.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import type { DashboardPanel, LocatedDashboard } from '../workspace.ts';
import { APP_CATALOG, catalogApp, type CatalogApp } from './catalog.ts';
import { addPanel, GRID_PANEL_DRAG, newPanelPlacement, RESIZE_EDGES, useGridGestures, type ResizeEdge } from './engine/index.ts';

const NO_PANELS: DashboardPanel[] = [];
const EDGE_LABELS: Record<ResizeEdge, string> = {
  n: 'pela borda de cima', s: 'pela borda de baixo', e: 'pela borda direita', w: 'pela borda esquerda',
  ne: 'pelo canto superior direito', nw: 'pelo canto superior esquerdo', se: 'pelo canto inferior direito', sw: 'pelo canto inferior esquerdo',
};

const appName = (kind: string) => catalogApp(kind)?.name ?? kind;

function PanelContent({ panel }: { panel: DashboardPanel }) {
  const app = catalogApp(panel.kind);
  if (app?.Content) return <app.Content panel={panel} />;
  return <p className="grid-panel-placeholder">{app ? `${app.name} em construção` : `App "${panel.kind}" indisponível`}</p>;
}

/** Grade de painéis de um dashboard criado pelo usuário, com o catálogo de Add Apps. */
export function DashboardGrid({ dashboard, apply, catalogAnchor, onCatalog, onToggleCatalog }: {
  dashboard: LocatedDashboard;
  apply: ApplyAction;
  catalogAnchor: HTMLElement | null;
  onCatalog: (anchor: HTMLElement | null) => void;
  onToggleCatalog: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // Shows the new layout while the save waits for the storage lock, so the panel never jumps back.
  const [panels, showPanels] = useOptimistic(dashboard.panels ?? NO_PANELS);
  const [insertion, setInsertion] = useState<DashboardPanel>();
  const catalog = useRef<HTMLDivElement>(null);
  const catalogOpen = catalogAnchor !== null;

  const save = (next: DashboardPanel[]) => startTransition(async () => {
    showPanels(next);
    await apply({ type: 'set-dashboard-panels', folderId: dashboard.folderId, id: dashboard.id, panels: next });
  });
  const grid = useGridGestures({ panels, onChange: save, insertion });
  // Gestures only move the containers; the content elements stay the same, so the panels stay mounted.
  const contents = useMemo(() => new Map(panels.map(panel => [panel.id, <PanelContent panel={panel} />])), [panels]);

  function closeCatalog() {
    if (catalog.current?.contains(document.activeElement)) {
      const opener = catalogAnchor?.isConnected ? catalogAnchor : document.querySelector<HTMLElement>('.topbar-add-apps');
      opener?.focus();
    }
    onCatalog(null);
  }

  function add(app: CatalogApp) {
    const { rect, split } = newPanelPlacement(panels, app.w, app.h);
    save(addPanel(panels, { id: crypto.randomUUID(), kind: app.kind, ...rect }, split));
    closeCatalog();
  }

  useLayoutEffect(() => {
    const element = catalog.current;
    if (!element || !catalogAnchor) return;
    const anchor = catalogAnchor.getBoundingClientRect();
    const left = anchor.left + anchor.width / 2 - element.offsetWidth / 2;
    element.style.left = `${Math.max(8, Math.min(left, window.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${anchor.bottom + 4}px`;
    element.querySelector<HTMLButtonElement>('.apps-catalog-item')?.focus({ preventScroll: true });
  }, [catalogAnchor]);

  useEffect(() => {
    if (!catalogOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Element && !catalog.current?.contains(target) && !target.closest('.add-apps')) onCatalog(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      closeCatalog();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  });

  return <>
    {/* The scrollable viewport sets the row height; the grid container must be its direct child. */}
    <div className="dashboard-grid-viewport">
      <section ref={grid.containerRef} className="dashboard-grid" aria-label={`Painéis de ${dashboard.name}`}
        data-gesture={grid.gesture} style={grid.containerStyle} {...grid.containerProps}>
        {!panels.length && !grid.adding && <div className="dashboard-grid-empty">
          <AddAppsButton placement="empty-dashboard" expanded={catalogOpen} onOpen={onToggleCatalog} />
        </div>}
        {grid.items.map(({ panel, rect, state }) => {
          const title = appName(panel.kind);
          return <article key={panel.id} className="grid-panel" aria-label={title} data-state={state} style={grid.position(rect)}>
            <header className="grid-panel-header">
              <button type="button" className="grid-panel-grip" aria-label={`Mover ${title}`} title="Arraste para mover · setas do teclado"
                {...grid.moveHandleProps(panel.id)}>
                <svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true">
                  {[2, 7, 12].flatMap(y => [2.5, 7.5].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
                </svg>
              </button>
              <h2>{title}</h2>
              <button type="button" className="close-button grid-panel-remove" aria-label={`Remover ${title}`} title="Remover"
                onClick={() => save(panels.filter(item => item.id !== panel.id))}>×</button>
            </header>
            <div className="grid-panel-content">{contents.get(panel.id)}</div>
            {RESIZE_EDGES.map(edge => <button key={edge} type="button" className={`grid-panel-resize grid-panel-resize-${edge}`}
              aria-label={`Redimensionar ${title} ${EDGE_LABELS[edge]}`} {...grid.resizeHandleProps(panel.id, edge)} />)}
          </article>;
        })}
        {grid.preview && <div className="grid-preview" data-invalid={grid.preview.invalid || undefined} style={grid.position(grid.preview.rect)}
          aria-hidden="true">{appName(grid.preview.rect.kind)}</div>}
      </section>
    </div>
    {catalogOpen && <div ref={catalog} id="apps-catalog" className="apps-catalog" role="dialog" aria-label="Add Apps"
      data-dragging={insertion ? true : undefined}>
      <div className="section-heading"><h2>Apps</h2></div>
      {APP_CATALOG.map(app => <button key={app.kind} type="button" className="apps-catalog-item" draggable
        onClick={() => add(app)}
        onDragStart={event => {
          const panel = { id: crypto.randomUUID(), kind: app.kind, x: 0, y: 0, w: app.w, h: app.h };
          event.dataTransfer.setData(GRID_PANEL_DRAG, panel.id);
          event.dataTransfer.effectAllowed = 'copy';
          setInsertion(panel);
        }}
        onDragEnd={event => {
          setInsertion(undefined);
          if (event.dataTransfer.dropEffect !== 'none') closeCatalog();
        }}>
        <span>{app.name}</span>
        <span className="apps-catalog-size">{app.w}×{app.h}</span>
      </button>)}
      <p className="apps-catalog-hint">Clique para adicionar ou arraste até a grade.</p>
    </div>}
  </>;
}
