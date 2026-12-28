import { Primitive, type PrimitiveView } from '../primitives.ts'
import type { Anchor, LineStyle } from '../types.ts'
import { dateRangeLabel, levelText, lineStats, measureStats, priceRangeLabel, type StatLine, UP, DOWN } from './format.ts'
import { extendSegment, inRect, offset, perpendicular, rectOf, segmentInRect, distToSegment, type Pt, type Rect } from './geometry.ts'
import { renderDrawing } from './render.ts'
import { toolDefaults } from './tools.ts'
import type { DrawingOptions, DrawingSpec, DrawingStyle, LabelPosition, Level, ToolId } from './types.ts'

/** Tolerância do clique sobre um traço, em px (desenhada por nós). */
export const HIT = 5
/** distância entre o rótulo de estatísticas e o meio da linha (18 px no original, com a caixa) */
const LABEL_GAP = 14

export interface ShapeStroke {
  a: Pt
  b: Pt
  color: string
  width: number
  style: LineStyle
  /** traço próprio (px), no lugar do padrão do estilo */
  dash?: number[]
}

/** Caixa de texto: linhas, ponto de referência e alinhamento em relação a ele. */
export interface ShapeLabel {
  lines: StatLine[]
  x: number
  y: number
  align: 'left' | 'center' | 'right'
  /** alinhamento das linhas dentro da caixa (padrão: o de `align`) */
  textAlign?: 'left' | 'center' | 'right'
  /** `above`: a caixa termina em `y`; `below`: começa em `y`; `middle`: centrada */
  valign: 'above' | 'below' | 'middle'
  color: string
  background?: string
  border?: string
  size: number
  lineHeight: number
  padX: number
  padY: number
  radius: number
  weight?: number
  italic?: boolean
  underline?: boolean
  /** caixa do Text: conta para o clique */
  hit?: boolean
}

export interface Shape {
  strokes: ShapeStroke[]
  fills: { poly: Pt[]; color: string }[]
  arrows: { tip: Pt; from: Pt; color: string }[]
  dots: { at: Pt; color: string }[]
  labels: ShapeLabel[]
}

/** Estilo dos rótulos de estatísticas (caixa `#1A1A2D`, texto `#D3D5DA`, medidos nas capturas). */
export const STATS_LABEL = { background: '#1A1A2D', color: '#D3D5DA', size: 13, lineHeight: 18, padX: 8, padY: 5, radius: 4 }
/** Rótulo dos ranges: caixa branca, texto escuro. */
export const RANGE_LABEL = { background: '#FFFFFF', color: '#131722', size: 12, lineHeight: 15, padX: 6, padY: 4, radius: 2 }
/** Traço da cruz do Measure. */
const MEASURE_DASH = [4, 4]
/** Fundo do Text selecionado (azul a ≈ 15%). */
export const TEXT_SELECTED = 'rgba(41, 98, 255, 0.15)'

let seq = 0
/** Id novo de desenho (o original usa um id texto por desenho; o formato não foi lido). */
export function newDrawingId(): string {
  seq = (seq + 1) % 1e6
  return `d${Date.now().toString(36)}${seq.toString(36)}`
}

const alphas = new Map<string, string>()
export function withAlpha(hex: string, alpha: number): string {
  const key = `${hex}|${alpha}`
  let color = alphas.get(key)
  if (color === undefined) {
    if (alphas.size > 500) alphas.clear()
    alphas.set(key, (color = mixAlpha(hex, alpha)))
  }
  return color
}

function mixAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex)
  if (!m) return hex
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16))
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/**
 * Um desenho: um primitive com tipo, estilo e opções das ferramentas do original. As alças, o
 * hit-testing e a seleção por área saem da mesma forma (`shape`) que é desenhada.
 */
export class Drawing extends Primitive {
  type: ToolId
  style: DrawingStyle
  options: DrawingOptions
  text: string
  locked: boolean
  hidden: boolean
  /** prévia da criação: traços tracejados */
  preview = false
  /** Hide All (só nesta sessão, não é gravado) */
  suppressed = false
  /** Hide All Annotations: some o texto escrito no desenho (só nesta sessão) */
  annotationsHidden = false
  /** fora dos timeframes da aba Visibility */
  offTimeframe = false
  /** caixas dos rótulos do último desenho (clicáveis) */
  labelRects: Rect[] = []
  private textRect: Rect | null = null

