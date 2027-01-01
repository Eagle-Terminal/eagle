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
  hoveredBar?: number
  spacing: number
  /** x do centro da barra, em px CSS */
  x: (i: number) => number
  /** os termos de `x`: `width − (right + (last − i) + 0,5) × spacing` */
  time: { width: number; right: number; last: number; spacing: number }
  /** y do preço no painel, em px CSS (já com o topo do painel) */
  y: (price: number) => number
  /** os termos de `y` quando ele é linear: `top + (hi − preço) / span × height` */
  price: { top: number; hi: number; span: number; height: number } | null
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

const opaque = new Map<string, boolean>()
/** Cor sem transparência, onde retângulos sobrepostos dão o mesmo que a união deles. */
function isOpaque(color: string): boolean {
  let known = opaque.get(color)
  if (known === undefined) {
    if (opaque.size > 1000) opaque.clear()
    opaque.set(color, (known = /^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{6}ff)|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/i.test(color)))
  }
  return known
}

/**
 * Retângulos em pixels inteiros de uma cor. Um `fillRect` por retângulo dá os mesmos pixels do caminho único e custa bem
 * menos na GPU: o navegador triangula um caminho com milhares de retângulos a cada quadro. O caminho fica para as cores
 * translúcidas com sobreposição, onde somar retângulos escureceria o encontro deles.
 */
function rects(ctx: CanvasRenderingContext2D, color: string, separate: boolean, draw: (rect: (x: number, y: number, w: number, h: number) => void) => void): void {
  ctx.fillStyle = color
  if (separate || (!(ctx.globalAlpha < 1) && isOpaque(color))) return draw((x, y, w, h) => ctx.fillRect(x, y, w, h))
  ctx.beginPath()
  draw((x, y, w, h) => ctx.rect(x, y, w, h))
  ctx.fill()
}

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

