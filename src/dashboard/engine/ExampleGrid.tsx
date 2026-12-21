import { useState, type CSSProperties } from 'react'
import { addPanel, newPanelPlacement, RESIZE_EDGES, type GridRect, type ResizeEdge } from './core.ts'
import { useGridGestures } from './useGridGestures.ts'

/**
 * Exemplo mínimo e sem estilo de como ligar o motor. Serve de referência: a aplicação troca a marcação,
 * o visual, o catálogo de apps e a persistência, e mantém as ligações (`containerRef`, `containerProps`,
 * `items`, `preview`, `moveHandleProps`, `resizeHandleProps`, `position`).
 */

export interface ExamplePanel extends GridRect {
  title: string
}

/** Onde fica cada alça de redimensionar, dentro do painel. */
const HANDLE: Record<ResizeEdge, CSSProperties> = {
  n: { top: 0, left: 8, right: 8, height: 6, cursor: 'ns-resize' },
  s: { bottom: 0, left: 8, right: 8, height: 6, cursor: 'ns-resize' },
  e: { right: 0, top: 8, bottom: 8, width: 6, cursor: 'ew-resize' },
  w: { left: 0, top: 8, bottom: 8, width: 6, cursor: 'ew-resize' },
  ne: { top: 0, right: 0, width: 10, height: 10, cursor: 'nesw-resize' },
  nw: { top: 0, left: 0, width: 10, height: 10, cursor: 'nwse-resize' },
  se: { bottom: 0, right: 0, width: 10, height: 10, cursor: 'nwse-resize' },
  sw: { bottom: 0, left: 0, width: 10, height: 10, cursor: 'nesw-resize' },
}

const STATE_OUTLINE = { origin: '1px dashed gray', resize: '2px solid royalblue', displaced: '2px solid goldenrod' }

export function ExampleGrid({ initial, onSave }: { initial: ExamplePanel[]; onSave?: (panels: ExamplePanel[]) => void }) {
  const [panels, setPanels] = useState(initial)
  const save = (next: ExamplePanel[]) => {
    setPanels(next)
    onSave?.(next)
  }
  const grid = useGridGestures({ panels, onChange: save })

  const add = () => {
    const placement = newPanelPlacement(panels, 6, 6)
    if (!placement) return
    const { rect, split } = placement
    save(addPanel(panels, { id: crypto.randomUUID(), title: 'New app', ...rect }, split))
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <button type="button" onClick={add}>Add app</button>
      {/* A área rolável define a altura visível; o contêiner da grade fica dentro dela. */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <section ref={grid.containerRef} aria-label="Grid" data-gesture={grid.gesture} style={grid.containerStyle} {...grid.containerProps}>
          {grid.items.map(({ panel, rect, state }) => (
            <article key={panel.id} aria-label={panel.title} data-state={state}
              style={{ ...grid.position(rect), border: '1px solid #ccc', outline: state ? STATE_OUTLINE[state] : undefined, opacity: state === 'origin' ? 0.3 : 1 }}>
              <header style={{ display: 'flex', gap: 4 }}>
                <button type="button" aria-label={`Move ${panel.title}`} style={{ cursor: 'grab' }} {...grid.moveHandleProps(panel.id)}>⠿</button>
                <strong>{panel.title}</strong>
                <button type="button" aria-label={`Remove ${panel.title}`} onClick={() => save(panels.filter((entry) => entry.id !== panel.id))}>×</button>
              </header>
              {RESIZE_EDGES.map((edge) => (
                <button key={edge} type="button" aria-label={`Resize ${panel.title} ${edge}`}
                  style={{ position: 'absolute', padding: 0, border: 0, background: 'transparent', ...HANDLE[edge] }}
                  {...grid.resizeHandleProps(panel.id, edge)} />
              ))}
            </article>
          ))}
          {grid.preview && (
            <div aria-hidden="true" data-invalid={grid.preview.invalid || undefined}
              style={{ ...grid.position(grid.preview.rect), pointerEvents: 'none', border: grid.preview.invalid ? '1px dashed gray' : '1px solid royalblue' }} />
          )}
        </section>
      </div>
    </div>
  )
}
