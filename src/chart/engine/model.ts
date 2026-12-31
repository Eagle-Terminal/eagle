import { PriceScale } from './core/priceScale.ts'
import type { Primitive } from './primitives.ts'
import type { Badge, Band, Datum, Marker, OhlcDatum, PaneOptions, PriceBox, PriceLine, PriceMode, Segment, SeriesOptions, SeriesType, Table, TextLabel, ValueDatum } from './types.ts'
import { OHLC_TYPES } from './types.ts'

/** O que o modelo pede ao gráfico: redesenhar tudo ou só a faixa a partir de uma barra. */
export interface Host {
  invalidate(what: 'all' | 'top' | 'axis' | 'cursor' | 'drawings'): void
  invalidateFrom(index: number): void
}

const SERIES_DEFAULTS: SeriesOptions = {
  bodyVisible: true, borderVisible: true, wickVisible: true, previousClose: false,
  borderUpColor: null, borderDownColor: null, wickUpColor: null, wickDownColor: null,
  upColor: '#1565c0',
  downColor: '#c62828',
  color: '#2962ff',
  lineWidth: 1,
  lineStyle: 'solid',
  barThickness: 'regular', smoothing: false, glowOpacity: 0, gradientColor: null,
  topColor: 'rgba(41, 98, 255, 0.28)',
  bottomColor: 'rgba(41, 98, 255, 0.02)',
  baseValue: 0,
  includeZero: true,
  opacity: 1,
  maxColumnWidth: Infinity,
  autoscale: true,
  lastValueBadge: false,
  visible: true,
}

/** Barras por bloco dos extremos guardados (ver `Series.minMax`). */
const BLOCK = 64

function sameDatum(a: Datum, b: Datum): boolean {
  if (a === b) return true
  if ('close' in a) {
    return 'close' in b && a.close === b.close && a.high === b.high && a.low === b.low && a.open === b.open &&
      a.color === b.color && a.hoverColor === b.hoverColor
  }
  return !('close' in b) && Object.is(a.value, b.value) && a.color === b.color
}

export class Series {
  data: Datum[] = []
  /** o vetor da última chamada a `setData`, enquanto `data` for a cópia dele */
  private source: readonly Datum[] | null = null
  options: SeriesOptions
  markers: Marker[] = []
  /** mínimo e máximo de cada bloco de `BLOCK` barras, calculados quando pedidos; `forget` descarta os que mudaram */
  private lows: (number | undefined)[] = []
  private highs: (number | undefined)[] = []

  private readonly host: Host
  readonly type: SeriesType

  constructor(host: Host, type: SeriesType, options: Partial<SeriesOptions> = {}) {
    this.host = host
    this.type = type
    this.options = { ...SERIES_DEFAULTS, ...options }
  }

  get isOhlc(): boolean {
    return OHLC_TYPES.includes(this.type)
  }

  /**
   * Troca os dados e redesenha só da primeira barra diferente em diante: nada, se forem iguais; a faixa do fim, num
   * tick ou numa barra nova; tudo, quando o ativo muda, o começo cresce ou uma correção chega ao passado. O mesmo vetor
   * da última chamada não tem nada novo: quem muda os dados passa outro, sem alterar o que já entregou.
   */
  setData(data: Datum[]): void {
    if (data === this.source) return
    this.source = data
    const old = this.data
    this.data = data.slice()
    const shared = Math.min(old.length, data.length)
    let from = 0
    while (from < shared && sameDatum(old[from], data[from])) from++
    this.forget(from)
    if (from === old.length && from === data.length) return
    if (from > 0 && data.length >= old.length) this.host.invalidateFrom(from)
    else this.host.invalidate('all')
  }

  /** Troca a última barra (tick ao vivo): só a faixa do fim é redesenhada. */
  updateLast(d: Datum): void {
    if (!this.data.length) return this.append(d)
    this.source = null
    this.data[this.data.length - 1] = d
    this.forget(this.data.length - 1)
    this.host.invalidateFrom(this.data.length - 1)
  }

  /** Barra nova no fim: o gráfico decide pela vista se precisa redesenhar tudo (ver Chart.layout). */
  append(d: Datum): void {
    this.source = null
    this.data.push(d)
    this.host.invalidateFrom(this.data.length - 1)
  }

  /** Barras antigas no começo (paginação). */
  prepend(data: Datum[]): void {
    this.source = null
    this.data = data.concat(this.data)
    this.forget(0)
    this.host.invalidate('all')
  }

