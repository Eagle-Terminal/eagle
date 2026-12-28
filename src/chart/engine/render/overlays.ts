import { markerSlots, tableLayout, tablePosition } from '../core/overlays.ts'
import type { TimeScale } from '../core/timeScale.ts'
import type { Fill, Pane, Series } from '../model.ts'
import type { Rect } from '../drawings/geometry.ts'
import type { Band, Marker, OhlcDatum, PriceBox, Segment, Table, TextLabel, ValueDatum } from '../types.ts'
import { font, textWidth } from './layer.ts'
import { dash, pointsOf, type Frame } from './seriesRender.ts'

/**
 * Overlays: faixas de fundo (camada de fundo), áreas entre séries, marcadores, textos e tabelas fixas
 * (camada das séries). Medidas desenhadas por nós onde não houve medida no original.
 */
const MARKER_GAP = 4
/** centro dos marcadores da base do painel (E/D), medido no original: 20 px acima da base */
const BOTTOM_MARKER_CENTER = 20

/** Faixas de fundo, de meia barra antes de `from` a meia barra depois de `to`. */
export function drawBands(ctx: CanvasRenderingContext2D, dpr: number, bands: Band[], ts: TimeScale, plotWidth: number, height: number, top = 0): void {
  if (!bands.length) return
  const r = ts.visibleRange()
  const y = Math.round(top * dpr)
  const h = Math.round((top + height) * dpr) - y
  for (const b of bands) {
    if (b.to < r.from || b.from > r.to) continue
    const x0 = Math.max(0, ts.indexToX(b.from) - ts.spacing / 2)
    const x1 = Math.min(plotWidth, ts.indexToX(b.to) + ts.spacing / 2)
    if (x1 <= x0) continue
    ctx.fillStyle = b.color
    ctx.fillRect(Math.round(x0 * dpr), y, Math.round(x1 * dpr) - Math.round(x0 * dpr), h)
  }
}

const valueOf = (s: Series, i: number) => (s.data[i] as ValueDatum | undefined)?.value ?? NaN

/** Trechos horizontais: como a linha de série, da barra antes da vista até a seguinte (mesma fase do pontilhado). */
export function drawSegments(f: Frame, segments: Segment[]): void {
  const { ctx, dpr } = f
  for (const g of segments) {
    const a = Math.max(g.from, f.from - 1)
    const b = Math.min(g.to, f.to + 1)
    if (a >= b || !Number.isFinite(g.price)) continue
    const y = f.y(g.price) * dpr
    ctx.strokeStyle = g.color
    ctx.lineWidth = g.width * dpr
    ctx.lineCap = 'butt'
    ctx.setLineDash(dash(g.style, dpr))
    ctx.beginPath()
    ctx.moveTo(f.x(a) * dpr, y)
    ctx.lineTo(f.x(b) * dpr, y)
    ctx.stroke()
  }
  ctx.setLineDash([])
}

export function drawPriceBoxes(f: Frame, boxes: PriceBox[]): void {
  const { ctx, dpr } = f
  for (const box of boxes) {
    if (box.to < f.from - 0.5 || box.from > f.to + 0.5) continue
    const x = f.x(box.from) * dpr
    const y1 = f.y(box.high) * dpr
    const y2 = f.y(box.low) * dpr
    if (!Number.isFinite(y1) || !Number.isFinite(y2)) continue
    ctx.fillStyle = box.color
    ctx.fillRect(x, Math.min(y1, y2), (f.x(box.to) - f.x(box.from)) * dpr, Math.max(1, Math.abs(y2 - y1)))
  }
}

/** Área entre duas séries, por trechos onde as duas têm valor. */
export function drawFill(f: Frame, fill: Fill): void {
  const { ctx, dpr } = f
  const from = Math.max(0, f.from - 1)
  const to = Math.min(f.to + 1, fill.upper.data.length - 1, fill.lower.data.length - 1)
  let start = -1
  for (let i = from; i <= to + 1; i++) {
    const ok = i <= to && Number.isFinite(valueOf(fill.upper, i)) && Number.isFinite(valueOf(fill.lower, i))
    if (ok && start < 0) start = i
    if (!ok && start >= 0) {
      fillRun(ctx, dpr, f, fill, start, i - 1)
      start = -1
    }
  }
}

