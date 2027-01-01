import { HIT_TOLERANCE, distanceToPolyline, nearestPoint } from './core/hitTest.ts'
import { badgeWidth, gridIndices, quarterIndices, paneRects, sessionBreakIndices, watermarkLayout, type WatermarkLine } from './core/layout.ts'
import { indexOfTime } from './core/overlays.ts'
import { TimeScale, type FixedViewport } from './core/timeScale.ts'
import { formatCrosshairTime, futureTime, periodTicks, timeTicks, visiblePeriodLabels, type TimeTick } from './core/timeTicks.ts'
import { attachInteraction } from './interaction.ts'
import { Pane, type Host, type LeftAxis, type Series } from './model.ts'
import { drawBadges, drawCrosshair, drawGrid, drawHorizontalGrid, drawPriceLines, drawPriceTicks, drawSeparators, drawSessionBreaks, drawTimeAxis } from './render/axes.ts'
import { Layer, clearTextCache, font, textWidth } from './render/layer.ts'
import { drawBands, drawFill, drawMarkers, drawPriceBoxes, drawSegments, drawTables, drawTexts } from './render/overlays.ts'
import type { BarInfo } from './drawings/types.ts'
import type { Rect } from './drawings/geometry.ts'
import type { Primitive, PrimitiveView } from './primitives.ts'
import { drawHistogramBases, drawSeries, type Frame } from './render/seriesRender.ts'
import { LIGHT_COLORS, THEME, type ChartColors } from './theme.ts'
import { DrawingController } from './drawings/controller.ts'
import { badgeDate, drawTimeBadge } from './drawings/render.ts'
import type { Badge, Band, CrosshairEvent, IndicatorLabelMode, LayoutEvent, LineDragEvent, LineStyle, PaneOptions, PriceLine, PrimitiveEvent, RangeEvent } from './types.ts'

/**
 * Gráfico: painéis empilhados com escala de preço própria e tempo compartilhado, em três camadas
 * de canvas (fundo e grade; séries, linhas e badges; crosshair), mais uma por cima quando há desenhos. Cada mudança
 * marca só o que precisa: o crosshair redesenha só a camada dele, e os desenhos só a deles; um tick na última barra, só a faixa do fim
 * da camada das séries; barra nova com a vista no passado, nada; rolar, dar zoom, mudar o
 * auto-ajuste ou barra nova no tempo real (tudo anda uma barra), as duas de baixo. O desenho sai
 * num `requestAnimationFrame` e cobre só as barras visíveis.
 */
export interface ChartOptions {
  fontFamily: string
}

type Listener<T> = (e: T) => void

/** Onde está o ponteiro (pixels CSS do contêiner). */
export type Region =
  | { kind: 'plot'; pane: Pane }
  | { kind: 'priceAxis'; pane: Pane }
  /** coluna de uma escala à esquerda (Compare › New price scale) */
  | { kind: 'leftAxis'; pane: Pane; axis: LeftAxis }
  | { kind: 'timeAxis' }
  | { kind: 'separator'; index: number }
  | { kind: 'none' }

/** Distância (px) do separador que ainda pega o arrasto (desenhado por nós). */
const SEPARATOR_GRAB = 3
/** distância para agarrar uma linha de preço arrastável (desenhado por nós) */
const LINE_GRAB = 4
/** raio de agarrar das alças de um primitive selecionado (desenhado por nós) */
const HANDLE_RADIUS = 5
/** alça desenhada: raio do miolo e a cor dele (anel branco de 1,5 px; medidos no original, 25/10) */
const HANDLE_DOT = 4
const HANDLE_FILL = '#2962FF'

export interface PrimitiveHit {
  pane: Pane
  primitive: Primitive
  /** alça sob o ponteiro, ou −1 (corpo) */
  handle: number
}

const DAY = 86400
/** Limiar nosso compatível com A1D/8d: grade10 e rótulos5; não fórmula universal observada. */
const CALENDAR_HORIZONTAL_MIN_PX = 40

/** Grade (Settings › Chart › Grid Lines): "Calendar" = verticais no calendário; "Grid" = verticais e horizontais. */
export type GridMode = 'none' | 'calendar' | 'grid' | 'vertical' | 'horizontal' | 'periods'
export interface GridStyle {
  color?: string
  horizontalStyle?: LineStyle
  verticalStyle?: LineStyle
  calendar?: { verticalColor: string; horizontalColor: string; quarterColor: string; style: 'default' | LineStyle }
}
export interface CrosshairStyle {
  mode?: 'normal' | 'magnet' | 'magnetOhlc' | 'hidden'
  color?: string
  style?: LineStyle
  /** rótulo de tempo do crosshair; sem ele, o formato padrão do motor */
  timeLabel?: (t: number, intraday: boolean) => string
}
export interface MeasurementStyle { background: string; text: string }
export interface ScaleStyle { fontSize: number; textColor?: string; indicatorLabels?: IndicatorLabelMode; allowOverlap?: boolean }

/** Marca d'água pronta para desenhar: as linhas já montadas pelo clone (símbolo, timeframe, empresa, campos). */
export interface Watermark {
  lines: WatermarkLine[]
  color: string
  alignment: 'left' | 'center' | 'right'
  /** posição do bloco em % da área do gráfico (0 = esquerda/em cima, 100 = direita/embaixo) */
  x: number
  y: number
}

export class Chart implements Host {
  readonly timeScale = new TimeScale()
  readonly panes: Pane[] = []
  readonly options: ChartOptions
  times: number[] = []
  width = 0
  height = 0
  axisWidth: number = THEME.priceAxisMinWidth
  /**
   * Largura das colunas das escalas à esquerda: a área do gráfico começa aqui. Por dentro do motor
   * o x é medido a partir da área (as camadas são transladadas); a API que recebe pontos da página
   * (`region`, `barAtClientPoint`) e o evento `layout` usam px do contêiner.
   */
  plotLeft = 0
  protected dpr = 1
  readonly el: HTMLElement
  private readonly bg: Layer
  private readonly main: Layer
  private readonly top: Layer
  /** desenhos, alças e prévias, por cima do crosshair: sem nenhum deles, o canvas não ocupa memória */
  private readonly draw: Layer
  private raf = 0
  private dirtyAll = true
  private dirtyTop = false
  private dirtyCursor = false
  private dirtyDrawings = false
  /** o que o último layout viu (ver `viewKey`) */
  private laidOut = ''
  private stripFrom: number | null = null
  private dirtyAxis = false
  private signature = ''
  /** linha com hoverHighlight sob o cursor no último quadro (desenhada 1 px mais grossa) */
  private highlighted: Series | null = null
  private hoveredBar?: number
  private previewBar = true
  private fontsReady = false
  private intraday = false
  private timeLanguage: { displayTime?: (time: number) => number; clock24?: boolean } = {}
  private timeTicksCache: TimeTick[] = []
  protected cross: { x: number; y: number } | null = null
  /** crosshair vindo de `crosshairAt` (outra célula): barra e preço, reposicionados a cada desenho */
  private crossEcho: { index: number; price?: { pane: number; value: number } } | null = null
  private lastRange = ''
  private lastCross = ''
  private textObstruction?: Rect
  private readonly listeners = {
    crosshair: new Set<Listener<CrosshairEvent>>(),
    range: new Set<Listener<RangeEvent>>(),
    panes: new Set<Listener<number[]>>(),
    primitive: new Set<Listener<PrimitiveEvent>>(),
    layout: new Set<Listener<LayoutEvent>>(),
    lineDrag: new Set<Listener<LineDragEvent>>(),
    view: new Set<Listener<void>>(),
    move: new Set<Listener<void>>(),
    scale: new Set<Listener<void>>(),
    width: new Set<Listener<number>>(),
  }
  private lastLayout = ''
  /** largura da área do gráfico já avisada em `width` */
  private placedWidth = 0
  bands: Band[] = []
  selected: Primitive | null = null

