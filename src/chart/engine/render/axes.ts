import { badgeGeometry, stackBadges } from '../core/layout.ts'
import { TICK_MIN_PX, type PriceScale, type PriceTick } from '../core/priceScale.ts'
import type { TimeTick } from '../core/timeTicks.ts'
import type { Pane } from '../model.ts'
import { THEME, darken, textOn, type ChartColors, LIGHT_COLORS } from '../theme.ts'
import type { Badge, LineStyle, PriceLine } from '../types.ts'
import { dash } from './seriesRender.ts'
import { font, roundRect, textWidth } from './layer.ts'

/** Eixos, grade, separadores, badges e crosshair (cores e medidas em theme.ts). */

/**
 * Padrão da grade pontilhada (1 ponto a cada 5 px), um por densidade de tela. Preencher retângulos com
 * o padrão custa bem menos que `setLineDash`: no zoom mínimo são ~140 linhas por painel.
 */
const gridPatterns = new Map<string, CanvasPattern | null>()

/** `vertical`: tile de 1 px de largura com 1 ponto a cada 5 px; senão o mesmo deitado (linhas horizontais). */
function gridPattern(ctx: CanvasRenderingContext2D, dpr: number, color: string, vertical = true, style: LineStyle = 'dotted'): CanvasPattern | null {
  const key = `${dpr}|${color}|${vertical}|${style}`
  if (gridPatterns.has(key)) return gridPatterns.get(key)!
  const [on, off] = style === 'dashed' ? [4, 3] : THEME.gridDash
  const tile = ctx.canvas.ownerDocument.createElement('canvas')
  const w = Math.max(1, Math.floor(dpr))
  const len = Math.max(1, Math.round((on + off) * dpr))
  tile.width = vertical ? w : len
  tile.height = vertical ? len : w
  const t = tile.getContext('2d')
  let pattern: CanvasPattern | null = null
  if (t) {
    t.fillStyle = color
    const dot = Math.max(1, Math.round(on * dpr))
    if (vertical) t.fillRect(0, 0, w, dot)
    else t.fillRect(0, 0, dot, w)
    pattern = ctx.createPattern(tile, 'repeat')
  }
  if (gridPatterns.size >= 128) gridPatterns.delete(gridPatterns.keys().next().value!)
  gridPatterns.set(key, pattern)
  return pattern
}