  private forget(from: number): void {
    this.lows.length = this.highs.length = Math.min(this.lows.length, Math.floor(from / BLOCK))
  }

  setMarkers(markers: Marker[]): void {
    if (!this.markers.length && !markers.length) return
    this.markers = markers
    this.host.invalidate('all')
  }

  applyOptions(o: Partial<SeriesOptions>): void {
    if ((Object.keys(o) as (keyof SeriesOptions)[]).every((key) => Object.is(o[key], this.options[key]))) return
    this.options = { ...this.options, ...o }
    this.host.invalidate('all')
  }

  /**
   * Faixa de preço entre `from` e `to` (colunas incluem o zero). O auto-ajuste a pede a cada quadro para cada série: os
   * blocos inteiros vêm do que já foi calculado, e só as pontas são percorridas.
   */
  minMax(from: number, to: number): { min: number; max: number } | null {
    let min = Infinity
    let max = -Infinity
    const last = Math.min(to, this.data.length - 1)
    for (let i = Math.max(0, from); i <= last;) {
      const block = i / BLOCK
      if (Number.isInteger(block) && i + BLOCK - 1 <= last) {
        if (this.lows[block] === undefined) [this.lows[block], this.highs[block]] = this.extremes(i, i + BLOCK - 1)
        min = Math.min(min, this.lows[block]!)
        max = Math.max(max, this.highs[block]!)
        i += BLOCK
      } else {
        const end = Math.min(last, (Math.floor(block) + 1) * BLOCK - 1)
        const [low, high] = this.extremes(i, end)
        min = Math.min(min, low)
        max = Math.max(max, high)
        i = end + 1
      }
    }
    if (!this.isOhlc && this.type === 'columns' && this.options.includeZero && min <= max) {
      min = Math.min(min, 0)
      max = Math.max(max, 0)
    }
    return min <= max ? { min, max } : null
  }

  /** Extremos das barras `from`…`to`, sem os buracos (NaN); de um trecho vazio, [Infinity, −Infinity]. */
  private extremes(from: number, to: number): [number, number] {
    let min = Infinity
    let max = -Infinity
    if (this.isOhlc) {
      for (let i = from; i <= to; i++) {
        const d = this.data[i] as OhlcDatum
        if (d.low < min) min = d.low
        if (d.high > max) max = d.high
      }
    } else {
      for (let i = from; i <= to; i++) {
        const v = (this.data[i] as ValueDatum).value
        if (v < min) min = v
        if (v > max) max = v
      }
    }
    return [min, max]
  }

  /** Fechamento (ou valor) da barra `i`, para a base do modo percentual. */
  valueAt(i: number): number {
    const d = this.data[i]
    if (!d) return NaN
    return 'close' in d ? d.close : d.value
  }
}

/** Área preenchida entre duas séries de valor: `color` onde `upper` ≥ `lower`, `colorBelow` onde fica abaixo. */
export interface Fill {
  upper: Series
  lower: Series
  color: string
  colorBelow?: string
}

/**
 * Coluna de uma escala à esquerda (Compare › New price scale, observado em 07/11/2026), refeita pelo
 * gráfico a cada quadro: só existe com uma série visível que tenha valor na faixa visível.
 */
export interface LeftAxis {
  id: string
  scale: PriceScale
  /** séries visíveis da escala, na ordem do painel */
  series: Series[]
  /** borda esquerda (negativa) e largura, em px da área do gráfico */
  x: number
  width: number
}

const PANE_DEFAULTS: PaneOptions = { ratio: 100, marginTop: 0.08, marginBottom: 0.08, marginTopPx: 0, format: 'price', precision: 2, separatorBelow: true, axisLabels: true, minHeight: 0.05 }

export class Pane {
  readonly scale: PriceScale
  readonly series: Series[] = []
  private visibleFrom = 0
  private visibleTo = -1
  options: PaneOptions
  badges: Badge[] = []
  priceLines: PriceLine[] = []
  bands: Band[] = []
  segments: Segment[] = []
  priceBoxes: PriceBox[] = []
  fills: Fill[] = []
  texts: TextLabel[] = []
  tables: Table[] = []
  /** em ordem de `zIndex` (o último fica por cima) */
  primitives: Primitive[] = []
  /** escalas à esquerda por id; o estado de vista (Auto, Log, arraste) fica enquanto o id é mantido */
  private readonly leftScaleMap = new Map<string, PriceScale>()
  /** colunas da esquerda, da mais interna (a série mais antiga) à mais externa */
  leftAxes: LeftAxis[] = []
  /** retângulo do painel em pixels CSS (calculado pelo gráfico) */
  top = 0
  height = 0

