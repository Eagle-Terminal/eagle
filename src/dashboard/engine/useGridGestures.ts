import { dashboardScale } from '../../appearance.ts'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { applyGesture, DEFAULT_GRID, gestureTarget, gridRows, placePanel, type GridConfig, type GridGesture, type GridRect, type ResizeEdge } from './core.ts'

/** Tipo do `dataTransfer` usado ao arrastar um painel novo do catálogo para a grade. */
export const GRID_PANEL_DRAG = 'application/x-grid-panel'

/** Passo vertical usado antes de medir a área visível. */
const FALLBACK_ROW_HEIGHT = 28
/** Abaixo disso a grade deixa de caber na altura e passa a rolar. */
const MIN_ROW_HEIGHT = 12
/** Deslocamento mínimo, em px, para um toque na alça virar gesto. */
const DRAG_THRESHOLD = 4

const ARROW_STEP: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

/** Velocidade da rolagem quando o ponteiro para perto da borda da área visível. */
function edgeSpeed(pointer: number, start: number, end: number) {
  const band = Math.min(48, (end - start) / 3)
  if (pointer < start || pointer > end || band <= 0) return 0
  const distance = Math.min(pointer - start, end - pointer)
  if (distance >= band) return 0
  return Math.ceil((1 - distance / band) * 22) * (pointer - start < end - pointer ? -1 : 1)
}

export type GridItemState = 'origin' | 'resize' | 'displaced'

export interface GridItem<T> {
  panel: T
  /** Onde desenhar o painel agora (na prévia, a posição provisória). */
  rect: T
  /** `origin`: painel sendo movido, na posição de partida; `resize`: painel sendo redimensionado; `displaced`: vizinho deslocado pela prévia. */
  state?: GridItemState
}

export interface UseGridGesturesOptions<T extends GridRect> {
  panels: T[]
  /** Recebe a disposição completa, uma vez, ao soltar um gesto válido (ou a cada passo de teclado). */
  onChange: (panels: T[]) => void
  disabled?: boolean
  viewportMode?: 'fit' | 'scroll'
  /** Painel novo sendo arrastado do catálogo (arrasto nativo, `GRID_PANEL_DRAG`). */
  insertion?: T
  /** Destino sugerido para um painel do catálogo (ponteiro ou foco sobre o item). */
  suggestion?: T
  grid?: GridConfig
  /** Vão entre painéis, em px. */
  gap?: number
  dragType?: string
}

interface Gesture<T> {
  id: string
  kind: GridGesture
  pointerId: number
  handle: HTMLElement
  layout: T[]
  startX: number
  startY: number
  active: boolean
  dx: number
  dy: number
  candidate: T[]
  lastFrame?: number
  slowFrames: number
  snapped?: boolean
}

interface Preview<T> {
  id: string
  kind: GridGesture
  origin: T
  layout: T[]
  /** Destino inválido de um movimento: os vizinhos ficam onde estavam e soltar não muda nada. */
  ghost?: T
}

/** A última altura visível medida. Trocar de dashboard monta outra grade na mesma janela: começar por outra altura faria
 *  o navegador calcular o estilo e a posição da página inteira duas vezes. */
let lastViewportHeight = 0

/**
 * Gestos da grade, sem marcação nem estilo. O contêiner (`containerRef`) deve ficar dentro de um elemento
 * rolável: a altura visível dele define o passo vertical (`altura / grid.rows`), e ele rola durante o gesto
 * quando o ponteiro para perto da borda.
 */