  constructor(spec: DrawingSpec) {
    super(spec.id, spec.points.map((p) => ({ ...p })))
    this.type = spec.type
    this.style = structuredClone(spec.style)
    this.options = { ...spec.options }
    this.text = spec.text
    this.locked = spec.locked
    this.hidden = spec.hidden
    this.handleColor = this.color
  }

  /** Desenho novo com os padrões de fábrica (ou os guardados, em `overrides`). */
  static create(type: ToolId, points: Anchor[], overrides: { style?: Partial<DrawingStyle>; options?: Partial<DrawingOptions> } = {}, id = newDrawingId()): Drawing {
    const d = toolDefaults(type)
    return new Drawing({
      id,
      type,
      points,
      style: { ...d.style, ...structuredClone(overrides.style ?? {}) },
      options: { ...d.options, ...(overrides.options ?? {}) },
      text: '',
      locked: false,
      hidden: false,
    })
  }

  toSpec(): DrawingSpec {
    return {
      id: this.id,
      type: this.type,
      points: this.anchors.map((p) => ({ ...p })),
      style: structuredClone(this.style),
      options: { ...this.options },
      text: this.text,
      locked: this.locked,
      hidden: this.hidden,
    }
  }

  /** Volta ao estado de `spec` (desfazer). */
  assign(spec: DrawingSpec): void {
    this.anchors = spec.points.map((p) => ({ ...p }))
    this.style = structuredClone(spec.style)
    this.options = { ...spec.options }
    this.text = spec.text
    this.locked = spec.locked
    this.hidden = spec.hidden
  }

  /** Fora da tela: oculto pelo Hide (gravado) ou pelo Hide All (da sessão). */
  get invisible(): boolean {
    return this.hidden || this.suppressed || this.offTimeframe
  }

  /** Cor dos badges e das alças: a da linha (no Text, a do texto). */
  get color(): string {
    return (this.type === 'text' ? this.style.textColor : this.style.lineColor).slice(0, 7)
  }

  /** Pontos em pixels. */
  px(view: PrimitiveView): Pt[] {
    return this.anchors.map((p) => ({ x: view.timeToX(p.time), y: view.priceToY(p.price) }))
  }

  // --- forma ---------------------------------------------------------------------------------

  /**
   * Trecho horizontal que o desenho pode ocupar, em px, com `pad` de cada lado; `null` quando ele se estende até a borda
   * da área (Extend, linhas horizontais) ou é inclinado para fora dos próprios pontos (canais).
   */
  private span(view: PrimitiveView, pad: number): { left: number; right: number } | null {
    const s = this.style
    const o = this.options
    switch (this.type) {
      case 'horizontalLine':
      case 'crossLine':
      case 'parallelChannel':
      case 'fibChannel':
        return null
      case 'horizontalRay':
        return { left: Math.min(view.timeToX(this.anchors[0].time), view.right) - pad, right: Infinity }
      case 'verticalLine':
        break
      default:
        if (s.extendLeft || s.extendRight || o.extendLines) return null
    }
    let left = Infinity
    let right = -Infinity
    for (const p of this.anchors) {
      const x = view.timeToX(p.time)
      if (x < left) left = x
      if (x > right) right = x
    }
    return left <= right ? { left: left - pad, right: right + pad } : null
  }

  /** O que um texto pode avançar para fora dos pontos, com folga: mais largo que qualquer rótulo de estatísticas. */
  private get reach(): number {
    let chars = this.text.length
    if (this.type === 'fibRetracement') for (const l of this.style.levels) chars = Math.max(chars, (l.text?.length ?? 0) + 40)
    return Math.max(600, chars * this.style.fontSize * 1.5 + 100)
  }

