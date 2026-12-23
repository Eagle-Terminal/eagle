import { classicHlcGeometry, columnWidth, pixelColumns } from '../core/layout.ts'
import type { Series } from '../model.ts'
import type { LineStyle, OhlcDatum, ValueDatum } from '../types.ts'

/**
 * Desenho das séries, só das barras visíveis (`from`…`to`), em pixels do dispositivo e em lote: um
 * `fill` por cor. Classic HLC, candles, OHLC/HLC e colunas têm geometria medida no original;
 * curvas, sombras e degradês especiais dos tipos de linha ainda são aproximações nossas.
 */
export interface Frame {
  ctx: CanvasRenderingContext2D
  dpr: number
  from: number
  to: number
  /** Primeira barra com centro na janela, mesmo num redesenho parcial. */
  visibleFrom?: number
  spacing: number
  /** x do centro da barra, em px CSS */
  x: (i: number) => number
  /** y do preço no painel, em px CSS (já com o topo do painel) */
  y: (price: number) => number
  top: number
  bottom: number
}

export function dash(style: LineStyle, dpr: number): number[] {
  return style === 'dashed' ? [4 * dpr, 3 * dpr] : style === 'dotted' ? [1 * dpr, 2 * dpr] : []
}

export function drawSeries(f: Frame, s: Series): void {
  if (!s.options.visible) return
  if ((s.type === 'candlestick' || s.type === 'hollowCandles') && !s.options.bodyVisible && !s.options.borderVisible && !s.options.wickVisible) return
  // abaixo de 1 px do dispositivo por barra: agrupa os extremos por coluna de pixel
  if (f.spacing * f.dpr < 1 && (s.isOhlc || s.type === 'columns')) return drawAggregated(f, s)
  switch (s.type) {
    case 'candlestick':
    case 'hollowCandles':
      return drawCandles(f, s)
    case 'ohlc':
    case 'hlc':
    case 'classicHlc':
      return drawBars(f, s)
    case 'columns':
      return drawColumns(f, s)
    case 'area':
      return drawArea(f, s)
    case 'baseline':
      return drawBaseline(f, s)
    default:
      return drawLine(f, s)
  }
}

const D = (v: number, dpr: number) => Math.round(v * dpr)

function up(s: Series, d: OhlcDatum, i: number): boolean {
  if (s.options.previousClose || s.type === 'hollowCandles') {
    const prev = s.data[i - 1] as OhlcDatum | undefined
    if (prev) return d.close >= prev.close
    if (s.type === 'hollowCandles') return true
  }
  return d.close >= d.open
}

/** Agrupa as barras visíveis por cor, para um `fill` por cor. */
function byColor(f: Frame, s: Series, color: (d: OhlcDatum, i: number) => string): Map<string, number[]> {
  const groups = new Map<string, number[]>()
  const last = Math.min(f.to, s.data.length - 1)
  for (let i = Math.max(0, f.from); i <= last; i++) {
    const d = s.data[i] as OhlcDatum
    if (!(d.high >= d.low)) continue
    const c = color(d, i)
    let g = groups.get(c)
    if (!g) groups.set(c, (g = []))
    g.push(i)
  }
  return groups
}

function drawBars(f: Frame, s: Series): void {
  const { ctx, dpr } = f
  const { upColor, downColor } = s.options
  const factor = s.options.barThickness === 'thin' ? 0.5 : s.options.barThickness === 'ultraThin' ? 0.25 : 1
  let thick: number
  let tick: number
  if (s.type === 'classicHlc') {
    const g = classicHlcGeometry(f.spacing)
    thick = Math.max(1, D(g.thickness * factor, dpr))
    tick = Math.max(thick, D(g.tick, dpr))
    // mesma paridade da haste: o traço sobra igual dos dois lados em todo zoom (antes pulava 1 px de lado)
    tick += (tick - thick) & 1
  } else {
    thick = Math.max(1, D(classicHlcGeometry(f.spacing).thickness * factor, dpr))
    tick = Math.max(1, Math.floor(f.spacing * 0.4 * dpr))
  }
  const groups = byColor(f, s, (d, i) => d.color ?? (up(s, d, i) ? upColor : downColor))
  for (const [color, idx] of groups) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (const i of idx) {
      const d = s.data[i] as OhlcDatum
      const cx = D(f.x(i), dpr)
      const left = cx - (thick >> 1)
      // min/max: com Invert scale a máxima fica embaixo (8d8)
      const [yh, yl] = ordered(D(f.y(d.high), dpr), D(f.y(d.low), dpr))
      ctx.rect(left, yh, thick, Math.max(1, yl - yh))
      const yc = D(f.y(d.close), dpr) - (thick >> 1)
      if (s.type === 'classicHlc') {
        ctx.rect(left - ((tick - thick) >> 1), yc, tick, thick)
      } else {
        ctx.rect(left + thick, yc, tick, thick)
        if (s.type === 'ohlc') ctx.rect(left - tick, D(f.y(d.open), dpr) - (thick >> 1), tick, thick)
      }
    }
    ctx.fill()
  }
}