  setTextObstruction(rect?: Rect): void {
    const prev = this.textObstruction
    if (prev?.left === rect?.left && prev?.top === rect?.top && prev?.right === rect?.right && prev?.bottom === rect?.bottom) return
    this.textObstruction = rect
    this.invalidate('all')
  }
  private barSource: ((index: number) => BarInfo | null) | null = null
  /** desenhos: ferramenta, criação, seleção, arrasto, régua, ímã e a pilha de desfazer */
  readonly drawings: DrawingController = new DrawingController(this)
  private readonly viewWindow: Window & typeof globalThis
  private stopWatchingDpr?: () => void
  private readonly cleanups: (() => void)[] = []
  private destroyed = false
  /** cores do tema (claro da conta por padrão; o clone passa o "Lab Dark" da fábrica) */
  colors: ChartColors = { ...LIGHT_COLORS }
  gridMode: GridMode = 'calendar'
  private gridStyle: GridStyle | null = null
  private crosshairStyle: CrosshairStyle = {}
  private measurementStyle: MeasurementStyle | undefined
  scaleStyle: ScaleStyle = { fontSize: 11 }
  sessionBreaks = false
  watermark: Watermark | null = null
  /** falso nos mini-gráficos inativos do Model Book: sem crosshair, roda, arrasto nem teclado */
  interactive = true
  viewportLocked = false

  constructor(el: HTMLElement, options: Partial<ChartOptions> = {}) {
    this.el = el
    this.viewWindow = el.ownerDocument.defaultView ?? window
    // as camadas usam z-index; o contêiner isola o empilhamento para não passar por cima do resto da página
    el.style.isolation = 'isolate'
    this.options = { fontFamily: THEME.fontFamily, ...options }
    this.bg = new Layer(el, 1, 'background')
    this.main = new Layer(el, 2, 'series')
    this.top = new Layer(el, 3, 'crosshair')
    this.draw = new Layer(el, 4, 'drawings')
    this.draw.release()
    this.observeSize()
    this.watchDpr()
    this.waitFonts()
    this.cleanups.push(attachInteraction(this, el))
  }

  // --- API ---------------------------------------------------------------------------------------

  /** Painel novo no fim, ou na posição `index` (de cima para baixo). */
  addPane(options: Partial<PaneOptions> = {}, index = this.panes.length): Pane {
    const p = new Pane(this, options)
    this.panes.splice(Math.max(0, Math.min(index, this.panes.length)), 0, p)
    // os desenhos ficam no primeiro painel criado (o de preço), até o clone dizer outro
    if (!this.drawings.pane) this.drawings.pane = p
    this.invalidate('all')
    return p
  }

  removePane(p: Pane): void {
    const i = this.panes.indexOf(p)
    if (i >= 0) this.panes.splice(i, 1)
    if (this.drawings.pane === p) this.drawings.pane = this.panes[0] ?? null
    this.invalidate('all')
  }

  orderPanes(panes: readonly Pane[]): void {
    if (panes.length !== this.panes.length || panes.every((pane, index) => pane === this.panes[index])) return
    this.panes.splice(0, this.panes.length, ...panes)
    this.invalidate('all')
  }

  /** Tema: cores por cima do claro da conta (Marco 8c). */
  setTheme(colors: Partial<ChartColors>): void {
    this.colors = { ...LIGHT_COLORS, ...colors }
    this.invalidate('all')
  }

  setGrid(mode: GridMode, style?: GridStyle): void {
    this.gridMode = mode
    this.gridStyle = style ? { ...style, calendar: style.calendar ? { ...style.calendar } : undefined } : null
    this.invalidate('all')
  }

  setCrosshairStyle(style?: CrosshairStyle): void {
    this.crosshairStyle = { ...style }
    this.invalidate('top')
  }

  setMeasurementStyle(style?: MeasurementStyle): void {
    this.measurementStyle = style ? { ...style } : undefined
    this.invalidate('top')
  }

  /** Fonte/cor só dos rótulos de preço; o eixo temporal conserva a tipografia própria. */
  setScaleStyle(style: ScaleStyle): void {
    this.scaleStyle = { fontSize: Number.isFinite(style.fontSize) ? Math.min(20, Math.max(8, style.fontSize)) : 11, textColor: style.textColor, indicatorLabels: style.indicatorLabels, allowOverlap: style.allowOverlap }
    this.invalidate('all')
  }

  /** Session breaks: só aparecem no intraday. */
  private localizedTime(time: number): number {
    return this.intraday && this.timeLanguage.displayTime ? this.timeLanguage.displayTime(time) : time
  }

  setTimeLanguage(settings: { displayTime?: (time: number) => number; clock24?: boolean }): void {
    this.timeLanguage = settings
    this.invalidate('all')
  }

  setSessionBreaks(on: boolean): void {
    if (on === this.sessionBreaks) return
    this.sessionBreaks = on
    this.invalidate('all')
  }

  setWatermark(wm: Watermark | null): void {
    this.watermark = wm
    this.invalidate('all')
  }

  /** Liga ou desliga a interação (o gráfico continua desenhando). Desligar tira o crosshair. */
  setInteractive(on: boolean): void {
    this.interactive = on
    if (!on) this.setCrosshair(null)
  }

  setFixedViewport(view: FixedViewport | null): void {
    this.timeScale.setFixedViewport(view)
    this.invalidate('all')
  }

  /** Tempos das barras (epoch s, horário de parede em UTC), um por índice. */
  setTimes(times: number[]): void {
    this.times = times.slice()
    this.timeScale.setCount(this.times.length)
    for (const p of this.panes) p.awaitFit()
    this.detectIntraday()
    this.invalidate('all')
  }

  /** Barra nova no fim: na borda do tempo real a vista acompanha; no passado, fica parada. */
  appendTime(t: number): void {
    this.times.push(t)
    this.timeScale.setCount(this.times.length)
    this.invalidateFrom(this.times.length - 1)
  }

  /** Barras antigas no começo (paginação para trás), sem mexer na vista. */
  prependTimes(times: number[]): void {
    if (!times.length) return
    this.times = times.concat(this.times)
    this.timeScale.prepend(times.length)
    this.invalidate('all')
  }

  /** Espaçamento por barra salvo no workspace (zoom ao abrir o gráfico, como o original). */
  setSpacing(px: number): void {
    this.timeScale.setSpacing(px)
    this.invalidate('top')
  }

  setRightMargin(bars: number): void {
    this.timeScale.setRightMargin(bars)
    this.invalidate('top')
  }

  /** Vista padrão; com `at`, ancorada na barra `at` a `offset` barras da escala (Go to Date). */
  resetView(at?: number, offset?: number): void {
    this.timeScale.reset(at, offset)
    for (const p of this.panes) {
      p.scale.setAutoScale(true)
      p.resetLeftScales()
    }
    this.invalidate('all')
  }

  resetTimeView(): void {
    this.timeScale.reset()
    this.invalidate('top')
  }

  /** Zoom e posição da vista (espaçamento e barras vazias à direita), para repetir em outro gráfico. */
  viewport(): { spacing: number; rightOffset: number } {
    return { spacing: this.timeScale.spacing, rightOffset: this.timeScale.rightOffset }
  }

  setViewport(v: { spacing: number; rightOffset: number }): void {
    this.timeScale.setSpacing(v.spacing)
    this.timeScale.scrollBars(v.rightOffset - this.timeScale.rightOffset)
    this.invalidate('top')
  }

  /** Últimas `bars` barras na largura, com `offset` barras vazias à direita (visão salva que acompanha a última vela). */
  showLatest(bars: number, offset: number): void {
    this.timeScale.showLatest(bars, offset)
    this.invalidate('top')
  }

  /** Mostra as barras `from`..`to` na largura toda, a `to` na borda direita. */
  showRange(from: number, to: number): void {
    this.timeScale.setRange(from, to)
    this.invalidate('top')
  }