  private readonly host: Host

  constructor(host: Host, options: Partial<PaneOptions> = {}) {
    this.host = host
    this.options = { ...PANE_DEFAULTS, ...options }
    const { marginTop, marginBottom, marginTopPx, marginLimitPx, format, precision } = this.options
    this.scale = new PriceScale({ marginTop, marginBottom, marginTopPx, marginLimitPx, format, precision })
  }

  addSeries(type: SeriesType, options: Partial<SeriesOptions> = {}, index = this.series.length): Series {
    const s = new Series(this.host, type, options)
    this.series.splice(index, 0, s)
    this.host.invalidate('all')
    return s
  }

  removeSeries(s: Series): void {
    const i = this.series.indexOf(s)
    if (i >= 0) this.series.splice(i, 1)
    this.host.invalidate('all')
  }

  /** Badges mudam a cada tick: só a coluna da escala é redesenhada (a largura nova, se mudar, refaz tudo). */
  setBadges(badges: Badge[]): void {
    this.badges = badges
    this.host.invalidate('axis')
  }

  /** Linhas de preço ficam na camada de cima, com o crosshair. */
  setPriceLines(lines: PriceLine[]): void {
    if (!this.priceLines.length && !lines.length) return
    this.priceLines = lines
    this.host.invalidate('top')
  }

  setBands(bands: Band[]): void {
    if (!this.bands.length && !bands.length) return
    this.bands = bands
    this.host.invalidate('all')
  }

  setSegments(segments: Segment[]): void {
    if (!this.segments.length && !segments.length) return
    this.segments = segments
    this.host.invalidate('all')
  }

  setPriceBoxes(boxes: PriceBox[]): void {
    if (!this.priceBoxes.length && !boxes.length) return
    this.priceBoxes = boxes
    this.host.invalidate('all')
  }

  setFills(fills: Fill[]): void {
    const old = this.fills
    if (old.length === fills.length && fills.every((f, i) => f.upper === old[i].upper && f.lower === old[i].lower && f.color === old[i].color && f.colorBelow === old[i].colorBelow)) return
    this.fills = fills
    this.host.invalidate('all')
  }

  setTexts(texts: TextLabel[]): void {
    if (!this.texts.length && !texts.length) return
    this.texts = texts
    this.host.invalidate('all')
  }

  setTables(tables: Table[]): void {
    if (!this.tables.length && !tables.length) return
    this.tables = tables
    this.host.invalidate('all')
  }

  /** Os desenhos têm camada própria, por cima do crosshair. */
  addPrimitive(p: Primitive): void {
    this.primitives.push(p)
    this.primitives.sort((a, b) => a.zIndex - b.zIndex)
    this.host.invalidate('drawings')
  }

  removePrimitive(p: Primitive): void {
    this.primitives = this.primitives.filter((x) => x !== p)
    this.host.invalidate('drawings')
  }

  /** Escala à esquerda do id (criada linear e automática, com as margens do painel). */
  leftScale(id: string): PriceScale {
    let scale = this.leftScaleMap.get(id)
    if (!scale) {
      const { marginTop, marginBottom, marginTopPx, marginLimitPx, precision } = this.options
      scale = new PriceScale({ marginTop, marginBottom, marginTopPx, marginLimitPx, format: 'price', precision })
      this.leftScaleMap.set(id, scale)
    }
    return scale
  }

  /** Esquece as escalas à esquerda fora de `ids` (a série foi retirada, não só recriada ou oculta). */
  retainLeftScales(ids: Set<string>): void {
    for (const id of [...this.leftScaleMap.keys()]) if (!ids.has(id)) this.leftScaleMap.delete(id)
    this.host.invalidate('all')
  }

  /** Escala em que a série é desenhada. */
  scaleOf(series: Series): PriceScale {
    const id = series.options.priceScaleId
    return id === undefined ? this.scale : this.leftScale(id)
  }

  /** Barras novas: as escalas esperam o próximo ajuste aos preços antes de aceitar gestos (PriceScale.ready). */
  awaitFit(): void {
    this.scale.ready = false
    for (const scale of this.leftScaleMap.values()) scale.ready = false
  }