const ordered = (a: number, b: number): [number, number] => a <= b ? [a, b] : [b, a]

function drawCandles(f: Frame, s: Series): void {
  const { ctx, dpr } = f
  const { upColor, downColor } = s.options
  const hollow = s.type === 'hollowCandles'
  let body = Math.max(1, Math.floor(f.spacing * 0.8 * dpr))
  const wick = Math.max(1, Math.floor(dpr))
  if (body > 2 && (body - wick) % 2) body--
  const border = Math.max(1, Math.floor(dpr))
  for (const part of ['wick', 'body', 'border'] as const) {
    if (!s.options[`${part}Visible`]) continue
    const color = (d: OhlcDatum, i: number) => {
      const rising = up(s, d, i)
      const base = rising ? upColor : downColor
      return d.color ?? (part === 'body' ? base : s.options[`${part}${rising ? 'Up' : 'Down'}Color`] ?? base)
    }
    for (const [c, idx] of byColor(f, s, color)) {
      ctx.fillStyle = c
      ctx.beginPath()
      for (const i of idx) {
        const d = s.data[i] as OhlcDatum
        const cx = D(f.x(i), dpr)
        const yo = D(f.y(d.open), dpr)
        const yc = D(f.y(d.close), dpr)
        const top = Math.min(yo, yc)
        const h = Math.max(1, Math.abs(yo - yc))
        const left = cx - (body >> 1)
        const [yh, yl] = ordered(D(f.y(d.high), dpr), D(f.y(d.low), dpr))
        const wl = cx - (wick >> 1)
        if (part === 'wick') {
          // p2a-04: sem corpo nem borda, a haste ocupa toda a máxima–mínima.
          if (!s.options.bodyVisible && !s.options.borderVisible) ctx.rect(wl, yh, wick, Math.max(1, yl - yh))
          else {
            if (top > yh) ctx.rect(wl, yh, wick, top - yh)
            if (yl > top + h) ctx.rect(wl, top + h, wick, yl - top - h)
          }
        } else if (part === 'body') {
          if (hollow && d.close > d.open && body > 2 * border) continue
          const inset = s.options.borderVisible ? border : 0
          if (body > 2 * inset && h > 2 * inset) ctx.rect(left + inset, top + inset, body - 2 * inset, h - 2 * inset)
        } else if (body <= 2 * border || h <= 2 * border) ctx.rect(left, top, body, h)
        else {
          ctx.rect(left, top, body, border)
          ctx.rect(left, top + h - border, body, border)
          ctx.rect(left, top + border, border, h - 2 * border)
          ctx.rect(left + body - border, top + border, border, h - 2 * border)
        }
      }
      ctx.fill()
    }
  }
}

/** OHLC: da menor mínima à maior máxima. Colunas: o extremo de cada lado do zero, na cor do ponto. */
function drawAggregated(f: Frame, s: Series): void {
  const { ctx, dpr } = f
  const last = Math.min(f.to, s.data.length - 1)
  const groups = new Map<string, number[]>() // cor → [px, y0, y1, …] em pixels do dispositivo
  const push = (color: string, px: number, a: number, b: number) => {
    let g = groups.get(color)
    if (!g) groups.set(color, (g = []))
    g.push(px, Math.min(a, b), Math.max(a, b))
  }
  const base = D(Math.min(f.bottom, f.y(0)), dpr)
  for (const col of pixelColumns(Math.max(0, f.from), last, f.x, dpr)) {
    if (s.isOhlc) {
      let lo = Infinity
      let hi = -Infinity
      for (let i = col.from; i <= col.to; i++) {
        const d = s.data[i] as OhlcDatum
        if (d.low < lo) lo = d.low
        if (d.high > hi) hi = d.high
      }
      if (!(hi >= lo)) continue
      const first = s.data[col.from] as OhlcDatum
      const end = s.data[col.to] as OhlcDatum
      push(end.color ?? (end.close >= first.open ? s.options.upColor : s.options.downColor), col.px, D(f.y(hi), dpr), D(f.y(lo), dpr))
    } else {
      let positive: ValueDatum | undefined
      let negative: ValueDatum | undefined
      for (let i = col.from; i <= col.to; i++) {
        const d = s.data[i] as ValueDatum
        if (!Number.isFinite(d.value)) continue
        if (d.value >= 0 && (!positive || d.value > positive.value)) positive = d
        if (d.value < 0 && (!negative || d.value < negative.value)) negative = d
      }
      if (positive) push(positive.color ?? s.options.color, col.px, D(f.y(positive.value), dpr), base)
      if (negative) push(negative.color ?? s.options.color, col.px, D(f.y(negative.value), dpr), base)
    }
  }
  for (const [color, g] of groups) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (let k = 0; k < g.length; k += 3) ctx.rect(g[k], g[k + 1], 1, Math.max(1, g[k + 2] - g[k + 1]))
    ctx.fill()
  }
}