export function useGridGestures<T extends GridRect>({
  panels, onChange, disabled = false, viewportMode, insertion, suggestion, grid = DEFAULT_GRID, gap = 8, dragType = GRID_PANEL_DRAG,
}: UseGridGesturesOptions<T>) {
  const containerRef = useRef<HTMLElement>(null)
  const gesture = useRef<Gesture<T> | null>(null)
  const scrollFrame = useRef<number | null>(null)
  const pointer = useRef<{ x: number; y: number }>(undefined)
  const [viewportHeight, setViewportHeight] = useState(lastViewportHeight)
  const [preview, setPreview] = useState<Preview<T> | null>(null)
  const [placement, setPlacement] = useState<{ id: string; target: T; layout: T[] | null } | null>(null)
  const occupiedRows = gridRows(panels, grid)
  const rows = viewportMode === 'scroll' ? occupiedRows + Math.ceil(grid.rows / 2) : occupiedRows
  const gestureGrid = rows === grid.rows ? grid : { ...grid, rows }
  const rowHeight = !viewportHeight ? FALLBACK_ROW_HEIGHT : viewportMode === 'fit'
    ? viewportHeight / rows : Math.max(MIN_ROW_HEIGHT, viewportHeight / grid.rows)

  useLayoutEffect(() => {
    const viewport = containerRef.current?.parentElement
    if (!viewport) return
    const { paddingTop, paddingBottom } = getComputedStyle(viewport)
    const verticalPadding = (parseFloat(paddingTop) || 0) + (parseFloat(paddingBottom) || 0)
    const measured = Math.max(0, viewport.clientHeight - verticalPadding)
    // `clientHeight` é arredondado; a altura lembrada vem do observador e pode ter fração.
    if (Math.abs(lastViewportHeight - measured) >= 1) lastViewportHeight = measured
    setViewportHeight(lastViewportHeight)
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(([entry]) => setViewportHeight(lastViewportHeight = entry.contentRect.height))
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  function clearGesture() {
    const current = gesture.current
    gesture.current = null
    if (scrollFrame.current !== null) {
      window.cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = null
    }
    setPreview(null)
    if (current?.handle.hasPointerCapture?.(current.pointerId)) current.handle.releasePointerCapture(current.pointerId)
  }

  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !gesture.current) return
      event.preventDefault()
      event.stopPropagation()
      clearGesture()
    }
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('blur', clearGesture)
    return () => {
      if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current)
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('blur', clearGesture)
    }
  }, [])

  const locked = (id: string) => disabled && !panels.find(panel => panel.id === id)?.overlay

  const begin = (event: PointerEvent<HTMLElement>, id: string, kind: GridGesture) => {
    if (locked(id) || event.button !== 0 || gesture.current || !containerRef.current) return
    const bounds = containerRef.current.getBoundingClientRect()
    if (!bounds.width) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    gesture.current = {
      id, kind, pointerId: event.pointerId, handle: event.currentTarget, layout: panels, candidate: panels,
      startX: event.clientX - bounds.left, startY: event.clientY - bounds.top, active: false, dx: 0, dy: 0, slowFrames: 0,
    }
  }

  const updatePreview = (clientX: number, clientY: number) => {
    const current = gesture.current
    if (!current || !containerRef.current) return
    if (current.layout !== panels || locked(current.id)) return clearGesture()
    const bounds = containerRef.current.getBoundingClientRect()
    if (!bounds.width) return clearGesture()
    const x = clientX - bounds.left - current.startX
    const y = clientY - bounds.top - current.startY
    if (!current.active && Math.hypot(x, y) < DRAG_THRESHOLD) return

    const rawX = current.kind === 'move' || /[ew]/.test(current.kind) ? x / (bounds.width / grid.columns) : 0
    const rawY = current.kind === 'move' || /[ns]/.test(current.kind) ? y / (rowHeight * dashboardScale(containerRef.current.ownerDocument)) : 0
    let dx = Math.round(rawX)
    let dy = Math.round(rawY)
    if (!current.active || dx !== current.dx || dy !== current.dy) {
      let next = applyGesture(current.layout, current.id, current.kind, dx, dy, gestureGrid)
      // Redimensionar além do possível trava no maior tamanho válido entre o último passo e o pedido.
      while (!next && current.kind !== 'move' && (dx !== current.dx || dy !== current.dy)) {
        dx -= Math.sign(dx - current.dx)
        dy -= Math.sign(dy - current.dy)
        next = applyGesture(current.layout, current.id, current.kind, dx, dy, gestureGrid)
      }
      if (!next && current.kind !== 'move') return
      if (current.active && dx === current.dx && dy === current.dy) return
      current.active = true
      current.dx = dx
      current.dy = dy
      current.candidate = next ?? current.layout
      if (current.kind === 'move' || current.snapped) {
        const origin = current.layout.find((box) => box.id === current.id)!
        const ghost = next ? undefined : gestureTarget(origin, 'move', dx, dy, rows, gestureGrid)
        setPreview({ id: current.id, kind: current.kind, origin, layout: current.candidate, ghost })
      }
    }
    // Only the visual preview may occupy fractions of a cell. Keep the same
    // constraints for neighbours and the integer candidate for save and undo.
    if (current.kind !== 'move' && !current.snapped) {
      const origin = current.layout.find(box => box.id === current.id)!
      const layout = applyGesture(current.layout, current.id, current.kind, rawX, rawY, gestureGrid) ?? current.candidate
      setPreview({ id: current.id, kind: current.kind, origin, layout })
    }
  }

  const scrollAtEdge = (time: number) => {
    scrollFrame.current = null
    const current = gesture.current
    const where = pointer.current
    const scroll = containerRef.current?.parentElement
    if (!current?.active || !where || !scroll) return
    // Reuse the drag's frame callback. After repeated missed frames use the
    // ordinary grid for the rest of this gesture. Never defer a pointer event.
    if (current.kind !== 'move' && !current.snapped) {
      const gap = time - (current.lastFrame ?? time)
      current.lastFrame = time
      current.slowFrames = gap > 25 && gap < 250 ? current.slowFrames + 1 : 0
      if (current.slowFrames >= 2) {
        current.snapped = true
        setPreview(previous => previous && { ...previous, layout: current.candidate })
      }
    }
    const { left, right, top, bottom } = scroll.getBoundingClientRect()
    if (where.x < left || where.x > right || where.y < top || where.y > bottom) return
    const x = current.kind === 'move' || /[ew]/.test(current.kind) ? edgeSpeed(where.x, left, right) : 0
    const y = current.kind === 'move' || /[ns]/.test(current.kind) ? edgeSpeed(where.y, top, bottom) : 0
    if (!x && !y) return
    const previousX = scroll.scrollLeft, previousY = scroll.scrollTop
    scroll.scrollLeft += x
    scroll.scrollTop += y
    if (previousX === scroll.scrollLeft && previousY === scroll.scrollTop) return
    updatePreview(where.x, where.y)
    if (gesture.current) scrollFrame.current = window.requestAnimationFrame(scrollAtEdge)
  }

  const update = (event: PointerEvent) => {
    if (gesture.current?.pointerId !== event.pointerId) return
    pointer.current = { x: event.clientX, y: event.clientY }
    updatePreview(event.clientX, event.clientY)
    if (gesture.current?.active && scrollFrame.current === null) {
      scrollFrame.current = window.requestAnimationFrame(scrollAtEdge)
    }
  }

  const finish = (event: PointerEvent) => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    const viewport = containerRef.current?.parentElement?.getBoundingClientRect()
    // Soltar fora da área visível descarta um movimento; o redimensionamento grava o tamanho já travado no limite.
    const outside = current.kind === 'move' && viewport && viewport.width > 0 && viewport.height > 0 && (
      event.clientX < viewport.left || event.clientX > viewport.right || event.clientY < viewport.top || event.clientY > viewport.bottom
    )
    if (current.active && !outside) updatePreview(event.clientX, event.clientY)
    clearGesture()
    if (!outside && !locked(current.id) && current.layout === panels && current.candidate !== panels) onChange(current.candidate)
  }

  const cancelPointer = (event: PointerEvent) => {
    if (gesture.current?.pointerId === event.pointerId) clearGesture()
  }

  const nudge = (event: KeyboardEvent<HTMLElement>, id: string, kind: GridGesture) => {
    const step = ARROW_STEP[event.key]
    if (!step || locked(id) || gesture.current) return
    if (kind !== 'move' && (step[0] ? !/[ew]/.test(kind) : !/[ns]/.test(kind))) return
    event.preventDefault()
    const next = applyGesture(panels, id, kind, ...step, gestureGrid)
    if (next && next !== panels) onChange(next)
  }

  const drop = (event: DragEvent<HTMLElement>, commit: boolean) => {
    if (!insertion || (disabled && !insertion.overlay) || gesture.current || !event.dataTransfer.types.includes(dragType)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || (commit && event.dataTransfer.getData(dragType) !== insertion.id)) return
    const cell = bounds.width / grid.columns
    const x = Math.max(0, Math.min(grid.columns - insertion.w, Math.round((event.clientX - bounds.left) / cell - insertion.w / 2)))
    const y = Math.max(0, Math.min(rows - insertion.h, Math.round((event.clientY - bounds.top) / (rowHeight * dashboardScale(event.currentTarget.ownerDocument)) - insertion.h / 2)))
    if (!commit && placement?.id === insertion.id && placement.target.x === x && placement.target.y === y) return
    const target = { ...insertion, x, y }
    const layout = placePanel([...panels, target], target, grid, rows)
    if (commit) {
      setPlacement(null)
      if (layout) onChange(layout)
    } else {
      setPlacement({ id: insertion.id, target, layout })
    }
  }

  const adding = insertion && placement?.id === insertion.id ? placement : null
  const displayed = preview?.layout ?? adding?.layout?.filter((box) => box.id !== adding.id) ?? panels
  const moving = preview?.kind === 'move'
  const suggested = !disabled && !preview && !insertion ? suggestion : undefined
  const destination = moving ? preview.ghost ?? displayed.find((box) => box.id === preview.id) : adding?.target ?? suggested
  const bottom = Math.max(rows, ...displayed.filter(box => !box.overlay).map(box => box.y + box.h), destination && !destination.overlay ? destination.y + destination.h : 0)

  const items: GridItem<T>[] = displayed.map((box) => {
    const isTarget = preview?.id === box.id
    const previous = panels.find((panel) => panel.id === box.id)
    const displaced = !isTarget && previous && (box.x !== previous.x || box.y !== previous.y)
    return {
      panel: box,
      rect: isTarget && moving ? preview.origin : box,
      state: isTarget ? (moving ? 'origin' : 'resize') : displaced ? 'displaced' : undefined,
    }
  })

  /** Estilo absoluto de um retângulo da grade: metade do vão de cada lado, também no topo e no fim da grade. */
  const position = ({ x, y, w, h }: GridRect): CSSProperties => ({
    position: 'absolute',
    left: `calc(${x / grid.columns * 100}% + ${gap / 2}px)`,
    top: y * rowHeight + gap / 2,
    width: `calc(${w / grid.columns * 100}% - ${gap}px)`,
    height: Math.max(0, h * rowHeight - gap),
  })

  return {
    containerRef,
    /** Eventos do contêiner: acompanham o ponteiro capturado e recebem o arrasto do catálogo. */
    containerProps: {
      onPointerMove: update,
      onPointerUp: finish,
      onPointerCancel: cancelPointer,
      onLostPointerCapture: cancelPointer,
      onDragOver: (event: DragEvent<HTMLElement>) => drop(event, false),
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPlacement(null)
      },
      onDrop: (event: DragEvent<HTMLElement>) => drop(event, true),
    },
    /** Altura do contêiner e variáveis para desenhar a grade pontilhada (`--grid-columns`, `--grid-row`). */
    containerStyle: { position: 'relative', height: bottom * rowHeight, '--grid-columns': grid.columns, '--grid-row': `${rowHeight}px` } as CSSProperties,
    gesture: preview ? (moving ? 'move' : 'resize') : adding ? 'add' : suggested ? 'suggest' : undefined,
    items,
    /** Destino mostrado durante o gesto ou a sugestão do catálogo; `invalid` quando soltar não vai mudar nada. */
    preview: destination ? { rect: destination, invalid: Boolean(preview?.ghost || (adding && !adding.layout)) } : undefined,
    /** Há um painel do catálogo sobre a grade. */
    adding: Boolean(adding),
    rowHeight,
    rows,
    position,
    moveHandleProps: (id: string) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, id, 'move'),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => nudge(event, id, 'move'),
      'aria-disabled': locked(id),
    }),
    resizeHandleProps: (id: string, edge: ResizeEdge) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, id, edge),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => nudge(event, id, edge),
      'aria-disabled': locked(id),
      // Os cantos ficam fora da ordem de tabulação; as bordas já cobrem os dois eixos pelo teclado.
      tabIndex: locked(id) || edge.length > 1 ? -1 : 0,
    }),
  }
}

export type GridGestures<T extends GridRect> = ReturnType<typeof useGridGestures<T>>