  /** Índice da barra que contém o tempo `t` (a última com tempo ≤ t); antes da primeira, −1. */
  indexAtTime(t: number): number {
    let lo = 0
    let hi = this.times.length - 1
    let found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (this.times[mid] <= t) {
        found = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return found
  }

  /**
   * Crosshair vindo de outra célula: a vertical na barra `index` e, com `price`, o rótulo desse preço
   * na escala a 50%, sem a linha horizontal (Sync Crosshair do original, s2-57).
   */
  crosshairAt(index: number | null, price?: { pane: number; value: number }): void {
    if (index === null) return this.setCrosshair(null)
    const p = price ? this.panes[price.pane] : undefined
    this.setCrosshair({ x: this.timeScale.indexToX(index), y: p ? p.priceToY(price!.value) : -1 })
    this.crossEcho = { index, price }
  }

  /** Tempo do índice `i`; depois da última barra, o tempo extrapolado do offset à direita. */
  timeAt(i: number): number | undefined {
    const n = this.times.length
    if (i < 0 || !n) return undefined
    if (i < n) return this.times[i]
    return futureTime(this.times, i - n + 1)
  }

  visibleRange(): RangeEvent {
    const r = this.timeScale.visibleDataRange()
    return { ...r, atLiveEdge: this.timeScale.atLiveEdge() }
  }

  on(event: 'crosshair', cb: Listener<CrosshairEvent>): () => void
  on(event: 'range', cb: Listener<RangeEvent>): () => void
  /** proporções dos painéis depois de arrastar um separador */
  on(event: 'panes', cb: Listener<number[]>): () => void
  /** seleção e mudança (fim do arrasto) de primitives */
  on(event: 'primitive', cb: Listener<PrimitiveEvent>): () => void
  /** posição e altura de cada painel, a largura da área do gráfico e a da escala, quando mudam */
  on(event: 'layout', cb: Listener<LayoutEvent>): () => void
  /** arrasto de uma linha de preço com `dragId` (linha de alerta, 6.10) */
  on(event: 'lineDrag', cb: Listener<LineDragEvent>): () => void
  /** zoom ou rolagem do tempo feitos pelo usuário (fim do gesto); dados novos e ajustes automáticos não emitem */
  on(event: 'view', cb: Listener<void>): () => void
  /** cada passo do gesto que rola ou dá zoom no tempo, ainda com o botão pressionado; o `view` vem no fim */
  on(event: 'move', cb: Listener<void>): () => void
  /** a escala de preço mudada pelo usuário (arrasto ou roda no eixo, duplo clique de volta ao automático) */
  on(event: 'scale', cb: Listener<void>): () => void
  /** largura nova da área do gráfico, antes do desenho: quem recoloca a vista aqui aparece já no mesmo quadro */
  on(event: 'width', cb: Listener<number>): () => void
  on(event: 'crosshair' | 'range' | 'panes' | 'primitive' | 'layout' | 'lineDrag' | 'view' | 'move' | 'scale' | 'width', cb: Listener<never>): () => void {
    const set = this.listeners[event] as Set<Listener<never>>
    set.add(cb)
    return () => set.delete(cb)
  }

  destroy(): void {
    this.destroyed = true
    if (this.raf) this.viewWindow.cancelAnimationFrame(this.raf)
    this.stopWatchingDpr?.()
    for (const c of this.cleanups) c()
    for (const l of [this.bg, this.main, this.top, this.draw]) l.remove()
  }

  /** Faixas de fundo por intervalo de barras (pré e pós-mercado). */
  setBands(bands: Band[]): void {
    if (!this.bands.length && !bands.length) return
    this.bands = bands
    this.invalidate('all')
  }

  /**
   * Barras para o ímã e as estatísticas dos desenhos (OHLC e volume). Sem fonte, a primeira série
   * OHLC do painel (sem volume).
   */
  setBarSource(source: ((index: number) => BarInfo | null) | null): void {
    this.barSource = source
  }

  private barOf(p: Pane, i: number): BarInfo | null {
    if (this.barSource) return this.barSource(i)
    const s = p.series.find((x) => x.isOhlc)
    const d = s?.data[i]
    return d && 'open' in d ? { open: d.open, high: d.high, low: d.low, close: d.close } : null
  }

  /** Conversões de um painel para os primitives, em pixels CSS do contêiner. */
  view(p: Pane): PrimitiveView {
    const ts = this.timeScale
    return {
      timeToX: (t) => ts.indexToX(indexOfTime(this.times, t)),
      xToTime: (x) => this.timeAt(Math.max(0, ts.nearestIndex(x))) ?? 0,
      priceToY: (price) => p.priceToY(price),
      yToPrice: (y) => p.scale.yToPrice(y - p.top),
      left: 0,
      right: this.plotWidth,
      top: p.top,
      bottom: p.top + p.height,
      timeToIndex: (t) => indexOfTime(this.times, t),
      indexToTime: (i) => this.timeAt(Math.max(0, i)) ?? 0,
      indexToX: (i) => ts.indexToX(i),
      xToIndex: (x) => Math.max(0, ts.nearestIndex(x)),
      spacing: ts.spacing,
      bar: (i) => this.barOf(p, i),
      formatPrice: (price) => p.scale.formatPrice(price),
      digits: p.options.precision,
      measurementStyle: this.measurementStyle,
    }
  }

  /** Primitive sob o ponteiro: primeiro as alças do selecionado, depois os corpos de cima para baixo. */
  hitPrimitive(x: number, y: number): PrimitiveHit | null {
    if (x < 0 || x > this.plotWidth) return null
    const pane = this.panes.find((p) => y >= p.top && y < p.top + p.height)
    if (!pane) return null
    const view = this.view(pane)
    const sel = this.selected
    if (sel && pane.primitives.includes(sel)) {
      const handle = nearestPoint(sel.handles(view), x, y, HANDLE_RADIUS + 2)
      if (handle >= 0) return { pane, primitive: sel, handle }
    }
    for (let i = pane.primitives.length - 1; i >= 0; i--) {
      const p = pane.primitives[i]
      if (p.hitTest(x, y, view)) return { pane, primitive: p, handle: -1 }
    }
    return null
  }

  selectPrimitive(p: Primitive | null): void {
    this.drawings.select(p ? [p] : [])
  }

  /** Linha arrastável mais perto de `y` (px do contêiner), a até 4 px (tolerância nossa). */
  hitPriceLine(pane: Pane, y: number): PriceLine | null {
    let best: PriceLine | null = null
    let dist = LINE_GRAB + 1e-9
    for (const line of pane.priceLines) {
      if (!line.dragId || !Number.isFinite(line.price)) continue
      const d = Math.abs(pane.priceToY(line.price) - y)
      if (d <= dist) [best, dist] = [line, d]
    }
    return best
  }

  emitView(): void {
    for (const cb of this.listeners.view) cb()
  }

  emitMove(): void {
    for (const cb of this.listeners.move) cb()
  }

  emitScale(): void {
    for (const cb of this.listeners.scale) cb()
  }

  emitLineDrag(e: LineDragEvent): void {
    for (const cb of this.listeners.lineDrag) cb(e)
  }

  emitPrimitive(type: PrimitiveEvent['type'], id: string | null): void {
    for (const cb of this.listeners.primitive) cb({ type, id })
  }

  /** Barra sob um ponto da pagina, resolvida imediatamente, sem esperar o crosshair. */
  barAtClientPoint(clientX: number, clientY: number): number | null {
    const rect = this.el.getBoundingClientRect()
    const x = clientX - rect.left, y = clientY - rect.top
    if (this.region(x, y).kind !== 'plot') return null
    const i = this.timeScale.nearestIndex(x - this.plotLeft)
    return i >= 0 && i < this.times.length ? i : null
  }

  /** Região sob um ponto em px do contêiner. */
  region(x: number, y: number): Region {
    if (x < 0 || y < 0 || x > this.width || y > this.height) return { kind: 'none' }
    if (y >= this.plotHeight) return { kind: 'timeAxis' }
    const px = x - this.plotLeft
    if (px >= 0 && px < this.plotWidth)
      for (let i = 1; i < this.panes.length; i++) if (Math.abs(y - (this.panes[i].top - 0.5)) <= SEPARATOR_GRAB) return { kind: 'separator', index: i }
    const pane = this.panes.find((p) => y >= p.top && y < p.top + p.height) ?? this.panes[this.panes.length - 1]
    if (!pane) return { kind: 'none' }
    if (px < 0) {
      const axis = pane.leftAxes.find((a) => px >= a.x && px < a.x + a.width)
      return axis ? { kind: 'leftAxis', pane, axis } : { kind: 'none' }
    }
    return px >= this.plotWidth ? { kind: 'priceAxis', pane } : { kind: 'plot', pane }
  }

  /** Arrasta o separador acima do painel `index` em `dy` px; cada painel para no seu `minHeight` (fração da altura de todos). */
  moveSeparator(index: number, startHeights: number[], dy: number): void {
    const a = index - 1
    const all = startHeights.reduce((s, h) => s + h, 0)
    const [minA, minB] = [this.panes[a].options.minHeight * all, this.panes[index].options.minHeight * all]
    const total = startHeights[a] + startHeights[index]
    const ha = Math.min(total - minB, Math.max(minA, startHeights[a] + dy))
    this.panes.forEach((p, i) => (p.options.ratio = i === a ? ha : i === index ? total - ha : startHeights[i]))
    this.invalidate('all')
  }

  emitPanes(): void {
    const ratios = this.panes.map((p) => p.options.ratio)
    for (const cb of this.listeners.panes) cb(ratios)
  }

  // --- invalidação -------------------------------------------------------------------------------

  /**
   * `all`: as duas camadas de baixo; `axis`: só a coluna da escala de preço (badges); `top`: linhas de preço, que
   * podem mudar a faixa, e a vista: se a assinatura do layout mudar, tudo é refeito; `cursor`: o crosshair, e `drawings`: os desenhos; cada um na sua camada, sem mudar a vista nem as escalas.
   */
  invalidate(what: 'all' | 'top' | 'axis' | 'cursor' | 'drawings'): void {
    if (what === 'all') this.dirtyAll = true
    else if (what === 'axis') this.dirtyAxis = true
    else if (what === 'cursor') this.dirtyCursor = true
    else if (what === 'drawings') this.dirtyDrawings = true
    else this.dirtyTop = true
    this.schedule()
  }

  invalidateFrom(index: number): void {
    this.stripFrom = this.stripFrom === null ? index : Math.min(this.stripFrom, index)
    this.schedule()
  }

  private schedule(): void {
    if (this.raf || this.destroyed) return
    this.raf = this.viewWindow.requestAnimationFrame(() => this.render())
  }

  // --- tamanho, densidade e fonte ------------------------------------------------------------------

  private observeSize(): void {
    const measure = () => {
      // Os pixels que a caixa ocupa na tela, de borda a borda. A largura sozinha, arredondada, mudaria 1 px conforme a
      // posição, e as velas tremeriam ao arrastar a borda do outro lado.
      const { left, top, width, height } = this.el.getBoundingClientRect()
      this.setSize(Math.round(left + width) - Math.round(left), Math.round(top + height) - Math.round(top))
    }
    if (this.viewWindow.ResizeObserver) {
      // Aqui o contêiner já tem o tamanho novo e o quadro ainda não foi pintado. Esperar o próximo requestAnimationFrame
      // mostraria a moldura nova com o desenho antigo por um quadro, a cada passo do arrasto.
      const ro = new this.viewWindow.ResizeObserver(() => {
        const { width, height } = this
        measure()
        if (width === this.width && height === this.height || this.destroyed) return
        this.viewWindow.cancelAnimationFrame(this.raf)
        this.render()
      })
      ro.observe(this.el)
      this.cleanups.push(() => ro.disconnect())
    } else {
      this.viewWindow.addEventListener('resize', measure)
      this.cleanups.push(() => this.viewWindow.removeEventListener('resize', measure))
    }
    measure()
  }

  /** A janela foi para outro monitor (ou mudou o zoom do navegador): refaz as camadas na densidade nova. */
  private watchDpr(): void {
    this.stopWatchingDpr?.()
    if (!this.viewWindow.matchMedia) return
    const mq = this.viewWindow.matchMedia(`(resolution: ${this.viewWindow.devicePixelRatio || 1}dppx)`)
    const onChange = () => {
      this.invalidate('all')
      this.watchDpr()
    }
    mq.addEventListener?.('change', onChange, { once: true })
    this.stopWatchingDpr = () => mq.removeEventListener?.('change', onChange)
  }

  /** O texto do canvas espera a fonte: o primeiro desenho e as medidas só depois do carregamento. */
  private waitFonts(): void {
    const fonts = this.el.ownerDocument.fonts
    if (!fonts?.load) {
      this.fontsReady = true
      return
    }
    const family = this.options.fontFamily
    const done = () => {
      if (this.fontsReady || this.destroyed) return
      this.fontsReady = true
      clearTextCache()
      this.invalidate('all')
    }
    Promise.all([400, 500, 600].map((w) => fonts.load(font(w, THEME.fontSize, family)))).then(done, done)
    // sem a fonte depois de 1,5 s, desenha com a de reserva (desenhado por nós)
    const timer = setTimeout(done, 1500)
    this.cleanups.push(() => clearTimeout(timer))
  }

  setSize(width: number, height: number): void {
    const w = Math.max(0, Math.floor(width))
    const h = Math.max(0, Math.floor(height))
    if (w === this.width && h === this.height) return
    this.width = w
    this.height = h
    this.invalidate('all')
  }

  private detectIntraday(): void {
    const t = this.times
    let step = Infinity
    for (let i = Math.max(1, t.length - 10); i < t.length; i++) step = Math.min(step, t[i] - t[i - 1])
    this.intraday = step < DAY
  }

  // --- layout ------------------------------------------------------------------------------------

  get plotWidth(): number {
    return Math.max(0, this.width - this.axisWidth - this.plotLeft)
  }

  get plotHeight(): number {
    return Math.max(0, this.height - THEME.timeAxisHeight)
  }

  /** Painéis, faixa visível, auto-ajuste e largura da escala. Devolve a assinatura do resultado. */
  protected layout(): string {
    const rects = paneRects(
      this.panes.map((p) => p.options.ratio),
      this.plotHeight,
    )
    this.panes.forEach((p, i) => {
      p.top = rects[i].top
      p.height = rects[i].height
      p.scale.setHeight(p.height)
    })
    // as colunas dependem da faixa visível, e a faixa da largura que sobra: até três passadas
    for (let pass = 0; pass < 3; pass++) {
      this.timeScale.setWidth(this.plotWidth)
      const { from, to } = this.timeScale.visibleDataRange()
      for (const p of this.panes) this.fitPane(p, from, to)
      const need = this.neededAxisWidth()
      const left = this.layoutLeftAxes()
      if (need === this.axisWidth && left === this.plotLeft) break
      this.axisWidth = need
      this.plotLeft = left
    }
    // a vista pelo que está na tela (tempo e x da primeira barra visível, tempo da última): barra nova
    // fora da tela ou paginação não mudam a assinatura; rolar, zoom ou barra nova no tempo real mudam
    const ts = this.timeScale
    const vr = ts.visibleDataRange()
    const view = [ts.spacing, this.timeAt(vr.from), ts.indexToX(vr.from), this.timeAt(vr.to)]
    const left = this.panes.flatMap((p) => p.leftAxes.map((a) => `${a.id}:${a.x}:${a.scale.signature()}`))
    return [this.width, this.height, this.dpr, this.axisWidth, this.plotLeft, ...view, ...this.panes.map((p) => p.scale.signature()), ...left].join('|')
  }

  private fitPane(p: Pane, from: number, to: number): void {
    p.setSeriesRange(from, to)
    const main = p.series[0]
    if (p.scale.mode === 'percent' && main) p.scale.setBase(main.valueAt(Math.max(from, 0)))
    let min = Infinity
    let max = -Infinity
    const logicalTo = this.timeScale.visibleRange().to
    for (const s of p.scale.priceOnly ? p.series.slice(0, 1) : p.series) {
      if (!s.options.autoscale || !s.options.visible || s.options.priceScaleId !== undefined) continue
      const r = s.minMax(from, s.options.projected ? logicalTo : to)
      if (!r) continue
      const factor = p.seriesPriceFactor(s)
      if (!Number.isFinite(factor)) continue
      min = Math.min(min, r.min * factor)
      max = Math.max(max, r.max * factor)
    }
    if (!p.scale.priceOnly) {
      for (const g of p.segments) {
        if (g.autoscale === false || g.from > to || g.to < from || !Number.isFinite(g.price)) continue
        min = Math.min(min, g.price)
        max = Math.max(max, g.price)
      }
    }
    if (min <= max) {
      for (const line of p.priceLines) {
        if (!line.autoscale || !Number.isFinite(line.price)) continue
        min = Math.min(min, line.price)
        max = Math.max(max, line.price)
      }
      p.scale.fit(min, max)
    }
    this.fitLeftAxes(p, from, to)
  }

  /**
   * Colunas da esquerda: uma por id, na ordem em que a primeira série do id entrou no painel (a mais
   * nova fica mais externa). Sem série visível com valor na faixa, a coluna não existe: nada de
   * escala vazia (convenção nossa; o original não foi visto sem dados).
   */
  private fitLeftAxes(p: Pane, from: number, to: number): void {
    const groups = new Map<string, Series[]>()
    for (const s of p.series) {
      const id = s.options.priceScaleId
      if (id === undefined || !s.options.visible) continue
      const list = groups.get(id)
      if (list) list.push(s)
      else groups.set(id, [s])
    }
    const previous = new Map(p.leftAxes.map((a) => [a.id, a]))
    p.leftAxes = []
    for (const [id, series] of groups) {
      let min = Infinity
      let max = -Infinity
      let shown = false
      for (const s of series) {
        const r = s.minMax(from, to)
        if (!r) continue
        shown = true
        if (!s.options.autoscale) continue
        min = Math.min(min, r.min)
        max = Math.max(max, r.max)
      }
      if (!shown) continue
      const scale = p.leftScale(id)
      scale.setHeight(p.height)
      if (min <= max) scale.fit(min, max)
      const old = previous.get(id)
      p.leftAxes.push({ id, scale, series, x: old?.x ?? 0, width: old?.width ?? THEME.priceAxisMinWidth })
    }
  }

  /** Largura e posição de cada coluna da esquerda (rótulos e badges, como a da direita); devolve a soma. */
  private layoutLeftAxes(): number {
    const ctx = this.main.ctx
    const f = font(500, this.scaleStyle.fontSize, this.options.fontFamily)
    let total = 0
    for (const p of this.panes) {
      let acc = 0
      for (const a of p.leftAxes) {
        let w: number = THEME.priceAxisMinWidth
        if (ctx) {
          for (const t of a.scale.ticks()) w = Math.max(w, textWidth(ctx, f, t.label) + 2 * THEME.priceAxisPadding)
          for (const b of this.leftBadgesOf(p, a)) w = Math.max(w, badgeWidth(textWidth(ctx, f, b.text ?? a.scale.formatPrice(b.price))))
        }
        a.width = Math.ceil(w)
        acc += a.width
        a.x = -acc
      }
      total = Math.max(total, acc)
    }
    return total
  }

  /**
   * Badges de uma coluna da esquerda: só o valor (o segmento do nome invadiria a coluna vizinha;
   * convenção nossa) e nenhum com Indicator Labels em None, como os da direita.
   */
  private leftBadgesOf(p: Pane, a: LeftAxis): Badge[] {
    if (this.scaleStyle.indicatorLabels === 'none') return []
    return p.leftBadges(a, this.timeScale.visibleDataRange().to).map(({ prefix: _prefix, ...b }) => b)
  }

  /** Badges do painel: os fixos (último preço, cotação) e os das séries com `lastValueBadge`. */
  private badgesOf(p: Pane, hovered: Series | null | 'all' = this.highlighted) {
    const mode = this.scaleStyle.indicatorLabels ?? 'value'
    const label = (b: Badge): Badge[] => mode === 'none' ? [] : mode === 'name' ? [{ ...b, text: '', prefix: b.name ?? '—', prefixOnly: true, compact: false }]
      : mode === 'both' ? [{ ...b, prefix: b.name }]
        : [{ ...b, prefix: undefined }]
    return [...p.badges.flatMap(b => b.name ? label(b) : [b]), ...p.seriesBadges(this.timeScale.visibleDataRange().to, hovered).flatMap(label)]
  }

  private neededAxisWidth(): number {
    const ctx = this.main.ctx
    if (!ctx) return THEME.priceAxisMinWidth
    const f = font(500, this.scaleStyle.fontSize, this.options.fontFamily)
    let w = 0
    for (const p of this.panes) {
      for (const t of p.scale.ticks()) w = Math.max(w, textWidth(ctx, f, t.label) + 2 * THEME.priceAxisPadding)
      // Reserve space for hover labels so the plot does not move when the pointer enters a line.
      for (const b of this.badgesOf(p, 'all')) w = Math.max(w, badgeWidth(textWidth(ctx, f, b.text ?? p.scale.formatPrice(b.price))))
    }
    return Math.max(THEME.priceAxisMinWidth, Math.ceil(w))
  }

  /** Vista e escalas numa chave barata: igual à do último layout, o crosshair não precisa refazê-lo. */
  private viewKey(): string {
    const ts = this.timeScale
    let key = `${this.width}|${this.height}|${this.dpr}|${ts.spacing}|${ts.rightOffset}|${ts.count}`
    for (const p of this.panes) {
      key += `|${p.options.ratio}:${p.scale.autoScale}:${p.scale.ready}:${p.scale.signature()}`
      for (const a of p.leftAxes) key += `:${a.scale.autoScale}:${a.scale.signature()}`
    }
    return key
  }

  // --- desenho -----------------------------------------------------------------------------------

  private render(): void {
    this.raf = 0
    if (!this.fontsReady || !this.width || !this.height || this.destroyed) return
    this.dpr = this.viewWindow.devicePixelRatio || 1
    // Mudar o tamanho interno apaga o canvas. Faça isso no mesmo quadro que o redesenho.
    if (this.bg.width !== this.width || this.bg.height !== this.height || this.bg.dpr !== this.dpr) {
      for (const layer of [this.bg, this.main, this.top]) layer.resize(this.width, this.height, this.dpr)
    }
    if ((this.dirtyCursor || this.dirtyDrawings) && !this.dirtyAll && !this.dirtyTop && !this.dirtyAxis && this.stripFrom === null && this.viewKey() === this.laidOut) {
      if (this.dirtyCursor) {
        if (this.highlight()) this.drawMain(null)
        this.drawTop()
      }
      if (this.dirtyDrawings || this.drawings.busy) this.drawDrawings()
      this.dirtyCursor = false
      this.dirtyDrawings = false
      return
    }
    const sig = this.placedLayout()
    this.laidOut = this.viewKey()
    const origin = Math.round(this.plotLeft * this.dpr)
    for (const l of [this.bg, this.main, this.top, this.draw]) l.originX = origin
    const full = this.dirtyAll || sig !== this.signature
    this.signature = sig
    const hoverChanged = this.highlight()
    if (full || hoverChanged) {
      if (full) this.drawBackground()
      this.drawMain(null)
    } else {
      // faixa da barra que mudou (se estiver na tela) e/ou só a coluna da escala
      const strip = this.stripFrom !== null && this.stripFrom - 1 <= this.timeScale.visibleRange().to ? this.stripFrom : null
      // onde uma faixa não sairia igual ao desenho inteiro: barras a menos de 4 px (traços e colunas de pixel se
      // misturam), tracejado (conta desde o começo do caminho) e brilho (vaza para os lados)
      const whole = strip !== null && (this.timeScale.spacing * this.dpr < 4 || this.panes.some((p) => p.series.some((s) =>
        s.options.visible && !s.isOhlc && (s.options.lineStyle !== 'solid' || s.options.glowOpacity > 0))))
      if (strip !== null || this.dirtyAxis) this.drawMain(whole ? null : strip ?? Infinity)
    }
    if (full || this.dirtyTop || this.dirtyCursor || this.stripFrom !== null) this.drawTop()
    if (full || this.dirtyTop || this.dirtyDrawings || this.stripFrom !== null) this.drawDrawings()
    this.dirtyAll = false
    this.dirtyTop = false
    this.dirtyCursor = false
    this.dirtyDrawings = false
    this.dirtyAxis = false
    this.stripFrom = null
    this.emitRange()
    this.emitLayout()
  }

  /** O layout, com a vista já recolocada por quem a guarda quando a largura mudou (a escala de preço pode mudar com ela). */
  private placedLayout(): string {
    let sig = this.layout()
    for (let pass = 0; pass < 3 && this.plotWidth !== this.placedWidth; pass++) {
      this.placedWidth = this.plotWidth
      if (!this.listeners.width.size) break
      for (const cb of this.listeners.width) cb(this.plotWidth)
      sig = this.layout()
    }
    // o que foi invalidado até aqui sai neste desenho
    if (this.raf) this.viewWindow.cancelAnimationFrame(this.raf)
    this.raf = 0
    return sig
  }

  /** O destaque é desenhado no lugar da linha (atrás ou na frente das velas): entrar ou sair de uma refaz as séries. */
  private highlight(): boolean {
    const hovered = this.hoveredSeries()?.series ?? null
    const bar = this.hoveredPriceBar()
    if (hovered === this.highlighted && bar === this.hoveredBar) return false
    this.highlighted = hovered
    this.hoveredBar = bar
    return true
  }

  /** Só o cursor local sobre a vela pintada revela a cor original. */
  private hoveredPriceBar(): number | undefined {
    const c = this.cross
    const ts = this.timeScale
    if (!this.previewBar || !c || this.crossEcho || c.x < 0 || c.x > this.plotWidth || ts.spacing * this.dpr < 1) return
    const pane = this.panes.find(p => c.y >= p.top && c.y < p.top + p.height)
    if (!pane) return
    const index = ts.nearestIndex(c.x)
    const dx = Math.abs(c.x - ts.indexToX(index))
    for (const series of pane.series) {
      const bar = series.data[index]
      if (!series.options.visible || !series.isOhlc || !bar || !('close' in bar) || bar.hoverColor === undefined) continue
      const y = this.seriesY(pane, series)
      if (!y || dx > Math.max(0.5, ts.spacing * 0.4)) continue
      const high = y(bar.high), low = y(bar.low)
      if (c.y < Math.min(high, low) || c.y > Math.max(high, low)) continue
      if (series.type === 'candlestick' || series.type === 'hollowCandles') {
        const open = y(bar.open), close = y(bar.close)
        const body = c.y >= Math.min(open, close) && c.y <= Math.max(open, close)
        if (!body && dx > 0.5) continue
      }
      return index
    }
  }

  private frame(ctx: CanvasRenderingContext2D, p: Pane, from: number, to: number): Frame {
    const ts = this.timeScale
    return {
      ctx,
      dpr: this.dpr,
      from,
      to,
      visibleFrom: Math.max(0, Math.ceil(ts.xToIndex(0))),
      spacing: ts.spacing,
      x: (i) => ts.indexToX(i),
      time: ts.line(),
      y: this.yOf(p),
      price: p.scale.line(p.top),
      top: p.top,
      bottom: p.top + p.height,
    }
  }

  private drawBackground(): void {
    const ctx = this.bg.css()
    if (!ctx) return
    ctx.fillStyle = this.colors.background
    ctx.fillRect(-this.plotLeft, 0, this.width, this.height)
    const ts = this.timeScale
    const bandsCtx = this.bg.device()!
    drawBands(bandsCtx, this.dpr, this.bands, ts, this.plotWidth, this.plotHeight)
    for (const p of this.panes) drawBands(bandsCtx, this.dpr, p.bands, ts, this.plotWidth, p.height, p.top)
    this.drawWatermark()
    this.bg.css()
    const vr = ts.visibleRange()
    this.timeTicksCache = timeTicks({ from: vr.from, to: vr.to, timeAt: (i) => {
      const time = this.timeAt(i)
      return time === undefined ? undefined : this.localizedTime(time)
    }, xAt: (i) => ts.indexToX(i), clock24: this.timeLanguage.clock24 })
    const dev = this.bg.device()!
    if (this.gridMode === 'periods') {
      const ticks = periodTicks({ from: vr.from, to: Math.min(vr.to, this.times.length - 1),
        timeAt: index => this.times[index], xAt: index => ts.indexToX(index) })
      this.timeTicksCache = visiblePeriodLabels(ticks, this.plotWidth)
      const calendar = this.gridStyle?.calendar
      for (const [period, color, line] of [
        ['week', this.colors.grid, 'dotted'], ['month', calendar?.verticalColor, 'solid'], ['year', calendar?.quarterColor, 'solid'],
      ] as const) {
        let last = -Infinity
        const xs = ticks.filter(tick => {
          if (tick.period !== period || tick.x - last < 5) return false
          last = tick.x
          return true
        }).map(tick => tick.x)
        drawGrid(dev, this.dpr, xs, this.panes, this.plotWidth, color ?? this.colors.grid, line)
      }
      drawHorizontalGrid(dev, this.dpr, this.panes, this.plotWidth, calendar?.horizontalColor ?? this.colors.grid)
    } else if (this.gridMode !== 'none') {
      const grid = this.gridMode === 'calendar' ? gridIndices(this.times, vr.from, vr.to, ts.spacing) : null
      // "Calendar" no intraday: nenhuma vertical, só os session breaks (medido no 1h e no 5m do original)
      const calendarIntraday = this.gridMode === 'calendar' && this.intraday
      const xs = calendarIntraday ? [] : grid ? grid.map((i) => ts.indexToX(i)) : this.timeTicksCache.map((t) => t.x)
      const style = this.gridStyle
      const calendar = this.gridMode === 'calendar' ? style?.calendar : undefined
      if (calendar) {
        const quarters = calendarIntraday ? [] : quarterIndices(this.times, vr.from, vr.to).map(i => ts.indexToX(i))
        const regular = xs.filter(x => !quarters.some(q => Math.abs(q - x) < 0.5))
        const lineStyle = calendar.style === 'default' ? undefined : calendar.style
        drawGrid(dev, this.dpr, regular, this.panes, this.plotWidth, calendar.verticalColor, lineStyle ?? 'dotted')
        drawGrid(dev, this.dpr, quarters, this.panes, this.plotWidth, calendar.quarterColor, lineStyle ?? 'solid')
        drawHorizontalGrid(dev, this.dpr, this.panes, this.plotWidth, calendar.horizontalColor, lineStyle ?? 'solid', CALENDAR_HORIZONTAL_MIN_PX)
      } else {
        if (this.gridMode !== 'horizontal') drawGrid(dev, this.dpr, xs, this.panes, this.plotWidth, style?.color ?? this.colors.grid, style?.verticalStyle)
        if (this.gridMode === 'grid' || this.gridMode === 'horizontal') drawHorizontalGrid(dev, this.dpr, this.panes, this.plotWidth, style?.color ?? this.colors.grid, style?.horizontalStyle)
      }
    }
    if (this.sessionBreaks && this.intraday) {
      const xs = sessionBreakIndices(this.times, vr.from, vr.to).map((i) => ts.indexToX(i) - ts.spacing / 2)
      drawSessionBreaks(dev, this.dpr, xs, 0, this.plotHeight, this.colors.sessionBreak)
    }
    drawSeparators(dev, this.dpr, this.panes, this.plotWidth, this.width, this.colors.separator, this.colors.separatorAxis)
    const css = this.bg.css()!
    const tickColors = { ...this.colors, priceAxisText: this.scaleStyle.textColor ?? this.colors.priceAxisText }
    for (const p of this.panes) {
      // Without bars the scales keep the last range they fitted: no numbers of a previous series stay on screen.
      if (!p.options.axisLabels || !this.times.length) continue
      drawPriceTicks(css, p, p.scale.ticks(), this.plotWidth, this.options.fontFamily, tickColors, this.scaleStyle.fontSize)
      for (const a of p.leftAxes) drawPriceTicks(css, p, a.scale.ticks(), a.x, this.options.fontFamily, tickColors, this.scaleStyle.fontSize)
    }
    drawTimeAxis(css, this.plotHeight, this.width, this.plotWidth, this.timeTicksCache, this.options.fontFamily, this.colors, -this.plotLeft, this.scaleStyle.fontSize)
  }

  /** Marca d'água no fundo da área do gráfico, atrás da grade e das séries. */
  private drawWatermark(): void {
    const wm = this.watermark
    const ctx = this.bg.css()
    if (!wm || !wm.lines.length || !ctx) return
    const family = this.options.fontFamily
    const box = watermarkLayout(wm.lines, (l) => textWidth(ctx, font(l.weight, l.size, family), l.text), this.plotWidth, this.plotHeight, wm.x, wm.y, wm.alignment)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, this.plotWidth, this.plotHeight)
    ctx.clip()
    ctx.fillStyle = wm.color
    ctx.textBaseline = 'middle'
    ctx.textAlign = wm.alignment
    for (const l of box.lines) {
      ctx.font = font(l.weight, l.size, family)
      ctx.fillText(l.text, l.x, l.y)
    }
    ctx.restore()
  }