function drawColumns(f: Frame, s: Series): void {
  const { ctx, dpr } = f
  ctx.save()
  ctx.globalAlpha = s.options.opacity
  const w = Math.max(1, D(columnWidth(f.spacing, s.options.maxColumnWidth), dpr))
  const base = D(Math.min(f.bottom, f.y(0)), dpr)
  const groups = new Map<string, number[]>()
  const last = Math.min(f.to, s.data.length - 1)
  for (let i = Math.max(0, f.from); i <= last; i++) {
    const d = s.data[i] as ValueDatum
    if (!Number.isFinite(d.value)) continue
    const c = d.color ?? s.options.color
    let g = groups.get(c)
    if (!g) groups.set(c, (g = []))
    g.push(i)
  }
  for (const [color, idx] of groups) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (const i of idx) {
      const y = D(f.y((s.data[i] as ValueDatum).value), dpr)
      const cx = D(f.x(i), dpr)
      ctx.rect(cx - (w >> 1), Math.min(y, base), w, Math.max(1, Math.abs(base - y)))
    }
    ctx.fill()
  }
  ctx.restore()
}

/** Traça a linha (com buracos nos NaN); devolve o caminho para reaproveitar no preenchimento. */
function tracePath(f: Frame, s: Series, step: boolean): { path: Path2D | null; first: number; lastX: number } {
  const { dpr } = f
  const path = typeof Path2D === 'undefined' ? null : new Path2D()
  let drawing = false
  let first = NaN
  let lastX = NaN
  let prevY = NaN
  let prevX = NaN
  const last = Math.min(f.to, s.data.length - 1)
  // começa uma barra antes e termina uma depois, para a linha chegar às bordas
  for (let i = Math.max(0, f.from - 1); i <= Math.min(last + 1, s.data.length - 1); i++) {
    const v = (s.data[i] as ValueDatum).value
    if (!Number.isFinite(v)) {
      drawing = false
      continue
    }
    const x = f.x(i) * dpr
    const y = f.y(v) * dpr
    if (!drawing) {
      path?.moveTo(x, y)
      if (Number.isNaN(first)) first = x
      drawing = true
    } else if (step) {
      path?.lineTo(x, prevY)
      path?.lineTo(x, y)
    } else if (s.options.smoothing) {
      // Interpolação nossa, limitada ao intervalo de cada segmento; sem alegar
      // reprodução da curva proprietária (p2c-05b/06/07).
      const before = (s.data[i - 2] as ValueDatum | undefined)?.value
      const after = (s.data[i + 1] as ValueDatum | undefined)?.value
      const yBefore = Number.isFinite(before) ? f.y(before!) * dpr : prevY
      const yAfter = Number.isFinite(after) ? f.y(after!) * dpr : y
      const clamp = (v: number) => Math.max(Math.min(prevY, y), Math.min(Math.max(prevY, y), v))
      path?.bezierCurveTo(prevX + (x - prevX) / 3, clamp(prevY + (y - yBefore) / 6), x - (x - prevX) / 3, clamp(y - (yAfter - prevY) / 6), x, y)
    } else path?.lineTo(x, y)
    prevY = y
    prevX = x
    lastX = x
  }
  return { path, first, lastX }
}

function strokeLine(f: Frame, s: Series, path: Path2D, color: string | CanvasGradient): void {
  const { ctx, dpr } = f
  ctx.strokeStyle = color
  ctx.lineWidth = s.options.lineWidth * dpr
  ctx.lineJoin = 'round'
  ctx.lineCap = 'butt'
  ctx.setLineDash(dash(s.options.lineStyle, dpr))
  if (s.options.glowOpacity > 0) {
    ctx.save()
    ctx.shadowColor = s.options.color
    ctx.shadowBlur = 6 * dpr // raio nosso; contraste observado, raio universal não medido
    ctx.globalAlpha = Math.min(1, s.options.glowOpacity)
    ctx.stroke(path)
    ctx.restore()
  }
  ctx.stroke(path)
  ctx.setLineDash([])
}

/**
 * Linha com cor por ponto (`ValueDatum.color`): o trecho que chega a um ponto usa a cor dele
 * (a RS Line do original fica verde acima da média e vermelha abaixo). Um caminho por cor.
 */