  /** `labels` falso: só os traços e áreas, para o clique, sem montar os textos. */
  shape(view: PrimitiveView, labels = true): Shape {
    const sh: Shape = { strokes: [], fills: [], arrows: [], dots: [], labels: [] }
    const s = this.style
    const o = this.options
    const P = this.px(view)
    if (!P.length) return sh
    const width = s.lineWidth + (this.selected ? 1 : 0)
    const lineStyle: LineStyle = this.preview ? 'dashed' : s.lineStyle
    const area: Rect = { left: view.left, right: view.right, top: view.top, bottom: view.bottom }
    const line = (a: Pt, b: Pt, color = s.lineColor, w = width, st = lineStyle) => sh.strokes.push({ a, b, color, width: w, style: this.preview ? 'dashed' : st })
    const [a, b] = [P[0], P[1] ?? P[0]]
    switch (this.type) {
      case 'trendline':
      case 'extendedLine':
      case 'ray':
      case 'infoLine':
      case 'arrow': {
        if (P.length < 2) break
        const [ea, eb] = extendSegment(a, b, s.extendLeft, s.extendRight, area)
        line(ea, eb)
        if (s.rightEnd === 'arrow') sh.arrows.push({ tip: b, from: a, color: s.lineColor })
        if (s.leftEnd === 'arrow') sh.arrows.push({ tip: a, from: b, color: s.lineColor })
        if (o.showMiddlePoint) sh.dots.push({ at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, color: s.lineColor })
        if (labels && o.showPriceLabels)
          for (const [i, p] of [a, b].entries())
            sh.labels.push({ ...STATS_LABEL, background: undefined, color: s.lineColor, lines: [{ text: view.formatPrice(this.anchors[i].price) }], x: p.x, y: p.y - 6, align: 'center', valign: 'above' })
        if (labels && (o.alwaysShowStats || this.selected || this.hovered || this.preview)) {
          const lines = lineStats(o, this.statsInput(view, a, b))
          if (lines.length) sh.labels.push(this.statsLabel(lines, a, b, o.statsPosition))
        }
        break
      }
      case 'horizontalLine':
      case 'horizontalRay': {
        line(this.type === 'horizontalRay' ? a : { x: area.left, y: a.y }, { x: area.right, y: a.y })
        if (this.text && !this.annotationsHidden) sh.labels.push(this.lineText(this.type === 'horizontalRay' ? a.x : area.left, area.right, a.y))
        break
      }
      case 'verticalLine':
        line({ x: a.x, y: area.top }, { x: a.x, y: area.bottom })
        break
      case 'crossLine':
        line({ x: area.left, y: a.y }, { x: area.right, y: a.y })
        line({ x: a.x, y: area.top }, { x: a.x, y: area.bottom })
        break
      case 'parallelChannel':
      case 'fibChannel':
        this.channelShape(sh, P, area, width)
        break
      case 'flatTopBottom': {
        if (P.length < 2) break
        line(a, b)
        if (P.length < 3) break
        const yf = P[2].y
        const fa = { x: a.x, y: yf }
        const fb = { x: b.x, y: yf }
        line(fa, fb)
        if (s.fillEnabled) sh.fills.push({ poly: [a, b, fb, fa], color: s.fillColor })
        line(a, fa, s.lineColor, 1, 'dotted')
        line(b, fb, s.lineColor, 1, 'dotted')
        break
      }
      case 'fibRetracement':
        this.fibShape(sh, P, area, view, labels)
        break
      case 'rectangle': {
        if (P.length < 2) break
        const r = rectOf(a, b)
        const left = s.extendLeft ? area.left : r.left
        const right = s.extendRight ? area.right : r.right
        if (s.fillEnabled) sh.fills.push({ poly: corners({ ...r, left, right }), color: s.fillColor })
        line({ x: left, y: r.top }, { x: right, y: r.top })
        line({ x: left, y: r.bottom }, { x: right, y: r.bottom })
        line({ x: r.left, y: r.top }, { x: r.left, y: r.bottom })
        line({ x: r.right, y: r.top }, { x: r.right, y: r.bottom })
        if (s.middleLine.enabled) {
          const ym = (r.top + r.bottom) / 2
          line({ x: left, y: ym }, { x: right, y: ym }, s.middleLine.color, s.middleLine.width, s.middleLine.style)
        }
        if (this.text && !this.annotationsHidden) sh.labels.push(this.boxText(r))
        break
      }
      case 'measure': {
        if (P.length < 2) break
        this.measureShape(sh, a, b, this.anchors[0].price, this.anchors[1].price, view)
        if (s.trendLine.enabled) line(a, b, s.trendLine.color, s.trendLine.width, s.trendLine.style)
        break
      }
      case 'priceRange': {
        if (P.length < 2) break
        const r = rectOf(a, b)
        const right = s.extendRight ? area.right : r.right
        if (s.fillEnabled) sh.fills.push({ poly: corners({ ...r, right }), color: s.fillColor })
        line({ x: r.left, y: a.y }, { x: right, y: a.y })
        line({ x: r.left, y: b.y }, { x: right, y: b.y })
        const xm = (r.left + r.right) / 2
        if (o.middleArrow) {
          line({ x: xm, y: a.y }, { x: xm, y: b.y })
          sh.arrows.push({ tip: { x: xm, y: b.y }, from: { x: xm, y: a.y }, color: s.lineColor })
        }
        const text = priceRangeLabel(o, this.anchors[0].price, this.anchors[1].price, view.digits)
        if (text) sh.labels.push(this.rangeLabel([text], xm, r.top))
        break
      }
      case 'dateRange': {
        if (P.length < 2) break
        const r = rectOf(a, b)
        if (s.fillEnabled) sh.fills.push({ poly: corners(r), color: s.fillColor })
        line({ x: a.x, y: r.top }, { x: a.x, y: r.bottom })
        line({ x: b.x, y: r.top }, { x: b.x, y: r.bottom })
        const ym = (r.top + r.bottom) / 2
        if (o.middleArrow) {
          line({ x: a.x, y: ym }, { x: b.x, y: ym })
          sh.arrows.push({ tip: { x: b.x, y: ym }, from: { x: a.x, y: ym }, color: s.lineColor })
        }
        if (!labels) break
        const [i0, i1] = [view.timeToIndex(this.anchors[0].time), view.timeToIndex(this.anchors[1].time)]
        const lines = dateRangeLabel(o, i1 - i0, this.anchors[1].time - this.anchors[0].time, rangeVolume(view, i0, i1))
        if (lines.length) sh.labels.push(this.rangeLabel(lines, (r.left + r.right) / 2, r.top))
        break
      }
      case 'text': {
        const label: ShapeLabel = {
          lines: (this.text || ' ').split('\n').map((t) => ({ text: t })),
          x: a.x,
          y: a.y,
          align: 'left',
          valign: 'below',
          color: s.textColor,
          background: s.backgroundEnabled ? s.backgroundColor : this.selected ? TEXT_SELECTED : undefined,
          border: s.borderEnabled ? s.borderColor : undefined,
          size: s.fontSize,
          lineHeight: Math.round(s.fontSize * 1.3),
          padX: 6,
          padY: 6,
          radius: 2,
          weight: s.bold ? 600 : 400,
          italic: s.italic,
          underline: s.underline,
          hit: true,
        }
        sh.labels.push(label)
        break
      }
    }
    return sh
  }