function fillRun(ctx: CanvasRenderingContext2D, dpr: number, f: Frame, fill: Fill, a: number, b: number): void {
  if (b <= a || typeof Path2D === 'undefined') return
  const area = new Path2D()
  const n = b - a + 1
  let p = pointsOf(f, fill.upper.data, a, b)
  for (let k = 0; k < n; k++) {
    if (k) area.lineTo(p[2 * k], p[2 * k + 1])
    else area.moveTo(p[0], p[1])
  }
  // a linha de baixo, de trás para a frente, só vira um caminho próprio quando recorta as duas cores
  const lower = fill.colorBelow ? new Path2D() : null
  p = pointsOf(f, fill.lower.data, a, b)
  for (let k = n - 1; k >= 0; k--) {
    area.lineTo(p[2 * k], p[2 * k + 1])
    if (k === n - 1) lower?.moveTo(p[2 * k], p[2 * k + 1])
    else lower?.lineTo(p[2 * k], p[2 * k + 1])
  }
  area.closePath()
  if (!fill.colorBelow || !lower) {
    ctx.fillStyle = fill.color
    ctx.fill(area)
    return
  }
  // acima da linha de baixo: `color`; abaixo: `colorBelow`
  const x0 = f.x(a) * dpr
  const x1 = f.x(b) * dpr
  for (const [edge, color] of [
    [f.top * dpr, fill.color],
    [f.bottom * dpr, fill.colorBelow],
  ] as const) {
    const clip = new Path2D(lower)
    clip.lineTo(x0, edge)
    clip.lineTo(x1, edge)
    clip.closePath()
    ctx.save()
    ctx.clip(clip)
    ctx.fillStyle = color
    ctx.fill(area)
    ctx.restore()
  }
}

/** Marcadores em pixels CSS; os da mesma barra e posição empilham. */
/** As pilhas dependem só da lista de marcadores, que `setMarkers` troca inteira. */
const slotsOf = new WeakMap<Marker[], number[]>()

export function drawMarkers(ctx: CanvasRenderingContext2D, f: Frame, s: Series, family: string, from: number, to: number): void {
  if (!s.markers.length || !s.options.visible) return
  let slots = slotsOf.get(s.markers)
  if (!slots) slotsOf.set(s.markers, (slots = markerSlots(s.markers)))
  s.markers.forEach((m, k) => {
    if (m.index < from - 1 || m.index > to + 1) return
    const d = s.data[m.index]
    if (!d) return
    const size = m.size ?? 6
    const step = size + 3
    const x = f.x(m.index)
    const hi = 'high' in d ? (d as OhlcDatum).high : (d as ValueDatum).value
    const lo = 'low' in d ? (d as OhlcDatum).low : (d as ValueDatum).value
    let y: number
    if (m.position === 'above') y = f.y(hi) - MARKER_GAP - size / 2 - slots![k] * step
    else if (m.position === 'below') y = f.y(lo) + MARKER_GAP + size / 2 + slots![k] * step
    else if (m.position === 'bottom') y = f.bottom - BOTTOM_MARKER_CENTER - slots![k] * step
    else y = f.y('close' in d ? d.close : d.value)
    if (!Number.isFinite(y)) return
    drawShape(ctx, m, x, y, size)
    if (m.text) {
      ctx.font = font(600, Math.max(9, size + 4), family)
      ctx.fillStyle = m.textColor ?? m.color
      ctx.textAlign = 'center'
      ctx.textBaseline = m.shape === 'none' ? 'middle' : m.position === 'above' ? 'bottom' : 'top'
      const ty = m.shape === 'none' ? y : m.position === 'above' ? y - size / 2 - 2 : y + size / 2 + 2
      ctx.fillText(m.text, x, ty)
    }
  })
}

function drawShape(ctx: CanvasRenderingContext2D, m: Marker, x: number, y: number, size: number): void {
  const r = size / 2
  ctx.fillStyle = m.color
  ctx.strokeStyle = m.color
  switch (m.shape) {
    case 'circle':
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      return
    case 'square':
      ctx.fillRect(x - r, y - r, size, size)
      return
    case 'diamond':
      ctx.beginPath()
      ctx.moveTo(x, y - r)
      ctx.lineTo(x + r, y)
      ctx.lineTo(x, y + r)
      ctx.lineTo(x - r, y)
      ctx.closePath()
      ctx.fill()
      return
    case 'cross':
      ctx.lineWidth = Math.max(1.5, size / 4)
      ctx.beginPath()
      ctx.moveTo(x - r, y)
      ctx.lineTo(x + r, y)
      ctx.moveTo(x, y - r)
      ctx.lineTo(x, y + r)
      ctx.stroke()
      return
    case 'triangleUp':
    case 'triangleDown': {
      const s = m.shape === 'triangleUp' ? -1 : 1
      ctx.beginPath()
      ctx.moveTo(x, y + s * r)
      ctx.lineTo(x - r, y - s * r)
      ctx.lineTo(x + r, y - s * r)
      ctx.closePath()
      ctx.fill()
      return
    }
    default:
      return
  }
}

export function drawTexts(ctx: CanvasRenderingContext2D, f: Frame, texts: TextLabel[], family: string, plotWidth: number, obstruction?: Rect): void {
  const placed: Rect[] = obstruction ? [obstruction] : []
  for (const t of texts) {
    let x = f.x(t.index)
    let y = f.y(t.price)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const size = t.size ?? 11
    const face = font(t.weight ?? 400, size, family)
    const align = t.align ?? 'center'
    if (t.fitHorizontally) {
      if (x < 0 || x > plotWidth || y < f.top || y > f.bottom) continue
      const width = textWidth(ctx, face, t.text)
      if (width > plotWidth) continue
      const left = align === 'left' ? 0 : align === 'right' ? width : width / 2
      const above = t.baseline === 'top' ? 0 : t.baseline === 'bottom' ? size : size / 2
      const pos = placeText(x - left, y - above, width, size, plotWidth, f, placed)
      if (!pos) continue
      placed.push(pos)
      x = pos.left + left
      y = pos.top + above
    }
    ctx.font = face
    ctx.fillStyle = t.color
    ctx.textAlign = align
    ctx.textBaseline = t.baseline === 'top' ? 'top' : t.baseline === 'bottom' ? 'bottom' : 'middle'
    ctx.fillText(t.text, x, y)
  }
}