function drawColoredLine(f: Frame, s: Series): boolean {
  const last = Math.min(f.to + 1, s.data.length - 1)
  const from = Math.max(0, f.from - 1)
  let colored = false
  for (let i = from; i <= last && !colored; i++) colored = !!(s.data[i] as ValueDatum).color
  if (!colored || typeof Path2D === 'undefined') return colored
  const paths = new Map<string, Path2D>()
  const { dpr } = f
  let px = NaN
  let py = NaN
  for (let i = from; i <= last; i++) {
    const d = s.data[i] as ValueDatum
    if (!Number.isFinite(d.value)) {
      px = NaN
      continue
    }
    const x = f.x(i) * dpr
    const y = f.y(d.value) * dpr
    if (!Number.isNaN(px)) {
      const c = d.color ?? s.options.color
      let p = paths.get(c)
      if (!p) paths.set(c, (p = new Path2D()))
      p.moveTo(px, py)
      p.lineTo(x, y)
    }
    px = x
    py = y
  }
  for (const [c, p] of paths) strokeLine(f, s, p, c)
  return true
}

function drawLine(f: Frame, s: Series): void {
  if (s.type === 'line' && drawColoredLine(f, s)) return
  const { path } = tracePath(f, s, s.type === 'step')
  if (!path) return
  const paint = linePaint(f, s)
  strokeLine(f, s, path, paint)
  if (s.type !== 'lineMarkers') return
  const { ctx, dpr } = f
  const r = Math.max(1, Math.min(3, f.spacing * 0.3)) * dpr
  ctx.fillStyle = paint
  ctx.beginPath()
  const last = Math.min(f.to, s.data.length - 1)
  for (let i = Math.max(0, f.from); i <= last; i++) {
    const v = (s.data[i] as ValueDatum).value
    if (!Number.isFinite(v)) continue
    const x = f.x(i) * dpr
    const y = f.y(v) * dpr
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, Math.PI * 2)
  }
  ctx.fill()
}

/** Degradê vertical nosso; os extremos vêm dos controles observados. */
function linePaint(f: Frame, s: Series): string | CanvasGradient {
  if (!s.options.gradientColor) return s.options.color
  const g = f.ctx.createLinearGradient(0, f.top * f.dpr, 0, f.bottom * f.dpr)
  g.addColorStop(0, s.options.color); g.addColorStop(1, s.options.gradientColor)
  return g
}

function drawArea(f: Frame, s: Series): void {
  const { ctx, dpr } = f
  const { path, first, lastX } = tracePath(f, s, false)
  if (!path || Number.isNaN(first)) return
  const fill = new Path2D(path)
  fill.lineTo(lastX, f.bottom * dpr)
  fill.lineTo(first, f.bottom * dpr)
  fill.closePath()
  const g = ctx.createLinearGradient(0, f.top * dpr, 0, f.bottom * dpr)
  g.addColorStop(0, s.options.topColor)
  g.addColorStop(1, s.options.bottomColor)
  ctx.fillStyle = g
  ctx.fill(fill)
  strokeLine(f, s, path, s.options.color)
}

/** Baseline: acima da base em `upColor`/`topColor`, abaixo em `downColor`/`bottomColor`. */
function drawBaseline(f: Frame, s: Series): void {
  const { ctx, dpr } = f
  const { path, first, lastX } = tracePath(f, s, false)
  if (!path || Number.isNaN(first)) return
  const base = s.options.baseValue === 'firstVisible'
    ? s.valueAt(Math.min(s.data.length - 1, Math.max(0, f.visibleFrom ?? f.from)))
    : s.options.baseValue
  if (!Number.isFinite(base)) return
  const y0 = f.y(base) * dpr
  const fill = new Path2D(path)
  fill.lineTo(lastX, y0)
  fill.lineTo(first, y0)
  fill.closePath()
  const w = ctx.canvas.width
  for (const [clipTop, clipBottom, line, start, end] of [
    [f.top * dpr, y0, s.options.upColor, s.options.topColor, s.options.topFillEndColor],
    [y0, f.bottom * dpr, s.options.downColor, s.options.bottomFillStartColor, s.options.bottomColor],
  ] as const) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, clipTop, w, Math.max(0, clipBottom - clipTop))
    ctx.clip()
    if (start && end) {
      const g = ctx.createLinearGradient(0, clipTop, 0, clipBottom)
      g.addColorStop(0, start); g.addColorStop(1, end); ctx.fillStyle = g
    } else ctx.fillStyle = start ?? end ?? 'transparent'
    ctx.fill(fill)
    strokeLine(f, s, path, line)
    ctx.restore()
  }
}