  private statsInput(view: PrimitiveView, a: Pt, b: Pt) {
    const [p0, p1] = this.anchors
    return {
      from: p0.price,
      to: p1.price,
      bars: view.timeToIndex(p1.time) - view.timeToIndex(p0.time),
      seconds: p1.time - p0.time,
      dx: b.x - a.x,
      dy: b.y - a.y,
      digits: view.digits,
    }
  }

  /** Rótulo de estatísticas da Trendline/Info Line na posição escolhida ("Top Center"…). */
  private statsLabel(lines: StatLine[], a: Pt, b: Pt, pos: LabelPosition): ShapeLabel {
    const [l, r] = a.x <= b.x ? [a, b] : [b, a]
    const top = pos.startsWith('top')
    const h = pos.endsWith('Left') ? 'left' : pos.endsWith('Right') ? 'right' : 'center'
    const p = h === 'left' ? l : h === 'right' ? r : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    return { ...STATS_LABEL, lines, x: p.x, y: top ? p.y - LABEL_GAP : p.y + LABEL_GAP, align: h, valign: top ? 'above' : 'below' }
  }

  private rangeLabel(texts: string[], x: number, top: number): ShapeLabel {
    const o = this.options
    const below = o.labelPosition.startsWith('bottom')
    return {
      ...RANGE_LABEL,
      background: o.labelBackground ? RANGE_LABEL.background : undefined,
      color: o.labelBackground ? RANGE_LABEL.color : this.style.lineColor,
      lines: texts.map((text) => ({ text })),
      x,
      y: below ? top : top - 4,
      align: 'center',
      valign: below ? 'below' : 'above',
    }
  }