export function drawGrid(ctx: CanvasRenderingContext2D, dpr: number, xs: number[], panes: Pane[], plotWidth: number, color: string = THEME.grid, style: LineStyle = 'dotted'): void {
  if (/^#[\da-f]{6}00$/i.test(color)) return
  const pattern = style === 'solid' ? color : gridPattern(ctx, dpr, color, true, style)
  if (!pattern) return
  ctx.fillStyle = pattern
  const w = Math.max(1, Math.floor(dpr))
  for (const p of panes) {
    const y0 = Math.round(p.top * dpr)
    const h = Math.round((p.top + p.height) * dpr) - y0
    for (const x of xs) if (x >= 0 && x <= plotWidth) ctx.fillRect(Math.round(x * dpr), y0, w, h)
  }
}

/** Linhas horizontais da grade nos rótulos de preço de cada painel (Grid Lines com Horizontal ligado). */
export function drawHorizontalGrid(ctx: CanvasRenderingContext2D, dpr: number, panes: Pane[], plotWidth: number, color: string, style: LineStyle = 'dotted', minPx = TICK_MIN_PX): void {
  if (/^#[\da-f]{6}00$/i.test(color)) return
  const pattern = style === 'solid' ? color : gridPattern(ctx, dpr, color, false, style)
  if (!pattern) return
  ctx.fillStyle = pattern
  const w = Math.max(1, Math.floor(dpr))
  for (const p of panes) {
    if (!p.options.axisLabels) continue
    for (const t of p.scale.ticks(minPx)) {
      if (t.y < 6 || t.y > p.height - 6) continue
      ctx.fillRect(0, Math.round((p.top + t.y) * dpr), Math.round(plotWidth * dpr), w)
    }
  }
}

/** Session breaks: tracejado vertical entre a última barra de um dia e a primeira do seguinte (intraday). */
export function drawSessionBreaks(ctx: CanvasRenderingContext2D, dpr: number, xs: number[], top: number, height: number, color: string): void {
  if (!xs.length) return
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1, Math.floor(dpr))
  ctx.setLineDash([4 * dpr, 4 * dpr])
  ctx.beginPath()
  for (const x of xs) {
    const dx = Math.round(x * dpr) + 0.5
    ctx.moveTo(dx, Math.round(top * dpr))
    ctx.lineTo(dx, Math.round((top + height) * dpr))
  }
  ctx.stroke()
  ctx.setLineDash([])
}

/** Separadores entre painéis: `color` na largura do gráfico e `axisColor` sob a escala (até `width`). */
export function drawSeparators(ctx: CanvasRenderingContext2D, dpr: number, panes: Pane[], plotWidth: number, width: number, color: string = THEME.separator, axisColor: string = THEME.separatorAxis): void {
  const xa = Math.round(plotWidth * dpr)
  for (let i = 1; i < panes.length; i++) {
    if (!panes[i - 1].options.separatorBelow) continue
    const y = Math.round((panes[i].top - 1) * dpr)
    const h = Math.max(1, Math.floor(dpr))
    ctx.fillStyle = color
    ctx.fillRect(0, y, xa, h)
    ctx.fillStyle = axisColor
    ctx.fillRect(xa, y, Math.round(width * dpr) - xa, h)
  }
}

export function drawPriceTicks(ctx: CanvasRenderingContext2D, pane: Pane, ticks: PriceTick[], axisX: number, family: string, colors: ChartColors = LIGHT_COLORS, fontSize: number = THEME.fontSize): void {
  ctx.font = font(400, fontSize, family)
  ctx.fillStyle = colors.priceAxisText
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  for (const t of ticks) {
    if (t.y < 6 || t.y > pane.height - 6) continue
    ctx.fillText(t.label, axisX + THEME.priceAxisPadding, pane.top + t.y)
  }
}

/** `left`: borda do contêiner na coordenada da área (negativa com escalas à esquerda). */
export function drawTimeAxis(ctx: CanvasRenderingContext2D, top: number, width: number, plotWidth: number, ticks: TimeTick[], family: string, colors: ChartColors = LIGHT_COLORS, left = 0, fontSize: number = THEME.fontSize): void {
  const h = THEME.timeAxisHeight
  ctx.fillStyle = colors.timeAxisBackground
  ctx.fillRect(left, top, width, h)
  ctx.fillStyle = colors.timeAxisBorder
  ctx.fillRect(left, top, width, 1)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillStyle = colors.timeAxisText
  for (const t of ticks) {
    const f = font(t.bold ? 600 : 400, fontSize, family)
    const w = textWidth(ctx, f, t.label)
    if (t.x - w / 2 < 0 || t.x > plotWidth + w / 2) continue
    ctx.font = f
    ctx.fillText(t.label, t.x, top + h / 2 + 0.5)
  }
}

export function drawPriceLines(ctx: CanvasRenderingContext2D, dpr: number, pane: Pane, lines: PriceLine[], plotWidth: number): void {
  for (const l of lines) {
    const y = pane.priceToY(l.price)
    if (y < pane.top || y > pane.top + pane.height) continue
    const w = Math.max(1, Math.round((l.width ?? 1) * dpr))
    ctx.strokeStyle = l.color
    ctx.lineWidth = w
    ctx.setLineDash(dash(l.style, dpr))
    ctx.beginPath()
    const dy = Math.round(y * dpr) + (w % 2 ? 0.5 : 0)
    ctx.moveTo(0, dy)
    ctx.lineTo(plotWidth * dpr, dy)
    ctx.stroke()
  }
  ctx.setLineDash([])
}

/** Badges do painel empilhados sem sobrepor (21 px, cantos arredondados), na coluna da escala; o segmento "Pre"/"Post" sai à esquerda, sobre o gráfico. */
/**
 * Centros dos badges: os presos (`attachBelow`) andam com o anterior. Cada grupo é empilhado como um
 * item mais alto, com o primeiro badge centrado no seu preço.
 */
export function badgeCenters(items: Badge[], yOf: (b: Badge) => number, h: number, height: number, allowOverlap = false): number[] {
  if (allowOverlap) {
    const out: number[] = []
    items.forEach((b, k) => out.push(b.attachBelow && k > 0 ? out[k - 1] + h : yOf(b)))
    return out
  }
  const groups: number[][] = []
  items.forEach((b, k) => (b.attachBelow && groups.length ? groups[groups.length - 1].push(k) : groups.push([k])))
  const centers = stackBadges(
    groups.map((g) => yOf(items[g[0]]) + ((g.length - 1) * h) / 2),
    groups.map((g) => g.length * h),
    0,
    height,
  )
  const out = new Array<number>(items.length)
  groups.forEach((g, gi) => g.forEach((k, j) => (out[k] = centers[gi] - ((g.length - 1) * h) / 2 + j * h)))
  return out
}

/**
 * Badges que aparecem: o preço precisa estar dentro do painel (o original esconde o do último preço
 * quando ele sai da faixa, evidence/04/passo-25); um preso (`attachBelow`) segue o badge de cima.
 */
export function visibleBadges(badges: Badge[], yOf: (b: Badge) => number, height: number): Badge[] {
  const out: Badge[] = []
  let parentShown = false
  badges.forEach((b, k) => {
    if (b.attachBelow && k > 0) {
      if (parentShown) out.push(b)
      return
    }
    const y = yOf(b)
    parentShown = Number.isFinite(b.price) && y >= 0 && y <= height
    if (parentShown) out.push(b)
  })
  return out
}

/** `scale`: a da coluna (padrão: a do painel, à direita). */
export function drawBadges(ctx: CanvasRenderingContext2D, pane: Pane, badges: Badge[], axisX: number, axisWidth: number, family: string, fontSize: number = THEME.fontSize, allowOverlap = false, scale: PriceScale = pane.scale): void {
  const items = visibleBadges(badges, (b) => scale.priceToY(b.price), pane.height)
  if (!items.length) return
  const h = THEME.badgeHeight
  const ys = badgeCenters(items, (b) => scale.priceToY(b.price), h, pane.height, allowOverlap)
  const f = font(500, fontSize, family)
  ctx.font = f
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  items.forEach((b, k) => {
    const y = pane.top + ys[k]
    const top = y - h / 2
    const g = badgeGeometry(axisX, axisWidth, b.prefix ? textWidth(ctx, f, b.prefix) : null)
    if (b.compact) {
      g.w = textWidth(ctx, f, b.text ?? scale.formatPrice(b.price)) + 8
      g.x = axisX + axisWidth - 3 - g.w
      g.textX = g.x + 4
    }
    if (!b.prefixOnly) {
      roundRect(ctx, g.x, top, g.w, h, THEME.badgeRadius)
      ctx.fillStyle = b.color
      ctx.fill()
    }
    if (b.prefix && g.prefix) {
      // segmento "Pre"/"Post" à esquerda do valor, por cima do gráfico (capturas m8m-00 e m8-depois)
      const bg = b.name ? b.color : darken(b.color, 0.25)
      roundRect(ctx, g.prefix.x, top, g.prefix.w, h, THEME.badgeRadius)
      ctx.fillStyle = bg
      ctx.fill()
      ctx.fillStyle = textOn(bg)
      ctx.fillText(b.prefix, g.prefix.x + g.prefix.w / 2 - textWidth(ctx, f, b.prefix) / 2, y + 0.5)
    }
    if (!b.prefixOnly) {
      ctx.fillStyle = b.textColor ?? textOn(b.color)
      ctx.fillText(b.text ?? scale.formatPrice(b.price), g.textX, y + 0.5)
    }
  })
}

export interface CrosshairPaint {
  x: number
  /** y do cursor e o painel sob ele (null fora dos painéis) */
  y: number | null
  pane: Pane | null
  timeLabel: string
  priceLabel: string | null
  /** vindo de outra célula (Sync Crosshair): sem a horizontal e o rótulo de preço a 50% (s2-57) */
  echo?: boolean
  /** preço do cursor em cada coluna da esquerda, na mesma altura (x e largura da coluna) */
  leftLabels?: { x: number; width: number; label: string }[]
}

export function drawCrosshair(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  c: CrosshairPaint,
  plotWidth: number,
  axisWidth: number,
  plotHeight: number,
  family: string,
  paint?: { color?: string; style?: LineStyle },
  colors: ChartColors = LIGHT_COLORS,
  /** início da área do gráfico em pixels do dispositivo (ver Layer.originX) */
  originX = 0,
): void {
  // linhas em pixels do dispositivo
  ctx.setTransform(1, 0, 0, 1, originX, 0)
  ctx.fillStyle = paint?.color ?? THEME.crosshair
  const lw = Math.max(1, Math.floor(dpr))
  if (!paint?.style || paint.style === 'solid') {
    if (c.x >= 0 && c.x <= plotWidth) ctx.fillRect(Math.round(c.x * dpr), 0, lw, Math.round(plotHeight * dpr))
    if (c.y !== null && c.pane && !c.echo) ctx.fillRect(0, Math.round(c.y * dpr), Math.round(plotWidth * dpr), lw)
  } else {
    ctx.strokeStyle = paint.color ?? THEME.crosshair
    ctx.lineWidth = lw
    ctx.setLineDash(dash(paint.style, dpr))
    ctx.beginPath()
    if (c.x >= 0 && c.x <= plotWidth) { const x = Math.round(c.x * dpr) + lw / 2; ctx.moveTo(x, 0); ctx.lineTo(x, plotHeight * dpr) }
    if (c.y !== null && c.pane && !c.echo) { const y = Math.round(c.y * dpr) + lw / 2; ctx.moveTo(0, y); ctx.lineTo(plotWidth * dpr, y) }
    ctx.stroke(); ctx.setLineDash([])
  }
  // rótulos em pixels CSS
  ctx.setTransform(dpr, 0, 0, dpr, originX, 0)
  ctx.textBaseline = 'middle'
  if (c.x >= 0 && c.x <= plotWidth && c.timeLabel) {
    const f = font(500, THEME.crosshairTimeFontSize, family)
    const w = textWidth(ctx, f, c.timeLabel) + 2 * THEME.crosshairTimePadding
    const left = Math.max(0, Math.min(plotWidth + axisWidth - w, c.x - w / 2))
    const top = plotHeight + (THEME.timeAxisHeight - THEME.crosshairTimeHeight) / 2
    roundRect(ctx, left, top, w, THEME.crosshairTimeHeight, THEME.labelRadius)
    ctx.fillStyle = colors.crosshairLabelBackground
    ctx.fill()
    ctx.font = f
    ctx.fillStyle = colors.crosshairTimeText
    ctx.textAlign = 'center'
    ctx.fillText(c.timeLabel, left + w / 2, top + THEME.crosshairTimeHeight / 2 + 0.5)
  }
  if (c.y !== null && c.pane && c.priceLabel) {
    if (c.echo) ctx.globalAlpha = 0.5
    const columns = [{ x: plotWidth, width: axisWidth, label: c.priceLabel }, ...(c.echo ? [] : c.leftLabels ?? [])]
    for (const col of columns) priceLabel(ctx, col.x, col.width, c.y, col.label, family, colors)
    if (c.echo) ctx.globalAlpha = 1
  }
}

function priceLabel(ctx: CanvasRenderingContext2D, x: number, width: number, y: number, label: string, family: string, colors: ChartColors): void {
  const h = THEME.crosshairPriceHeight
  roundRect(ctx, x + 1, y - h / 2, width - 3, h, THEME.labelRadius)
  ctx.fillStyle = colors.crosshairLabelBackground
  ctx.fill()
  ctx.font = font(500, THEME.fontSize, family)
  ctx.fillStyle = THEME.crosshairPriceText
  ctx.textAlign = 'left'
  ctx.fillText(label, x + 5, y + 0.5)
}