function barColor(f: Frame, d: OhlcDatum, i: number): string | undefined {
  return i === f.hoveredBar && d.hoverColor !== undefined ? d.hoverColor ?? undefined : d.color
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
  const groups = byColor(f, s, (d, i) => barColor(f, d, i) ?? (up(s, d, i) ? upColor : downColor))
  for (const [color, idx] of groups) rects(ctx, color, false, (rect) => {
    for (const i of idx) {
      const d = s.data[i] as OhlcDatum
      const cx = D(f.x(i), dpr)
      const left = cx - (thick >> 1)
      // min/max: com Invert scale a máxima fica embaixo (8d8)
      const [yh, yl] = ordered(D(f.y(d.high), dpr), D(f.y(d.low), dpr))
      rect(left, yh, thick, Math.max(1, yl - yh))
      const yc = D(f.y(d.close), dpr) - (thick >> 1)
      if (s.type === 'classicHlc') {
        rect(left - ((tick - thick) >> 1), yc, tick, thick)
      } else {
        rect(left + thick, yc, tick, thick)
        if (s.type === 'ohlc') rect(left - tick, D(f.y(d.open), dpr) - (thick >> 1), tick, thick)
      }
    }
  })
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
  // x do centro e os quatro preços de cada vela em pixels, calculados uma vez para as três partes
  const first = Math.max(0, f.from)
  const count = Math.max(0, Math.min(f.to, s.data.length - 1) - first + 1)
  const px = new Float64Array(count * 5)
  for (let k = 0; k < count; k++) {
    const d = s.data[first + k] as OhlcDatum
    if (!(d.high >= d.low)) continue
    px[k * 5] = D(f.x(first + k), dpr)
    px[k * 5 + 1] = D(f.y(d.open), dpr)
    px[k * 5 + 2] = D(f.y(d.close), dpr)
    px[k * 5 + 3] = D(f.y(d.high), dpr)
    px[k * 5 + 4] = D(f.y(d.low), dpr)
  }
  for (const part of ['wick', 'body', 'border'] as const) {
    if (!s.options[`${part}Visible`]) continue
    const color = (d: OhlcDatum, i: number) => {
      const rising = up(s, d, i)
      const base = rising ? upColor : downColor
      return barColor(f, d, i) ?? (part === 'body' ? base : s.options[`${part}${rising ? 'Up' : 'Down'}Color`] ?? base)
    }
    for (const [c, idx] of byColor(f, s, color)) rects(ctx, c, false, (rect) => {
      for (const i of idx) {
        const at = (i - first) * 5
        const cx = px[at]
        const top = Math.min(px[at + 1], px[at + 2])
        const h = Math.max(1, Math.abs(px[at + 1] - px[at + 2]))
        const left = cx - (body >> 1)
        const yh = Math.min(px[at + 3], px[at + 4])
        const yl = Math.max(px[at + 3], px[at + 4])
        const wl = cx - (wick >> 1)
        if (part === 'wick') {
          // p2a-04: sem corpo nem borda, a haste ocupa toda a máxima–mínima.
          if (!s.options.bodyVisible && !s.options.borderVisible) rect(wl, yh, wick, Math.max(1, yl - yh))
          else {
            if (top > yh) rect(wl, yh, wick, top - yh)
            if (yl > top + h) rect(wl, top + h, wick, yl - top - h)
          }
        } else if (part === 'body') {
          const d = s.data[i] as OhlcDatum
          if (hollow && d.close > d.open && body > 2 * border) continue
          const inset = s.options.borderVisible ? border : 0
          if (body > 2 * inset && h > 2 * inset) rect(left + inset, top + inset, body - 2 * inset, h - 2 * inset)
        } else if (body <= 2 * border || h <= 2 * border) rect(left, top, body, h)
        else {
          rect(left, top, body, border)
          rect(left, top + h - border, body, border)
          rect(left, top + border, border, h - 2 * border)
          rect(left + body - border, top + border, border, h - 2 * border)
        }
      }
    })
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
  for (const [color, g] of groups) rects(ctx, color, false, (rect) => {
    for (let k = 0; k < g.length; k += 3) rect(g[k], g[k + 1], 1, Math.max(1, g[k + 2] - g[k + 1]))
  })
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
  // Keep the histogram on the same projection as the oscillator. A single
  // stroked path of hundreds of separate segments is expensive to rasterize.
  if (s.options.maxColumnWidth === 1) {
    const zero = f.y(0) * dpr
    const first = Math.max(0, f.from)
    const xy = pointsOf(f, s.data, first, last)
    for (const [color, indices] of groups) {
      ctx.fillStyle = color
      for (const i of indices) {
        const k = 2 * (i - first)
        const tip = xy[k + 1]
        if (tip !== zero) ctx.fillRect(xy[k] - dpr / 2, zero, dpr, tip - zero)
      }
    }
    ctx.restore()
    return
  }
  // colunas vizinhas ficam a pelo menos `floor(spacing × dpr)` px: mais estreitas que isso, nunca se sobrepõem
  const separate = w <= Math.floor(f.spacing * dpr)
  for (const [color, idx] of groups) rects(ctx, color, separate, (rect) => {
    for (const i of idx) {
      const y = D(f.y((s.data[i] as ValueDatum).value), dpr)
      const cx = D(f.x(i), dpr)
      rect(cx - (w >> 1), Math.min(y, base), w, Math.max(1, Math.abs(base - y)))
    }
  })
  ctx.restore()
}

// A line plotted over the histogram can cover small values completely, especially
// in older history. Keep one colored pixel at zero, on the value's side, without
// moving the tip, changing the scale or painting gaps and exact zeros.
export function drawHistogramBases(f: Frame, s: Series): void {
  if (!s.options.visible || s.type !== 'columns' || s.options.maxColumnWidth !== 1) return
  const { ctx, dpr } = f
  const zero = f.y(0) * dpr
  const end = Math.min(f.to, s.data.length - 1)
  ctx.save()
  ctx.globalAlpha = s.options.opacity
  for (let i = Math.max(0, f.from); i <= end; i++) {
    const d = s.data[i] as ValueDatum
    if (!d.color || !Number.isFinite(d.value) || d.value === 0) continue
    const distance = f.y(d.value) * dpr - zero
    if (Math.abs(distance) > 3 * dpr) continue
    ctx.fillStyle = d.color
    ctx.fillRect(Math.floor(f.x(i) * dpr), Math.round(zero) + (distance < 0 ? -1 : 0), 1, 1)
  }
  ctx.restore()
}

/**
 * x e y, em pixels do dispositivo, dos pontos `a`…`b` de uma série: `[x, y, x, y, …]`, com y NaN nos buracos. É a mesma
 * conta de `f.x` e `f.y`, na mesma ordem, sem uma cadeia de chamadas por ponto. O vetor vale até a próxima chamada.
 */
let points = new Float64Array(8192)
export function pointsOf(f: Frame, data: Series['data'], a: number, b: number): Float64Array {
  const n = Math.max(0, b - a + 1)
  if (points.length < 2 * n) points = new Float64Array(4 * n)
  const { dpr, price } = f
  const { width, right, last, spacing } = f.time
  for (let k = 0; k < n; k++) {
    const i = a + k
    const v = (data[i] as ValueDatum).value
    points[2 * k] = (width - (right + (last - i) + 0.5) * spacing) * dpr
    points[2 * k + 1] = !Number.isFinite(v) ? NaN : price ? (price.top + ((price.hi - v) / price.span) * price.height) * dpr : f.y(v) * dpr
  }
  return points
}

/** Uma linha simples direto no contexto: um Path2D por linha e por quadro só serviria para ser traçado uma vez. */
function strokePlain(f: Frame, s: Series): void {
  const { ctx } = f
  const a = Math.max(0, f.from - 1)
  const b = Math.min(f.to + 1, s.data.length - 1)
  const p = pointsOf(f, s.data, a, b)
  ctx.beginPath()
  let drawing = false
  for (let k = 0, end = 2 * (b - a + 1); k < end; k += 2) {
    const y = p[k + 1]
    if (Number.isNaN(y)) drawing = false
    else if (drawing) ctx.lineTo(p[k], y)
    else {
      ctx.moveTo(p[k], y)
      drawing = true
    }
  }
  strokeLine(f, s, null, linePaint(f, s))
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

/** Traça `path` ou, com `null`, o caminho aberto no contexto. */
function strokeLine(f: Frame, s: Series, path: Path2D | null, color: string | CanvasGradient): void {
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
    if (path) ctx.stroke(path)
    else ctx.stroke()
    ctx.restore()
  }
  if (path) ctx.stroke(path)
  else ctx.stroke()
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
  const at = pointsOf(f, s.data, from, last)
  let px = NaN
  let py = NaN
  for (let i = from; i <= last; i++) {
    const d = s.data[i] as ValueDatum
    const x = at[2 * (i - from)]
    const y = at[2 * (i - from) + 1]
    if (Number.isNaN(y)) {
      px = NaN
      continue
    }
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
  if (s.type === 'line') {
    if (drawColoredLine(f, s)) return
    if (!s.options.smoothing) return strokePlain(f, s)
  }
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