  /**
   * Séries, overlays e badges; com `stripFrom`, só a faixa da barra `stripFrom − 1` em diante
   * (`Infinity` = só a coluna da escala).
   */
  private drawMain(stripFrom: number | null): void {
    const layer = this.main
    const dev = layer.device()
    if (!dev) return
    const ts = this.timeScale
    const vr = ts.visibleDataRange()
    let from = vr.from
    // redesenho completo: o recorte inclui as colunas da esquerda (x negativo), onde ficam os badges delas;
    // os parciais começam dentro da área e deixam essas colunas como estão
    let clipX = -this.plotLeft
    if (stripFrom !== null) {
      clipX = stripFrom === Infinity ? this.plotWidth : Math.max(0, ts.indexToX(stripFrom - 1) - ts.spacing)
      from = Math.max(from, stripFrom - 2)
      layer.clear(clipX)
    } else layer.clear()
    const d = this.dpr
    dev.save()
    dev.beginPath()
    dev.rect(Math.floor(clipX * d), 0, layer.canvas.width, layer.canvas.height)
    dev.clip()
    for (const p of this.panes) {
      dev.save()
      dev.beginPath()
      dev.rect(0, Math.round(p.top * d), Math.round(this.plotWidth * d), Math.round(p.height * d))
      dev.clip()
      const all = this.frame(dev, p, vr.from, vr.to)
      const logicalTo = ts.visibleRange().to
      for (const fill of p.fills) {
        const projected = fill.upper.options.projected && fill.lower.options.projected
        drawFill(projected ? { ...all, to: logicalTo } : all, fill)
      }
      const f = this.frame(dev, p, from, vr.to)
      f.hoveredBar = this.hoveredBar
      drawPriceBoxes(f, p.priceBoxes)
      drawSegments(f, p.segments)
      for (const s of [...p.series.filter((x) => x.options.behindPrice), ...p.series.filter((x) => !x.options.behindPrice)]) {
        const y = this.seriesY(p, s)
        // destacada: a mesma linha com 1 px a mais, na mesma posição da ordem
        const drawn = s === this.highlighted && s.options.hoverHighlight ? Object.assign(Object.create(s) as Series, { options: { ...s.options, lineWidth: s.options.lineWidth + 1 } }) : s
        if (y) drawSeries({ ...f, y, price: y === f.y ? f.price : null, to: s.options.projected ? logicalTo : f.to }, drawn)
      }
      for (const s of p.series) {
        if (s.type !== 'columns' || s.options.maxColumnWidth !== 1) continue
        const y = this.seriesY(p, s)
        if (y) drawHistogramBases({ ...f, y }, s)
      }
      // marcadores, textos e tabelas em pixels CSS (todos os visíveis: o recorte cuida da faixa)
      const css = layer.css()!
      const cf = { ...all, ctx: css }
      for (const s of p.series) {
        const y = this.seriesY(p, s)
        if (y) drawMarkers(css, y === cf.y ? cf : { ...cf, y }, s, this.options.fontFamily, vr.from, vr.to)
      }
      const blocked = this.textObstruction
      const obstruction = blocked && { ...blocked, left: blocked.left - this.plotLeft, right: blocked.right - this.plotLeft }
      drawTexts(css, cf, p.texts, this.options.fontFamily, this.plotWidth, obstruction)
      drawTables(css, p, this.plotWidth, this.options.fontFamily)
      layer.device()
      dev.restore()
    }
    const css = layer.css()!
    for (const p of this.panes) {
      drawBadges(css, p, this.badgesOf(p), this.plotWidth, this.axisWidth, this.options.fontFamily, this.scaleStyle.fontSize, this.scaleStyle.allowOverlap, p.scale, this.colors.background)
      for (const a of p.leftAxes) drawBadges(css, p, this.leftBadgesOf(p, a), a.x, a.width, this.options.fontFamily, this.scaleStyle.fontSize, this.scaleStyle.allowOverlap, a.scale, this.colors.background)
    }
    layer.device()!.restore()
  }

