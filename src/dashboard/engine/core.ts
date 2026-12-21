/**
 * Núcleo da grade de painéis: só cálculo, sem DOM e sem dependências.
 *
 * Unidade: célula. Um painel ocupa `w` colunas por `h` linhas a partir de `(x, y)`.
 * A grade tem `columns` colunas e `rows` linhas, e nenhum gesto aumenta esse número de linhas.
 * Todas as funções recebem a disposição do início do gesto e devolvem uma disposição nova, sem alterar a entrada.
 */

export interface GridConfig {
  /** Colunas da grade. */
  columns: number
  /** Linhas da grade. Uma disposição salva mais alta mantém a própria altura (ver `gridRows`). */
  rows: number
  /** Menor largura de um painel, em colunas. */
  minWidth: number
  /** Menor altura de um painel, em linhas. */
  minHeight: number
  /** Teto da busca de encaixe dos vizinhos; acima dele a posição conta como inválida. */
  searchLimit: number
}

export const DEFAULT_GRID: GridConfig = { columns: 36, rows: 36, minWidth: 3, minHeight: 3, searchLimit: 4000 }

export interface GridRect {
  overlay?: true
  id: string
  x: number
  y: number
  w: number
  h: number
}

export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
export type GridGesture = 'move' | ResizeEdge
export const RESIZE_EDGES: readonly ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))