  /** Texto escrito numa linha horizontal (aba Text). */
  private lineText(left: number, right: number, y: number): ShapeLabel {
    const s = this.style
    const x = s.textAlignH === 'left' ? left + 4 : s.textAlignH === 'right' ? right - 4 : (left + right) / 2
    const valign = s.textAlignV === 'top' ? 'above' : s.textAlignV === 'bottom' ? 'below' : 'middle'
    return { ...this.textStyle(), lines: this.text.split('\n').map((t) => ({ text: t })), x, y: valign === 'middle' ? y : y + (valign === 'above' ? -2 : 2), align: s.textAlignH, valign }
  }

  /** Texto dentro de um retângulo (aba Text). */
  private boxText(r: Rect): ShapeLabel {
    const s = this.style
    const x = s.textAlignH === 'left' ? r.left + 4 : s.textAlignH === 'right' ? r.right - 4 : (r.left + r.right) / 2
    const y = s.textAlignV === 'top' ? r.top : s.textAlignV === 'bottom' ? r.bottom : (r.top + r.bottom) / 2
    const valign = s.textAlignV === 'top' ? 'below' : s.textAlignV === 'bottom' ? 'above' : 'middle'
    return { ...this.textStyle(), lines: this.text.split('\n').map((t) => ({ text: t })), x, y, align: s.textAlignH, valign }
  }

  private textStyle() {
    const s = this.style
    return { color: s.textColor, size: s.fontSize, lineHeight: Math.round(s.fontSize * 1.3), padX: 2, padY: 2, radius: 0, weight: s.bold ? 600 : 400, italic: s.italic, underline: s.underline }
  }

  /** Canais: os níveis ficam a `nível × d` da base, na perpendicular (doc 04, "Parte 1"). */
  private channelShape(sh: Shape, P: Pt[], area: Rect, width: number): void {
    const s = this.style
    const [a, b] = P
    if (P.length < 2) return
    const stroke = (p: Pt, q: Pt, color: string, w: number, st: LineStyle) => {
      const [ea, eb] = extendSegment(p, q, s.extendLeft, s.extendRight, area)
      sh.strokes.push({ a: ea, b: eb, color, width: w, style: this.preview ? 'dashed' : st })
    }
    if (P.length < 3) {
      stroke(a, b, s.lineColor, width, s.lineStyle)
      return
    }
    const { n, d } = perpendicular(a, b, P[2])
    const levels = s.levels.filter((l) => l.enabled).sort((x, y) => x.value - y.value)
    const fib = this.type === 'fibChannel'
    if (s.fillEnabled && levels.length) {
      const lo = fib ? levels[0].value : 0
      const hi = fib ? levels[levels.length - 1].value : 1
      const color = fib ? withAlpha(s.fillColor, s.fillOpacity) : s.fillColor
      sh.fills.push({ poly: [offset(a, n, d * lo), offset(b, n, d * lo), offset(b, n, d * hi), offset(a, n, d * hi)], color })
    }
    for (const l of levels) {
      const color = fib ? (s.singleColor ? s.lineColor : l.color) : l.color
      const st: LineStyle = fib ? s.levelLineStyle : l.value === 0 || l.value === 1 ? s.lineStyle : 'dashed'
      stroke(offset(a, n, d * l.value), offset(b, n, d * l.value), color, fib ? s.levelLineWidth + (this.selected ? 1 : 0) : width, st)
    }
  }