  /** Todas as escalas à esquerda de volta ao automático (Reset, vista nova). */
  resetLeftScales(): void {
    for (const scale of this.leftScaleMap.values()) scale.setAutoScale(true)
  }

  setMode(mode: PriceMode): void {
    if (mode === this.scale.mode) return
    this.scale.setMode(mode)
    this.host.invalidate('all')
  }

  /** Margens do auto-ajuste em fração da altura (0,07 = 7%); valem a partir do próximo quadro. */
  setMargins(marginTop: number, marginBottom: number, marginLimitPx?: number): void {
    if (marginTop === this.options.marginTop && marginBottom === this.options.marginBottom &&
        marginLimitPx === this.options.marginLimitPx) return
    this.options.marginTop = marginTop
    this.options.marginBottom = marginBottom
    this.options.marginLimitPx = marginLimitPx
    this.scale.setMargins(marginTop, marginBottom, marginLimitPx)
    for (const scale of this.leftScaleMap.values()) scale.setMargins(marginTop, marginBottom, marginLimitPx)
    this.host.invalidate('all')
  }

  setRatio(ratio: number): void {
    this.options.ratio = ratio
    this.host.invalidate('all')
  }

  setInverted(on: boolean): void {
    this.scale.setInverted(on)
    this.host.invalidate('all')
  }

  setGrowth(on: boolean): void {
    this.scale.setGrowth(on)
    this.host.invalidate('all')
  }

  setPriceOnly(on: boolean): void {
    this.scale.priceOnly = on
    this.host.invalidate('all')
  }

  pin(side: 'top' | 'bottom'): void {
    this.scale.pin(side)
    this.host.invalidate('all')
  }

  /** Volta ao auto-ajuste (duplo clique no eixo, Reset). */
  autoFit(): void {
    this.scale.setAutoScale(true)
    this.host.invalidate('all')
  }

  priceToY(price: number): number {
    return this.top + this.scale.priceToY(price)
  }

  setSeriesRange(from: number, to: number): void {
    this.visibleFrom = from
    this.visibleTo = to
  }

  /** Leva a variação da linha para as coordenadas de preço do eixo compartilhado. */
  seriesPriceFactor(series: Series): number {
    if (this.scale.mode !== 'percent' || !series.options.ownPercentBase || series.options.priceScaleId !== undefined) return 1
    const last = Math.min(this.visibleTo, series.data.length - 1)
    for (let i = this.visibleFrom; i <= last; i++) {
      const value = series.valueAt(i)
      if (Number.isFinite(value)) return value > 0 ? this.scale.fromValue(0) / value : NaN
    }
    return NaN
  }

  /** Badges das séries com `lastValueBadge`: o último valor com dado até a barra `to` (a última visível). */
  seriesBadges(to: number, hovered: Series | null | 'all' = null): Badge[] {
    const out: Badge[] = []
    for (const s of this.series) {
      if (s.options.priceScaleId !== undefined) continue
      if (s.options.lastValueBadge === 'hover' && hovered !== 'all' && hovered !== s) continue
      const factor = this.seriesPriceFactor(s)
      if (!Number.isFinite(factor)) continue
      const badge = this.lastBadge(s, to, factor)
      if (badge) out.push(badge)
    }
    return out
  }

  /** Badges das séries de uma coluna da esquerda, em preço bruto na escala dela. */
  leftBadges(axis: LeftAxis, to: number): Badge[] {
    return axis.series.flatMap((s) => this.lastBadge(s, to, 1) ?? [])
  }

  private lastBadge(s: Series, to: number, factor: number): Badge | null {
    if (!s.options.lastValueBadge || !s.options.visible) return null
    for (let i = Math.min(to, s.data.length - 1); i >= 0; i--) {
      const d = s.data[i]
      const v = 'close' in d ? d.close : d.value
      if (!Number.isFinite(v)) continue
      // linha e colunas com cor por ponto: o badge segue a cor do último ponto
      const color = 'close' in d ? (d.close >= d.open ? s.options.upColor : s.options.downColor) : ((s.type === 'line' || s.type === 'columns') && d.color) || s.options.color
      const price = v * factor
      const text = this.scale.mode === 'percent' && s.options.ownPercentBase && s.options.priceScaleId === undefined
        ? this.scale.formatValue(price)
        : s.options.badgeText?.(v)
      return { price, color, ...(text === undefined ? {} : { text }), ...(s.options.badgeName ? { name: s.options.badgeName } : {}) }
    }
    return null
  }
}
