/**
 * Escala de tempo por índice lógico de barra: a barra `i` fica em
 * `x = largura − (offset + (última − i) + 0,5) × espaçamento`.
 * Medidas do original (docs/04-grafico.md, Marco 8M): espaçamento padrão 10,4 px, de 1,3 a 65 px,
 * a última barra a 3,5 barras da escala (offset 3 + meia barra). Como a posição é relativa à última
 * barra, acrescentar barras antigas no começo não mexe na vista, e não há buracos de noite ou fim
 * de semana (cada barra é um índice).
 */
export interface TimeScaleOptions {
  barSpacing: number
  minBarSpacing: number
  maxBarSpacing: number
  /** barras vazias entre a última barra e a escala de preço */
  rightOffset: number
}

export const TIME_SCALE_DEFAULTS: TimeScaleOptions = { barSpacing: 10.4, minBarSpacing: 1.3, maxBarSpacing: 65, rightOffset: 3 }

/** Barras que continuam na tela nos extremos da rolagem (desenhado por nós). */
const MIN_VISIBLE = 2

export interface IndexRange {
  from: number
  to: number
}

export type FixedViewport = (IndexRange | { spacing: number }) & { margin?: number }

export class TimeScale {
  readonly options: TimeScaleOptions
  width = 0
  count = 0
  spacing: number
  rightOffset: number
  private fixed: FixedViewport | null = null

  constructor(options: Partial<TimeScaleOptions> = {}) {
    this.options = { ...TIME_SCALE_DEFAULTS, ...options }
    this.spacing = this.options.barSpacing
    this.rightOffset = this.options.rightOffset
  }

  private get last(): number {
    return this.count - 1
  }

  setWidth(width: number): void {
    this.width = Math.max(0, width)
    if (!this.applyFixedViewport()) this.clamp()
  }

  /**
   * Novo total de barras com as antigas no mesmo lugar e as novas no fim. Na borda do tempo real a
   * vista acompanha a barra nova; rolada para o passado, fica parada.
   */
  setCount(count: number): void {
    const added = count - this.count
    if (added > 0 && this.count > 0 && !this.lastBarVisible()) this.rightOffset -= added
    this.count = count
    if (!this.applyFixedViewport()) this.clamp()
  }

  /** Barras acrescentadas no começo (paginação para trás): a vista não muda. */
  prepend(n: number): void {
    this.count += n
  }

  indexToX(i: number): number {
    return this.width - (this.rightOffset + (this.last - i) + 0.5) * this.spacing
  }

  /** Os termos de `indexToX`, para os laços por barra fazerem a mesma conta sem uma chamada por ponto. */
  line(): { width: number; right: number; last: number; spacing: number } {
    return { width: this.width, right: this.rightOffset, last: this.last, spacing: this.spacing }
  }

  xToIndex(x: number): number {
    return this.last + this.rightOffset + 0.5 - (this.width - x) / this.spacing
  }

  nearestIndex(x: number): number {
    return Math.round(this.xToIndex(x))
  }

  setFixedViewport(view: FixedViewport | null): void {
    this.fixed = view
    if (!this.applyFixedViewport()) this.clamp()
  }

  private applyFixedViewport(): boolean {
    const view = this.fixed
    if (!view || !this.width) return false
    const margin = view.margin ?? 0
    this.spacing = 'spacing' in view ? Math.min(view.spacing, this.width / (margin + 1))
      : this.width / (view.to - view.from + 1 + margin)
    this.rightOffset = margin + ('spacing' in view ? 0 : view.to - this.last)
    return true
  }

  /** Índices com alguma parte na tela (inclui as barras vazias à direita). */
  visibleRange(): IndexRange {
    if (this.fixed && 'from' in this.fixed) return { from: this.fixed.from, to: this.fixed.to }
    return this.viewportRange()
  }

  /** Current coordinates, including a new placement before the previous fixed range is replaced. */
  viewportRange(): IndexRange {
    return { from: Math.floor(this.xToIndex(0) + 0.5), to: Math.ceil(this.xToIndex(this.width) - 0.5) }
  }

  visibleDataRange(): IndexRange {
    const r = this.visibleRange()
    return { from: Math.max(0, r.from), to: Math.min(this.last, r.to) }
  }

  lastBarVisible(): boolean {
    return this.xToIndex(this.width) >= this.last
  }

  /** A última barra conta como visível enquanto o centro dela está dentro da área do gráfico. */
  lastCenterVisible(): boolean {
    if (!this.count) return false
    const x = this.indexToX(this.last)
    return x >= 0 && x <= this.width
  }

  /** Na vista padrão do tempo real (o original mostra "»" fora dela). */
  atLiveEdge(): boolean {
    return this.rightOffset >= this.options.rightOffset - 1e-6
  }