  /** Fibonacci Retracement: 0 no 2º ponto e 1 no 1º; faixas na cor do nível de baixo. */
  private fibShape(sh: Shape, P: Pt[], area: Rect, view: PrimitiveView, labels: boolean): void {
    const s = this.style
    const o = this.options
    if (P.length < 2) return
    const [a, b] = P
    const [p0, p1] = this.anchors
    const left = s.extendLeft || o.extendLines ? area.left : Math.min(a.x, b.x)
    const right = o.extendLines ? area.right : Math.max(a.x, b.x)
    const levels = s.levels.filter((l) => l.enabled).sort((x, y) => x.value - y.value)
    const priceOf = (l: Level) => (o.reverse ? p0.price + (p1.price - p0.price) * l.value : p1.price + (p0.price - p1.price) * l.value)
    const ys = levels.map((l) => view.priceToY(priceOf(l)))
    if (s.fillEnabled)
      for (let i = 0; i + 1 < levels.length; i++)
        sh.fills.push({ poly: corners({ left, right, top: Math.min(ys[i], ys[i + 1]), bottom: Math.max(ys[i], ys[i + 1]) }), color: withAlpha(levels[i].color, s.fillOpacity) })
    levels.forEach((l, i) => {
      const color = s.singleColor ? s.lineColor : l.color
      sh.strokes.push({ a: { x: left, y: ys[i] }, b: { x: right, y: ys[i] }, color, width: s.levelLineWidth + (this.selected ? 1 : 0), style: this.preview ? 'dashed' : s.levelLineStyle })
      if (!labels) return
      const parts: string[] = []
      if (o.showLevels) parts.push(o.showPercents ? `${levelText(l.value * 100)}%` : levelText(l.value))
      if (o.showPrices) parts.push(`($${view.formatPrice(priceOf(l))})`)
      if (o.showLevelText && l.text) parts.push(l.text)
      if (!parts.length) return
      const x = o.labelH === 'left' ? left + 6 : o.labelH === 'right' ? right - 6 : (left + right) / 2
      const valign = o.labelV === 'top' ? 'above' : o.labelV === 'bottom' ? 'below' : 'middle'
      sh.labels.push({ lines: [{ text: parts.join(' ') }], x, y: ys[i] + (valign === 'below' ? 2 : valign === 'above' ? -2 : 0), align: o.labelH, valign, color, size: s.fontSize, lineHeight: s.fontSize + 3, padX: 0, padY: 0, radius: 0 })
    })
    if (s.trendLine.enabled) sh.strokes.push({ a, b, color: s.trendLine.color, width: s.trendLine.width, style: s.trendLine.style })
  }

  /** Measure (e a régua com Shift): caixa verde/vermelha a 8%, cruz tracejada e o rótulo (linhas à esquerda). */
  private measureShape(sh: Shape, a: Pt, b: Pt, from: number, to: number, view: PrimitiveView): void {
    const r = rectOf(a, b)
    const up = to >= from
    const color = up ? UP : DOWN
    sh.fills.push({ poly: corners(r), color: withAlpha(color, 0.08) })
    const xm = (r.left + r.right) / 2
    const ym = (r.top + r.bottom) / 2
    // cruz de 2 px, traço 4 por 4 (medidos no original, 25/10)
    sh.strokes.push({ a: { x: r.left, y: ym }, b: { x: r.right, y: ym }, color, width: 2, style: 'dashed', dash: MEASURE_DASH })
    sh.strokes.push({ a: { x: xm, y: r.top }, b: { x: xm, y: r.bottom }, color, width: 2, style: 'dashed', dash: MEASURE_DASH })
    const [t0, t1] = [this.anchors[0].time, this.anchors[1].time]
    const bars = view.timeToIndex(t1) - view.timeToIndex(t0)
    const lines = measureStats(from, to, bars, t1 - t0, view.digits)
    // rótulo por cima da caixa no positivo e por baixo no negativo (12 px de folga)
    sh.labels.push({ ...STATS_LABEL, ...(view.measurementStyle ? { background: view.measurementStyle.background, color: view.measurementStyle.text } : {}), lines, x: xm, y: up ? r.top - 12 : r.bottom + 12, align: 'center', textAlign: 'left', valign: up ? 'above' : 'below', padY: 6 })
  }

