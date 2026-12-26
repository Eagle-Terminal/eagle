import { font, textWidth } from '../render/layer.ts'
import { THEME, textOn } from '../theme.ts'
import type { LineStyle } from '../types.ts'
import type { Drawing, Shape, ShapeLabel } from './drawing.ts'
import { arrowHead, type Rect } from './geometry.ts'

export function dashOf(style: LineStyle, width = 1): number[] {
  if (style === 'dashed') return [4 * Math.max(1, width), 3 * Math.max(1, width)]
  if (style === 'dotted') return [Math.max(1, width), 2 * Math.max(1, width)]
  return []
}

/** Caixa e posição de cada linha de um rótulo (pixels CSS). */
export function labelLayout(ctx: CanvasRenderingContext2D, l: ShapeLabel, family: string): { box: Rect; widths: number[] } {
  const face = labelFont(l, family)
  const widths = l.lines.map((s) => textWidth(ctx, face, s.text))
  const w = Math.max(0, ...widths) + 2 * l.padX
  const h = l.lines.length * l.lineHeight + 2 * l.padY
  const left = l.align === 'left' ? l.x - (l.hit ? 0 : 0) : l.align === 'right' ? l.x - w : l.x - w / 2
  const top = l.valign === 'above' ? l.y - h : l.valign === 'below' ? l.y : l.y - h / 2
  return { box: { left, right: left + w, top, bottom: top + h }, widths }
}

function labelFont(l: ShapeLabel, family: string): string {
  return `${l.italic ? 'italic ' : ''}${font(l.weight ?? 500, l.size, family)}`
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const w = r.right - r.left
  const h = r.bottom - r.top
  const rad = Math.min(radius, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(r.left + rad, r.top)
  ctx.arcTo(r.right, r.top, r.right, r.bottom, rad)
  ctx.arcTo(r.right, r.bottom, r.left, r.bottom, rad)
  ctx.arcTo(r.left, r.bottom, r.left, r.top, rad)
  ctx.arcTo(r.left, r.top, r.right, r.top, rad)
  ctx.closePath()
}

export function drawLabel(ctx: CanvasRenderingContext2D, l: ShapeLabel, family: string): Rect {
  const { box, widths } = labelLayout(ctx, l, family)
  if (l.background) {
    ctx.fillStyle = l.background
    roundRect(ctx, box, l.radius)
    ctx.fill()
  }
  if (l.border) {
    ctx.strokeStyle = l.border
    ctx.lineWidth = 1
    roundRect(ctx, box, l.radius)
    ctx.stroke()
  }
  ctx.font = labelFont(l, family)
  ctx.textBaseline = 'middle'
  l.lines.forEach((line, i) => {
    const y = box.top + l.padY + (i + 0.5) * l.lineHeight
    ctx.fillStyle = line.color ?? l.color
    // linhas centradas na caixa nos rótulos centrados; à esquerda nos outros (ou o `textAlign` dado)
    const ta = l.textAlign ?? l.align
    const x = ta === 'center' ? (box.left + box.right) / 2 - widths[i] / 2 : ta === 'right' ? box.right - l.padX - widths[i] : box.left + l.padX
    ctx.textAlign = 'left'
    ctx.fillText(line.text, x, y)
    if (l.underline) ctx.fillRect(x, y + l.size / 2, widths[i], 1)
  })
  return box
}

/** Desenha a forma; devolve as caixas dos rótulos (para o clique). */
export function drawShape(ctx: CanvasRenderingContext2D, sh: Shape, family: string): { labels: Rect[]; text: Rect | null } {
  for (const f of sh.fills) {
    ctx.fillStyle = f.color
    ctx.beginPath()
    f.poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
    ctx.closePath()
    ctx.fill()
  }
  for (const s of sh.strokes) {
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.width
    ctx.setLineDash(s.dash ?? dashOf(s.style, s.width))
    ctx.beginPath()
    // linhas finas nítidas: meio pixel nas horizontais e verticais de espessura ímpar
    const odd = Math.round(s.width) % 2 === 1
    const sx = odd && s.a.x === s.b.x ? Math.round(s.a.x) + 0.5 : null
    const sy = odd && s.a.y === s.b.y ? Math.round(s.a.y) + 0.5 : null
    ctx.moveTo(sx ?? s.a.x, sy ?? s.a.y)
    ctx.lineTo(sx ?? s.b.x, sy ?? s.b.y)
    ctx.stroke()
  }
  ctx.setLineDash([])
  for (const a of sh.arrows) {
    const [p, q, r] = arrowHead(a.tip, a.from)
    ctx.fillStyle = a.color
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(q.x, q.y)
    ctx.lineTo(r.x, r.y)
    ctx.closePath()
    ctx.fill()
  }
  for (const d of sh.dots) {
    ctx.fillStyle = d.color
    ctx.beginPath()
    ctx.arc(d.at.x, d.at.y, 3, 0, Math.PI * 2)
    ctx.fill()
  }
  const labels: Rect[] = []
  let text: Rect | null = null
  for (const l of sh.labels) {
    const box = drawLabel(ctx, l, family)
    if (l.hit) text = box
    else labels.push(box)
  }
  return { labels, text }
}

export function renderDrawing(ctx: CanvasRenderingContext2D, d: Drawing, sh: Shape, family = THEME.fontFamily): void {
  ctx.save()
  const { labels, text } = drawShape(ctx, sh, family)
  ctx.restore()
  d.setRects(labels, text)
}

/** Badge de data no eixo do tempo ("Jun 22, 2026"), na cor do desenho. */
export function drawTimeBadge(ctx: CanvasRenderingContext2D, x: number, top: number, text: string, color: string, family: string): void {
  const face = font(500, 12, family)
  const w = textWidth(ctx, face, text) + 2 * 10
  ctx.font = face
  const badgeTop = top + (THEME.timeAxisHeight - THEME.crosshairTimeHeight) / 2
  const r: Rect = { left: x - w / 2, right: x + w / 2, top: badgeTop, bottom: badgeTop + THEME.crosshairTimeHeight }
  ctx.fillStyle = color
  roundRect(ctx, r, THEME.labelRadius)
  ctx.fill()
  ctx.fillStyle = textOn(color)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, (r.top + r.bottom) / 2)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Jun 22, 2026" (diário) ou "Jun 22, 2026 10:30" (intraday), como os badges de data dos desenhos. */
export function badgeDate(t: number, intraday: boolean): string {
  const d = new Date(t * 1000)
  const day = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
  if (!intraday) return day
  return `${day} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}