  /** Zoom por `factor` com a barra sob `anchorX` parada (na borda direita, o offset em barras fica). */
  zoom(factor: number, anchorX: number): void {
    const anchor = this.xToIndex(anchorX)
    const { minBarSpacing, maxBarSpacing } = this.options
    this.spacing = Math.min(maxBarSpacing, Math.max(minBarSpacing, this.spacing * factor))
    this.rightOffset = (this.width - anchorX) / this.spacing - (this.last - anchor) - 0.5
    this.clamp()
  }

  /** Rola `n` barras: negativo vai para o passado. */
  scrollBars(n: number): void {
    this.rightOffset += n
    this.clamp()
  }

  /** Arrastar: o conteúdo anda `dx` pixels junto com o mouse. */
  pan(dx: number): void {
    this.scrollBars(-dx / this.spacing)
  }

  /** Volta ao tempo real com o offset padrão, sem mexer no zoom (End; medido no original). */
  scrollToRealtime(): void {
    this.rightOffset = this.options.rightOffset
    this.clamp()
  }

  /**
   * Nova folga padrão. Com a última barra visível (ou sem barras), a folga na tela passa a ser exatamente a nova;
   * com a última barra fora da tela, a vista não se mexe.
   */
  setRightMargin(bars: number): void {
    if (!Number.isFinite(bars)) return
    const next = Math.max(0, Math.min(100, bars))
    if (!this.count || !this.width || this.lastCenterVisible()) this.rightOffset = next
    this.options.rightOffset = next
    this.clamp()
  }

  /** Primeira barra encostada na borda esquerda (Home). */
  scrollToFirst(): void {
    this.rightOffset = this.width / this.spacing - this.count
    this.clamp()
  }

  /**
   * Vista padrão (Alt+R). Com `at`, a barra `at` fica onde a última ficaria, a `offset` barras da
   * escala, e o zoom fica (Go to Date do original: a barra da data encostada na borda direita, offset 0;
   * medido na revisão do motor: o zoom não volta a 10,4).
   */
  reset(at?: number, offset = this.options.rightOffset): void {
    if (at === undefined) this.spacing = this.options.barSpacing
    this.rightOffset = at === undefined ? this.options.rightOffset : offset - (this.last - at)
    this.clamp()
  }

  /**
   * Duplo clique no eixo do tempo (medido na revisão do motor): encaixa o histórico já carregado, sem
   * offset, mas não passa do zoom mínimo (com mais barras, as últimas que cabem a 1,3 px). Vale uma vez:
   * páginas antigas que chegarem depois ficam fora da tela, como no original.
   */
  fitAll(): void {
    if (!this.count || !this.width) return
    const { minBarSpacing, maxBarSpacing } = this.options
    this.spacing = Math.min(maxBarSpacing, Math.max(minBarSpacing, this.width / this.count))
    this.rightOffset = 0
    this.clamp()
  }

  /**
   * Espaçamento salvo (o `viewport.candleWidth` do workspace do original), dentro dos limites, com o
   * offset em barras mantido (a borda direita fica onde estava).
   */
  setSpacing(px: number): void {
    if (!Number.isFinite(px) || px <= 0) return
    const { minBarSpacing, maxBarSpacing } = this.options
    this.spacing = Math.min(maxBarSpacing, Math.max(minBarSpacing, px))
    this.clamp()
  }

  /** Espaçamento para mostrar as últimas `n` barras mais o offset padrão. */
  showBars(n: number): void {
    const { minBarSpacing, maxBarSpacing } = this.options
    this.rightOffset = this.options.rightOffset
    this.spacing = Math.min(maxBarSpacing, Math.max(minBarSpacing, this.width / (n + this.rightOffset)))
    this.clamp()
  }

  /**
   * Últimas `bars` barras na tela com `offset` barras vazias à direita: a mesma extensão de janela em qualquer
   * largura, encostada na barra mais recente (restauração da visão salva).
   */
  showLatest(bars: number, offset: number): void {
    if (!this.width || !(bars > 0) || !Number.isFinite(offset)) return
    const { minBarSpacing, maxBarSpacing } = this.options
    const right = Math.max(0, offset)
    this.spacing = Math.min(maxBarSpacing, Math.max(minBarSpacing, this.width / (bars + right)))
    this.rightOffset = right
    this.clamp()
  }

  /** Barras `from`..`to` ocupando a largura, a `to` encostada na borda direita (zoom dentro dos limites). */
  setRange(from: number, to: number): void {
    if (!this.width || to < from) return
    const { minBarSpacing, maxBarSpacing } = this.options
    this.spacing = Math.min(maxBarSpacing, Math.max(minBarSpacing, this.width / (to - from + 1)))
    this.rightOffset = to - this.last
    this.clamp()
  }

  private clamp(): void {
    if (this.count === 0 || this.width === 0) return
    const min = MIN_VISIBLE - this.count
    const max = this.width / this.spacing - MIN_VISIBLE
    this.rightOffset = Math.min(Math.max(this.rightOffset, min), Math.max(min, max))
  }
}