  draw(ctx: CanvasRenderingContext2D, view: PrimitiveView): void {
    if (this.invisible) return this.setRects([], null)
    this.handleColor = this.color
    const span = this.span(view, this.reach)
    if (span && (span.right < view.left || span.left > view.right)) return this.setRects([], null)
    renderDrawing(ctx, this, this.shape(view))
  }

  // --- alças, clique e movimento ----------------------------------------------------------------

  handles(view: PrimitiveView): Pt[] {
    const P = this.px(view)
    if (!P.length) return []
    const [a, b] = [P[0], P[1] ?? P[0]]
    switch (this.type) {
      case 'text':
        return []
      case 'horizontalLine':
      case 'horizontalRay':
        return [{ x: Math.min(view.right - 8, Math.max(view.left + 8, a.x)), y: a.y }]
      case 'verticalLine':
      case 'crossLine':
        return [a]
      case 'rectangle': {
        const r = rectOf(a, b)
        const xm = (r.left + r.right) / 2
        const ym = (r.top + r.bottom) / 2
        return [
          { x: r.left, y: r.top },
          { x: xm, y: r.top },
          { x: r.right, y: r.top },
          { x: r.right, y: ym },
          { x: r.right, y: r.bottom },
          { x: xm, y: r.bottom },
          { x: r.left, y: r.bottom },
          { x: r.left, y: ym },
        ]
      }
      case 'parallelChannel':
      case 'fibChannel': {
        if (P.length < 3) return P
        const { n, d } = perpendicular(a, b, P[2])
        const mid = (p: Pt, q: Pt) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
        const pa = offset(a, n, d)
        const pb = offset(b, n, d)
        return [a, b, pa, pb, mid(a, b), mid(pa, pb), offset(mid(a, b), n, d / 2)]
      }
      case 'flatTopBottom':
        return P.length < 3 ? P : [a, b, { x: (a.x + b.x) / 2, y: P[2].y }]
      default:
        return P.slice(0, 2)
    }
  }

  moveHandle(k: number, x: number, y: number, view: PrimitiveView): void {
    const at = (px: number, py: number): Anchor => ({ time: view.xToTime(px), price: view.yToPrice(py) })
    const P = this.px(view)
    switch (this.type) {
      case 'rectangle': {
        const r = rectOf(P[0], P[1])
        if (k === 0 || k === 6 || k === 7) r.left = x
        if (k === 2 || k === 3 || k === 4) r.right = x
        if (k === 0 || k === 1 || k === 2) r.top = y
        if (k === 4 || k === 5 || k === 6) r.bottom = y
        this.anchors = [at(r.left, r.top), at(r.right, r.bottom)]
        return
      }
      case 'parallelChannel':
      case 'fibChannel': {
        if (P.length < 3) {
          this.anchors[k] = at(x, y)
          return
        }
        const { n, d } = perpendicular(P[0], P[1], P[2])
        if (k === 0 || k === 1) {
          // a ponta da base anda; a largura fica
          P[k] = { x, y }
          const q = perpendicular(P[0], P[1], P[0])
          const third = offset(P[0], q.n, d)
          this.anchors = [at(P[0].x, P[0].y), at(P[1].x, P[1].y), at(third.x, third.y)]
        } else if (k === 4) {
          // a base anda na perpendicular; a paralela fica
          const s = perpendicular(P[0], P[1], { x, y }).d
          const a2 = offset(P[0], n, s)
          const b2 = offset(P[1], n, s)
          this.anchors = [at(a2.x, a2.y), at(b2.x, b2.y), this.anchors[2]]
        } else if (k === 6) {
          const c = offset({ x: (P[0].x + P[1].x) / 2, y: (P[0].y + P[1].y) / 2 }, n, d / 2)
          this.translate(this.anchors.map((p) => ({ ...p })), x - c.x, y - c.y, view)
        } else {
          // pontas e meio da paralela: a largura passa a ser a distância até o cursor
          this.anchors[2] = at(x, y)
        }
        return
      }
      case 'flatTopBottom':
        if (k === 2) this.anchors[2] = { time: this.anchors[2].time, price: view.yToPrice(y) }
        else this.anchors[k] = at(x, y)
        return
      case 'horizontalLine':
      case 'horizontalRay':
        this.anchors[0] = at(this.type === 'horizontalLine' ? view.timeToX(this.anchors[0].time) : x, y)
        return
      default:
        this.anchors[k] = at(x, y)
    }
  }