export function overlaps(a: GridRect, b: GridRect): boolean {
  return !a.overlay && !b.overlay && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

/** Linhas da grade para esta disposição: `grid.rows`, ou a altura de uma disposição salva que já passava disso. */
export function gridRows(layout: GridRect[], grid: GridConfig = DEFAULT_GRID): number {
  return Math.max(grid.rows, ...layout.filter(box => !box.overlay).map(box => box.y + box.h))
}

/** Retângulo pedido pelo gesto (`dx`, `dy` em células), já preso à grade e aos mínimos. */
export function gestureTarget<T extends GridRect>(
  panel: T, gesture: GridGesture, dx: number, dy: number, rows: number, grid: GridConfig = DEFAULT_GRID,
): T {
  if (gesture === 'move') {
    return { ...panel, x: clamp(panel.x + dx, 0, grid.columns - panel.w), y: clamp(panel.y + dy, 0, rows - panel.h) }
  }
  const right = panel.x + panel.w
  const bottom = panel.y + panel.h
  const x = gesture.includes('w') ? clamp(panel.x + dx, 0, right - grid.minWidth) : panel.x
  const y = gesture.includes('n') ? clamp(panel.y + dy, 0, bottom - grid.minHeight) : panel.y
  const endX = gesture.includes('e') ? clamp(right + dx, x + grid.minWidth, grid.columns) : right
  const endY = gesture.includes('s') ? clamp(bottom + dy, y + grid.minHeight, rows) : bottom
  return { ...panel, x, y, w: endX - x, h: endY - y }
}

const inside = (box: GridRect, rows: number, grid: GridConfig) =>
  box.x >= 0 && box.y >= 0 && box.x + box.w <= grid.columns && box.y + box.h <= rows

/** Encaixa cada painel deslocado num espaço livre, do mais próximo ao mais distante, voltando atrás quando o seguinte não cabe. */
function fit<T extends GridRect>(placed: T[], pending: T[], rows: number, grid: GridConfig, budget: { left: number }): T[] | null {
  if (!pending.length) return placed
  const [box, ...rest] = pending
  const xs = new Set([box.x, 0, grid.columns - box.w])
  const ys = new Set([box.y, 0, rows - box.h])
  for (const other of placed) {
    for (const x of [other.x, other.x + other.w, other.x - box.w, other.x + other.w - box.w]) xs.add(x)
    for (const y of [other.y, other.y + other.h, other.y - box.h, other.y + other.h - box.h]) ys.add(y)
  }
  const distance = (candidate: T) => Math.abs(candidate.x - box.x) + Math.abs(candidate.y - box.y)
  const candidates = [...xs].flatMap((x) => [...ys].map((y) => ({ ...box, x, y })))
    .filter((candidate) => inside(candidate, rows, grid) && !placed.some((other) => overlaps(other, candidate)))
    .sort((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x)
  for (const candidate of candidates) {
    if (--budget.left < 0) return null
    const result = fit([...placed, candidate], rest, rows, grid, budget)
    if (result) return result
  }
  return null
}

/**
 * Põe `target` na grade e realoca, sem mudar o tamanho, os painéis que ele cobre. Devolve `null` quando algum
 * deles não cabe em nenhum espaço livre: a prévia fica inválida e soltar não muda nada.
 */
export function placePanel<T extends GridRect>(
  layout: T[], target: T, grid: GridConfig = DEFAULT_GRID, rows = gridRows(layout, grid),
): T[] | null {
  if (!inside(target, rows, grid)) return null
  const others = layout.filter((box) => box.id !== target.id)
  const displaced = others.filter((box) => overlaps(box, target)).sort((a, b) => a.y - b.y || a.x - b.x)
  const placed = fit([target, ...others.filter((box) => !overlaps(box, target))], displaced, rows, grid, { left: grid.searchLimit })
  if (!placed) return null
  const byId = new Map(placed.map((box) => [box.id, box]))
  return layout.map((box) => byId.get(box.id)!)
}

const spans = (a: number, aSize: number, b: number, bSize: number) => a < b + bSize && b < a + aSize

/**
 * Redimensiona `panel` até `target`. Cada vizinho coberto se afasta no sentido do gesto e, ao bater num
 * painel ou no limite da grade, encolhe por esse lado. Abaixo do mínimo, devolve `null`: o gesto trava.
 */
function resizePanel<T extends GridRect>(layout: T[], panel: T, target: T, rows: number, grid: GridConfig): T[] | null {
  const result = new Map(layout.map((box) => [box.id, box.id === panel.id ? target : box]))
  const pushed = layout.filter((box) => box.id !== panel.id && overlaps(box, target))
  const blockers = (box: T) => [...result.values()].filter((other) => other.id !== box.id && other.id !== panel.id)
  for (const box of pushed) {
    const right = box.x >= panel.x + panel.w, left = box.x + box.w <= panel.x
    const below = box.y >= panel.y + panel.h, above = box.y + box.h <= panel.y
    const horizontalOverlap = right ? target.x + target.w - box.x : box.x + box.w - target.x
    const verticalOverlap = below ? target.y + target.h - box.y : box.y + box.h - target.y
    const horizontal = (right || left) && (!(below || above) || horizontalOverlap <= verticalOverlap)
    let next: T
    if (horizontal) {
      const row = blockers(box).filter((other) => spans(other.y, other.h, box.y, box.h))
      if (right) {
        const x = target.x + target.w
        const limit = Math.min(grid.columns, ...row.filter((other) => other.x >= box.x + box.w).map((other) => other.x))
        next = { ...box, x, w: Math.min(x + box.w, limit) - x }
      } else {
        const end = target.x
        const limit = Math.max(0, ...row.filter((other) => other.x + other.w <= box.x).map((other) => other.x + other.w))
        const x = Math.max(end - box.w, limit)
        next = { ...box, x, w: end - x }
      }
      if (next.w < grid.minWidth) return null
    } else if (below || above) {
      const column = blockers(box).filter((other) => spans(other.x, other.w, box.x, box.w))
      if (below) {
        const y = target.y + target.h
        const limit = Math.min(rows, ...column.filter((other) => other.y >= box.y + box.h).map((other) => other.y))
        next = { ...box, y, h: Math.min(y + box.h, limit) - y }
      } else {
        const end = target.y
        const limit = Math.max(0, ...column.filter((other) => other.y + other.h <= box.y).map((other) => other.y + other.h))
        const y = Math.max(end - box.h, limit)
        next = { ...box, y, h: end - y }
      }
      if (next.h < grid.minHeight) return null
    } else {
      return null
    }
    result.set(box.id, next)
  }
  const boxes = [...result.values()]
  if (boxes.some((box, i) => boxes.some((other, j) => i < j && overlaps(box, other)))) return null
  return layout.map((box) => result.get(box.id)!)
}

/**
 * Aplica um gesto (mover ou redimensionar por uma borda/canto) a partir da disposição do início.
 * Devolve a mesma disposição quando nada muda e `null` quando a posição pedida é inválida.
 */
export function applyGesture<T extends GridRect>(
  layout: T[], id: string, gesture: GridGesture, dx: number, dy: number, grid: GridConfig = DEFAULT_GRID,
): T[] | null {
  const panel = layout.find((box) => box.id === id)
  if (!panel) return layout
  const rows = gridRows(layout, grid)
  const target = gestureTarget(panel, gesture, dx, dy, rows, grid)
  if (panel.x === target.x && panel.y === target.y && panel.w === target.w && panel.h === target.h) return layout
  return gesture === 'move' ? placePanel(layout, target, grid, rows) : resizePanel(layout, panel, target, rows, grid)
}

/** Encaixa um painel novo em um vão livre antes de ampliar ou dividir a grade. */
export function newPanelPlacement<T extends GridRect>(
  layout: T[], w: number, h: number, grid: GridConfig = DEFAULT_GRID, allowScroll = false,
): { rect: Omit<GridRect, 'id'>; split?: T } | null {
  const panels = layout.filter(box => !box.overlay).sort((a, b) => a.y - b.y)
  const rows = gridRows(panels, grid)
  const width = clamp(w, grid.minWidth, grid.columns)
  const height = clamp(h, grid.minHeight, grid.rows)
  if (!panels.length) return { rect: { x: 0, y: 0,
    w: Math.min(grid.columns, Math.ceil(width * 1.25)), h: Math.min(rows, Math.ceil(height * 1.25)) } }

  const xs = new Set([0, ...panels.map(box => box.x + box.w)])
  const ends = new Set([grid.columns, ...panels.map(box => box.x)])
  const fit = (available: number, preferred: number, minimum: number) =>
    available - preferred <= Math.max(minimum, Math.floor(preferred / 4)) ? available : preferred
  let best: { rect: Omit<GridRect, 'id'>; area: number; proportion: number } | undefined
  function consider(x: number, y: number, freeWidth: number, freeHeight: number) {
    if (freeHeight < grid.minHeight) return
    const w = fit(freeWidth, width, grid.minWidth)
    const h = fit(freeHeight, height, grid.minHeight)
    const area = Math.min(w, width) * Math.min(h, height)
    const proportion = Math.min(w * height, h * width, width * height)
    if (best) {
      const rank = area - best.area || proportion - best.proportion || best.rect.y - y || best.rect.x - x ||
        w * h - best.rect.w * best.rect.h
      if (rank <= 0) return
    }
    best = { rect: { x, y, w, h }, area, proportion }
  }

  // Free rectangles end at a panel edge or the grid boundary, even in tall saved layouts.
  for (const end of ends) {
    for (const x of xs) {
      const freeWidth = end - x
      if (freeWidth < grid.minWidth || end > grid.columns) continue
      let y = 0
      for (const box of panels) {
        if (!spans(x, freeWidth, box.x, box.w)) continue
        consider(x, y, freeWidth, box.y - y)
        y = Math.max(y, box.y + box.h)
      }
      consider(x, y, freeWidth, rows - y)
    }
  }
  if (best) return { rect: best.rect }
  if (allowScroll) return { rect: { x: 0, y: rows, w: width, h: height } }

  panels.sort((a, b) => b.w * b.h - a.w * a.h || b.h - a.h)
  for (const box of panels) {
    const top = Math.floor(box.h / 2)
    const left = Math.floor(box.w / 2)
    const bottom = { x: box.x, y: box.y + top, w: box.w, h: box.h - top }
    const right = { x: box.x + left, y: box.y, w: box.w - left, h: box.h }
    const fits = (rect: Omit<GridRect, 'id'>) =>
      !panels.some(panel => panel !== box && overlaps(panel, { id: '', ...rect }))
    if (top >= grid.minHeight && box.w >= grid.minWidth && fits(bottom)) return { rect: bottom, split: { ...box, h: top } }
    if (left >= grid.minWidth && box.h >= grid.minHeight && fits(right)) return { rect: right, split: { ...box, w: left } }
  }
  return null
}

/** Disposição depois de adicionar `panel`, aplicando a divisão sugerida por `newPanelPlacement`. */
export function addPanel<T extends GridRect>(layout: T[], panel: T, split?: T): T[] {
  return [...layout.map((box) => box.id === split?.id ? split : box), panel]
}