  /**
   * y de um preço da série, em px do contêiner: na escala do painel (com o fator da base percentual
   * própria) ou na da sua coluna à esquerda. null = não desenha (fator indefinido, ou escala da
   * esquerda sem coluna neste quadro).
   */
  private seriesY(p: Pane, s: Series): ((price: number) => number) | null {
    const id = s.options.priceScaleId
    if (id !== undefined) {
      const axis = p.leftAxes.find((a) => a.id === id)
      return axis ? (price) => p.top + axis.scale.priceToY(price) : null
    }
    const factor = p.seriesPriceFactor(s)
    if (!Number.isFinite(factor)) return null
    return factor === 1 ? this.yOf(p) : (price) => p.priceToY(price * factor)
  }

  private readonly yCache = new WeakMap<Pane, (price: number) => number>()

  /** O mesmo `y` por painel, para o desenho reconhecer o caminho sem fator. */
  private yOf(p: Pane): (price: number) => number {
    let y = this.yCache.get(p)
    if (!y) this.yCache.set(p, (y = (price) => p.priceToY(price)))
    return y
  }

  private drawTop(): void {
    this.top.clear()
    this.drawLines()
    this.drawCursor()
  }

  /**
   * Desenhos, alças e prévias. Revisão 29/10: o desenho cobre a vertical do crosshair no cruzamento, por isso a camada
   * fica por cima dele. Mover o cursor não a refaz: com centenas de desenhos, era o maior custo de cada quadro.
   */
  private drawDrawings(): void {
    const layer = this.draw
    if (!this.drawings.busy && !this.panes.some((p) => p.primitives.length)) return layer.release()
    if (layer.width !== this.width || layer.height !== this.height || layer.dpr !== this.dpr) layer.resize(this.width, this.height, this.dpr)
    else layer.clear()
    const ctx = layer.css()
    if (ctx) {
      for (const p of this.panes) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, p.top, this.plotWidth, p.height)
        ctx.clip()
        const view = this.view(p)
        for (const prim of p.primitives) prim.draw(ctx, view)
        ctx.restore()
      }
    }
    this.drawHandles()
    const overlay = layer.css()
    if (overlay) this.drawings.drawOverlay(overlay, this.options.fontFamily)
  }

  private drawCursor(): void {
    const ctx = this.top.ctx
    // o eco segue a barra e o preço mesmo se a vista ou a escala mudarem depois (Pan and Zoom junto)
    const echo = this.crossEcho
    if (echo && this.cross) {
      const p = echo.price ? this.panes[echo.price.pane] : undefined
      this.cross = { x: this.timeScale.indexToX(echo.index), y: p ? p.priceToY(echo.price!.value) : -1 }
    }
    const c = this.cross
    if (!c) return this.emitCrosshair(null, null, null)
    const ts = this.timeScale
    const index = ts.nearestIndex(c.x)
    const x = ts.indexToX(index)
    const pane = this.panes.find((p) => c.y >= p.top && c.y < p.top + p.height) ?? null
    const inPlot = c.x >= 0 && c.x <= this.plotWidth
    const t = this.timeAt(index)
    let price = pane ? pane.scale.yToPrice(c.y - pane.top) : null
    let y = c.y
    // Política conservadora nossa para os modos: Close ou OHLC mais próximo na
    // barra/célula ativa; a regra universal de atração original não foi medida.
    const mode = this.crosshairStyle.mode
    const bar = pane && inPlot ? this.barOf(pane, index) : null
    if (pane && price !== null && bar && (mode === 'magnet' || mode === 'magnetOhlc')) {
      const targets = mode === 'magnet' ? [bar.close] : [bar.open, bar.high, bar.low, bar.close]
      price = targets.reduce((best, p) => Math.abs(p - price!) < Math.abs(best - price!) ? p : best)
      y = pane.priceToY(price)
    }
    this.emitCrosshair(inPlot ? index : null, pane && inPlot ? this.panes.indexOf(pane) : null, inPlot ? price : null)
    if (!ctx || mode === 'hidden') return
    drawCrosshair(
      ctx,
      this.dpr,
      {
        x,
        y: pane && inPlot ? y : null,
        pane: inPlot ? pane : null,
        timeLabel: t === undefined ? '' : (this.crosshairStyle.timeLabel ?? formatCrosshairTime)(this.localizedTime(t), this.intraday, this.timeLanguage.clock24),
        priceLabel: pane && price !== null ? pane.scale.formatValue(price) : null,
        echo: this.crossEcho !== null,
        // o preço de cada coluna da esquerda na mesma altura do cursor (observado em 07/11/2026)
        leftLabels: pane && inPlot ? pane.leftAxes.map((a) => ({ x: a.x, width: a.width, label: a.scale.formatValue(a.scale.yToPrice(y - pane.top)) })) : undefined,
      },
      this.plotWidth,
      this.axisWidth,
      this.plotHeight,
      this.options.fontFamily,
      this.crosshairStyle,
      this.colors,
      this.top.originX,
    )
  }

  /**
   * Linha com `hoverHighlight` mais perto do cursor (até metade do traço + HIT_TOLERANCE), ou null.
   * Só o cursor do próprio gráfico conta; o eco de outra célula não destaca nada.
   */
  hoveredSeries(): { pane: Pane; series: Series } | null {
    const c = this.cross
    if (!c || this.crossEcho) return null
    return this.seriesAt(c.x, c.y, true)
  }

  seriesAt(x: number, y: number, highlightOnly = false): { pane: Pane; series: Series } | null {
    if (x < 0 || x > this.plotWidth) return null
    const pane = this.panes.find((p) => y >= p.top && y < p.top + p.height)
    if (!pane) return null
    const ts = this.timeScale
    const at = Math.round(ts.xToIndex(x))
    let best: { pane: Pane; series: Series } | null = null
    let bestD = Infinity
    for (const s of pane.series) {
      if (highlightOnly && !s.options.hoverHighlight && s.options.lastValueBadge !== 'hover' || !s.options.visible || s.isOhlc) continue
      const ordinate = this.seriesY(pane, s)
      if (!ordinate) continue
      const points: { x: number; y: number }[] = []
      // os segmentos que cruzam a coluna do cursor (um passo de folga para cada lado)
      for (let i = Math.max(0, at - 2); i <= Math.min(s.data.length - 1, at + 2); i++) {
        const v = s.valueAt(i)
        if (Number.isFinite(v)) points.push({ x: ts.indexToX(i), y: ordinate(v) })
      }
      if (!points.length) continue
      const d = distanceToPolyline(points, x, y)
      if (d <= s.options.lineWidth / 2 + HIT_TOLERANCE && d < bestD) [best, bestD] = [{ pane, series: s }, d]
    }
    return best
  }

  private drawLines(): void {
    const dev = this.top.device()
    if (!dev) return
    const d = this.dpr
    for (const p of this.panes) {
      if (!p.priceLines.length) continue
      dev.save()
      dev.beginPath()
      dev.rect(0, Math.round(p.top * d), Math.round(this.plotWidth * d), Math.round(p.height * d))
      dev.clip()
      drawPriceLines(dev, d, p, p.priceLines, this.plotWidth)
      dev.restore()
    }
  }

  /**
   * Alças dos primitives selecionados (círculo azul cheio com anel branco, ≈ 9 px, igual em todo
   * desenho, inclusive na Fib cinza e no Measure verde, como no original) e os badges dos desenhos
   * nas escalas, estes na cor do desenho: preços na de preço, datas no eixo do tempo.
   */
  private drawHandles(): void {
    const ctx = this.draw.css()
    if (!ctx) return
    const family = this.options.fontFamily
    for (const pane of this.panes) {
      const view = this.view(pane)
      const prices: Badge[] = []
      for (const prim of pane.primitives) {
        const marks = (prim as Primitive & { axisMarks?: () => { prices: number[]; times: number[] } }).axisMarks?.()
        if (!marks) continue
        for (const price of marks.prices) prices.push({ price, color: prim.handleColor })
        for (const t of marks.times) {
          const x = view.timeToX(t)
          if (x >= 0 && x <= this.plotWidth) drawTimeBadge(ctx, x, this.plotHeight, badgeDate(t, this.intraday), prim.handleColor, family, this.colors.timeAxisBackground)
        }
      }
      if (prices.length) drawBadges(ctx, pane, prices, this.plotWidth, this.axisWidth, family, undefined, false, pane.scale, this.colors.background)
      ctx.lineWidth = 1.5
      for (const prim of pane.primitives) {
        if (!prim.selected || (prim as Primitive & { invisible?: boolean }).invisible) continue
        for (const h of prim.handles(view)) {
          ctx.beginPath()
          ctx.arc(h.x, h.y, HANDLE_DOT, 0, Math.PI * 2)
          ctx.fillStyle = HANDLE_FILL
          ctx.fill()
          ctx.strokeStyle = '#ffffff'
          ctx.stroke()
        }
      }
    }
  }

  /** Posição do crosshair em pixels CSS do contêiner (`null` esconde). */
  setCrosshair(pos: { x: number; y: number } | null, previewBar = true): void {
    this.previewBar = previewBar
    this.cross = pos
    this.crossEcho = null
    this.invalidate('cursor')
  }

  private emitCrosshair(index: number | null, pane: number | null, price: number | null): void {
    const key = `${index}|${pane}|${price}`
    if (key === this.lastCross) return
    this.lastCross = key
    for (const cb of this.listeners.crosshair) cb({ index, pane, price })
  }

  private emitLayout(): void {
    const leftAxes = this.panes.flatMap((p, pane) => p.leftAxes.map((a) => ({ pane, id: a.id, left: this.plotLeft + a.x, width: a.width, autoScale: a.scale.autoScale, mode: a.scale.mode })))
    const e: LayoutEvent = { panes: this.panes.map((p) => ({ top: p.top, height: p.height, autoScale: p.scale.autoScale })), plotLeft: this.plotLeft, plotWidth: this.plotWidth, axisWidth: this.axisWidth, leftAxes }
    const key = JSON.stringify(e)
    if (key === this.lastLayout) return
    this.lastLayout = key
    for (const cb of this.listeners.layout) cb(e)
  }

  private emitRange(): void {
    const r = this.visibleRange()
    const key = `${r.from}|${r.to}|${r.atLiveEdge}`
    if (key === this.lastRange) return
    this.lastRange = key
    for (const cb of this.listeners.range) cb(r)
  }
}

export function createChart(el: HTMLElement, options: Partial<ChartOptions> = {}): Chart {
  return new Chart(el, options)
}