function placeText(x: number, y: number, width: number, height: number, plotWidth: number, f: Frame, placed: Rect[]): Rect | undefined {
  const gap = 2
  const maxX = plotWidth - width
  const maxY = f.bottom - height
  if (maxY < f.top) return
  const anchorX = Math.max(0, Math.min(maxX, x))
  const anchorY = Math.max(f.top, Math.min(maxY, y))
  const topChoices = [anchorY]
  for (const rect of placed) {
    const above = rect.top - height - gap
    const below = rect.bottom + gap
    if (above >= f.top && Math.abs(above - anchorY) <= 2 * height) topChoices.push(above)
    if (below <= maxY && Math.abs(below - anchorY) <= 2 * height) topChoices.push(below)
  }
  topChoices.sort((a, b) => Math.abs(a - anchorY) - Math.abs(b - anchorY))
  for (const top of topChoices) {
    const bottom = top + height
    const obstacles = placed.filter((r) => r.top < bottom + gap && r.bottom > top - gap)
    const leftChoices = [anchorX, ...obstacles.flatMap((r) => [r.left - width - gap, r.right + gap])]
    leftChoices.sort((a, b) => Math.abs(a - anchorX) - Math.abs(b - anchorX))
    const left = leftChoices.find((x) => x >= 0 && x <= maxX && obstacles.every((r) => x + width + gap <= r.left || x >= r.right + gap))
    if (left !== undefined) return { left, right: left + width, top, bottom }
  }
}

/** Empilha as tabelas de cada canto a partir da borda mais próxima. */
export function drawTables(ctx: CanvasRenderingContext2D, pane: Pane, plotWidth: number, family: string): void {
  const occupied = new Map<Table['corner'], number>()
  for (const table of pane.tables) {
    const offset = Math.max(table.margin ?? 6, occupied.get(table.corner) ?? 0)
    const height = drawTable(ctx, pane, table, plotWidth, family, offset)
    occupied.set(table.corner, offset + height + 4)
  }
}

/** Tabela fixa num canto do painel, com grade de bordas entre as células. */
function drawTable(ctx: CanvasRenderingContext2D, pane: Pane, t: Table, plotWidth: number, family: string, offset: number): number {
  const size = t.fontSize ?? 11
  const pad = t.padding ?? 3
  const fontFor = (w = 400) => font(w, size, family)
  const l = tableLayout(t.rows, (c) => textWidth(ctx, fontFor(c.weight), c.text), size, pad)
  const margin = t.margin ?? 6
  const position = tablePosition(t.corner, l.width, l.height, { left: 0, top: pane.top, width: plotWidth, height: pane.height }, margin, t.inset)
  const { x } = position
  const y = position.y + (t.corner.startsWith('top') ? offset - margin : margin - offset)
  if (t.background) {
    ctx.fillStyle = t.background
    ctx.fillRect(x, y, l.width, l.height)
  }
  ctx.textBaseline = 'middle'
  t.rows.forEach((row, r) => {
    let cx = x
    row.forEach((cell, c) => {
      const w = l.colWidths[c]
      const cy = y + r * l.rowHeight
      if (cell.background) {
        ctx.fillStyle = cell.background
        ctx.fillRect(cx, cy, w, l.rowHeight)
      }
      ctx.font = fontFor(cell.weight)
      ctx.fillStyle = cell.color ?? '#131722'
      const align = cell.align ?? 'center'
      ctx.textAlign = align
      const tx = align === 'left' ? cx + pad : align === 'right' ? cx + w - pad : cx + w / 2
      ctx.fillText(cell.text, tx, cy + l.rowHeight / 2 + 0.5)
      cx += w
    })
  })
  if (!t.borderColor) return l.height
  const bw = t.borderWidth ?? 1
  ctx.strokeStyle = t.borderColor
  ctx.lineWidth = bw
  ctx.beginPath()
  const h = bw % 2 ? 0.5 : 0
  for (let r = 0; r <= t.rows.length; r++) {
    const yy = Math.round(y + r * l.rowHeight) + h
    ctx.moveTo(x, yy)
    ctx.lineTo(x + l.width, yy)
  }
  let cx = x
  for (let c = 0; c <= l.colWidths.length; c++) {
    const xx = Math.round(cx) + h
    ctx.moveTo(xx, y)
    ctx.lineTo(xx, y + l.height)
    cx += l.colWidths[c] ?? 0
  }
  ctx.stroke()
  return l.height
}