  /** Move o desenho inteiro `dx`, `dy` px a partir dos pontos `start` (barras inteiras no tempo). */
  translate(start: Anchor[], dx: number, dy: number, view: PrimitiveView): void {
    const di = Math.round(dx / (view.spacing || 1))
    this.anchors = start.map((p) => ({
      time: di ? view.indexToTime(view.timeToIndex(p.time) + di) : p.time,
      price: view.yToPrice(view.priceToY(p.price) + dy),
    }))
  }

  moveBy(dx: number, dy: number, view: PrimitiveView): void {
    this.translate(this.anchors, dx, dy, view)
  }

  hitTest(x: number, y: number, view: PrimitiveView): boolean {
    if (this.invisible) return false
    const p = { x, y }
    if (this.labelRects.some((r) => inRect(p, r)) || !!this.textRect && inRect(p, this.textRect)) return true
    const s = this.style
    const span = this.span(view, HIT + Math.max(s.lineWidth, s.levelLineWidth, s.middleLine.width, s.trendLine.width, 2) + 1)
    if (span && (x < span.left || x > span.right)) return false
    return this.shape(view, false).strokes.some((t) => distToSegment(p, t.a, t.b) <= HIT + t.width / 2)
  }

  /** O desenho cruza a área (seleção por área com Ctrl + arrastar)? */
  intersects(area: Rect, view: PrimitiveView): boolean {
    if (this.invisible) return false
    const sh = this.shape(view)
    return sh.strokes.some((s) => segmentInRect(s.a, s.b, area)) || this.px(view).some((q) => inRect(q, area)) || this.labelRects.some((r) => overlaps(r, area))
  }

  /** Caixas dos rótulos e do texto, guardadas pelo desenho (clicáveis). */
  setRects(labels: Rect[], text: Rect | null): void {
    this.labelRects = labels
    this.textRect = text
  }

  /**
   * Badges nas escalas: preços e datas dos pontos quando selecionado (na cor do desenho); o preço
   * da Horizontal Line/Ray e da Cross Line e a data da Vertical/Cross Line sempre que ligados.
   */
  axisMarks(): { prices: number[]; times: number[] } {
    if (this.invisible) return { prices: [], times: [] }
    const prices = new Set<number>()
    const times = new Set<number>()
    if (this.selected) for (const p of this.anchors) { prices.add(p.price); times.add(p.time) }
    if (this.selected && this.type === 'flatTopBottom' && this.anchors[2]) times.delete(this.anchors[2].time)
    const o = this.options
    if (o.showPriceLabel && (this.type === 'horizontalLine' || this.type === 'horizontalRay' || this.type === 'crossLine')) prices.add(this.anchors[0].price)
    if (o.showTimeLabel && (this.type === 'verticalLine' || this.type === 'crossLine')) times.add(this.anchors[0].time)
    return { prices: [...prices], times: [...times] }
  }
}

function corners(r: Rect): Pt[] {
  return [
    { x: r.left, y: r.top },
    { x: r.right, y: r.top },
    { x: r.right, y: r.bottom },
    { x: r.left, y: r.bottom },
  ]
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top
}

/** Volume somado das barras do intervalo (Date Range); sem volume na fonte, `null`. */
function rangeVolume(view: PrimitiveView, i0: number, i1: number): number | null {
  const [lo, hi] = i0 <= i1 ? [i0, i1] : [i1, i0]
  let sum = 0
  let any = false
  for (let i = lo; i <= hi; i++) {
    const v = view.bar(i)?.volume
    if (v !== undefined && Number.isFinite(v)) [sum, any] = [sum + v, true]
  }
  return any ? sum : null
}

export { UP, DOWN }
