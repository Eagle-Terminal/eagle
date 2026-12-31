/**
 * Escala de preço de um painel. Trabalha num "valor" interno: o próprio preço (linear), log10 do
 * preço (log) ou a variação % sobre a base (percentual, linear no preço). `lo`/`hi` são os valores
 * na base e no topo do painel; o auto-ajuste os escolhe para que a faixa visível caia entre as
 * margens.
 * Ticks (medidos no original, doc 04, Marco 8M): passos 1, 2, 2,5 ou 5 × 10ⁿ, o menor com pelo
 * menos 20 px entre rótulos; preços com 2 casas ("130.00") e volume abreviado ("80.00M").
 */
export type PriceMode = 'linear' | 'log' | 'percent'
export type PriceFormat = 'price' | 'volume'
export type ManualPriceView = { mode: PriceMode; bottom: number; top: number }

export interface PriceScaleOptions {
  marginTop: number
  marginBottom: number
  /** Limite em pixels para cada margem proporcional, aplicado à altura real do painel. */
  marginLimitPx?: number
  /** espaço fixo em px acima da margem de cima (o Enhanced Volume do original: 27,6 px + 16,4%) */
  marginTopPx: number
  format: PriceFormat
  /** casas decimais do formato de preço */
  precision: number
}

export interface PriceTick {
  price: number
  y: number
  label: string
}

export const TICK_MIN_PX = 20
const MANTISSAS = [1, 2, 2.5, 5]
/** folga de uma faixa sem altura (mín = máx), em fração do valor */
const FLAT = 0.01

/** Divisor e sufixo do volume abreviado. */
function volumeUnit(v: number): [number, string] {
  const a = Math.abs(v)
  return a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, '']
}

export function formatVolume(v: number): string {
  const [d, s] = volumeUnit(v)
  return `${(v / d).toFixed(2)}${s}`
}

/** Menor passo "redondo" ≥ `raw`, sem casas além de `minStep` (ex.: 0,025 não entra com 2 casas). */
export function niceStep(raw: number, minStep = 0): number {
  if (!(raw > 0)) return Math.max(minStep, 1)
  let p = 10 ** Math.floor(Math.log10(raw)) || Number.MIN_VALUE
  while (Number.isFinite(p)) {
    for (const m of MANTISSAS) {
      const step = m * p
      if (!Number.isFinite(step)) break
      if (step + 1e-12 * p >= raw && step + 1e-12 >= minStep && isMultiple(step, minStep)) return step
    }
    p *= 10
  }
  return Infinity
}

function isMultiple(step: number, unit: number): boolean {
  if (unit <= 0) return true
  const k = step / unit
  // Nessa magnitude a resolução numérica já é maior que uma unidade de precisão.
  if (k >= Number.MAX_SAFE_INTEGER) return true
  return Math.abs(k - Math.round(k)) < 1e-9
}

export class PriceScale {
  readonly options: PriceScaleOptions
  height = 0
  mode: PriceMode = 'linear'
  autoScale = true
  /** Invert scale (Axis options): preço maior embaixo */
  inverted = false
  /** Scale Price Only (Axis options): o auto-ajuste usa só a série de preço do painel */
  priceOnly = false
  /** Growth (Axis options): passo dos rótulos da faixa redonda; 0 = desligado ou fora do linear */
  private growth = false
  private growthStep = 0
  private lo = 0
  private hi = 1
  private base = 1
  /**
   * A faixa já veio dos preços da série (um ajuste com dados ou uma escala manual restaurada). Até lá, `lo`/`hi`
   * são a faixa padrão de um gráfico vazio (ou da série anterior, antes do primeiro quadro com a nova): arrastar o
   * eixo nesse estado gravaria essa faixa como manual e tiraria as velas da tela, então os gestos não agem.
   */
  ready = false

  constructor(options: Partial<PriceScaleOptions> = {}) {
    this.options = { marginTop: 0.1, marginBottom: 0.1, marginTopPx: 0, format: 'price', precision: 2, ...options }
  }

  setHeight(h: number): void {
    this.height = Math.max(0, h)
  }

  /** Assinatura da faixa atual: muda quando o desenho do painel precisa ser refeito. */
  signature(): string {
    return `${this.mode}:${this.lo}:${this.hi}:${this.height}:${this.base}:${this.inverted}:${this.growthStep}`
  }

  /** Margens do auto-ajuste (Settings › Margins do original: 8% na fábrica, 7% no Default da conta). */
  setMargins(marginTop: number, marginBottom: number, marginLimitPx?: number): void {
    this.options.marginTop = marginTop
    this.options.marginBottom = marginBottom
    this.options.marginLimitPx = marginLimitPx
  }

  setMode(mode: PriceMode): void {
    if (mode === this.mode) return
    this.mode = mode
    this.autoScale = true
  }

  /** Preço de referência do modo percentual (o primeiro fechamento visível). */
  setBase(price: number): void {
    if (price > 0) this.base = price
  }

  setAutoScale(on: boolean): void {
    this.autoScale = on
  }

  /** Bounds expressed relative to the visible prices, so the framing can move to another symbol. */
  manualView(min: number, max: number): ManualPriceView | undefined {
    if (this.autoScale) return
    const [low, high] = this.referenceRange(min, max)
    if (!(high > low) || !Number.isFinite(high - low)) return
    return { mode: this.mode, bottom: (this.lo - low) / (high - low), top: (this.hi - low) / (high - low) }
  }

  restoreManualView(view: ManualPriceView, min: number, max: number): void {
    if (view.mode !== this.mode) return
    const [low, high] = this.referenceRange(min, max)
    const bottom = low + (high - low) * view.bottom
    const top = low + (high - low) * view.top
    if (!(top > bottom) || !Number.isFinite(top - bottom)) return
    this.lo = bottom
    this.hi = top
    this.growthStep = 0
    this.autoScale = false
    this.ready = true
  }

  /** Preços na base e no topo do painel. */
  priceRange(): { low: number; high: number } {
    return { low: this.fromValue(this.lo), high: this.fromValue(this.hi) }
  }

  /**
   * Faixa manual salva, em preços. Se a barra `fit` não cabe inteira nela, a faixa anda o mínimo necessário com a
   * mesma amplitude (no valor da escala: preço na linear e no percentual, proporção entre topo e base na log) e só se
   * amplia quando a barra é maior que a amplitude. Com `widen` falso a amplitude nunca muda: uma barra maior que ela
   * fora da faixa traz só a ponta mais próxima até a borda.
   */
  restorePriceRange(low: number, high: number, fit?: { low: number; high: number }, widen = true): void {
    let bottom = this.toValue(low)
    let top = this.toValue(high)
    if (!(top > bottom) || !Number.isFinite(top - bottom)) return
    if (fit && Number.isFinite(fit.low) && Number.isFinite(fit.high)) {
      const a = this.toValue(Math.min(fit.low, fit.high))
      const b = this.toValue(Math.max(fit.low, fit.high))
      const span = top - bottom
      if (b - a > span) {
        if (widen) [bottom, top] = [a, b]
        else if (b < bottom) [bottom, top] = [b - span, b]
        else if (a > top) [bottom, top] = [a, a + span]
      } else if (a < bottom) [bottom, top] = [a, a + span]
      else if (b > top) [bottom, top] = [b - span, b]
    }
    this.lo = bottom
    this.hi = top
    this.growthStep = 0
    this.autoScale = false
    this.ready = true
  }

  setGrowth(on: boolean): void {
    this.growth = on
    if (!on) this.growthStep = 0
  }

  setInverted(on: boolean): void {
    this.inverted = on
  }

  /**
   * Pin Top / Pin Bottom (Axis options): a faixa atual ganha uma altura inteira acima (top) ou abaixo
   * (bottom), o preço fica na metade oposta e o Auto desliga. Compatível com s2-139/141 (nível 3).
   */
  pin(side: 'top' | 'bottom'): void {
    if (!this.ready) return
    const span = this.hi - this.lo
    if (side === 'top') this.hi += span
    else this.lo -= span
    this.autoScale = false
  }

  toValue(price: number): number {
    if (this.mode === 'log') return Math.log10(Math.max(price, 1e-12))
    if (this.mode === 'percent') return (price / this.base - 1) * 100
    return price
  }

  fromValue(v: number): number {
    if (this.mode === 'log') return 10 ** v
    if (this.mode === 'percent') return (v / 100 + 1) * this.base
    return v
  }

  valueToY(v: number): number {
    const y = ((this.hi - v) / (this.hi - this.lo)) * this.height
    return this.inverted ? this.height - y : y
  }

  /** Os termos de `priceToY` na escala linear, com o topo do painel; `null` nas outras, que passam pela função. */
  line(top: number): { top: number; hi: number; span: number; height: number } | null {
    return this.mode === 'linear' && !this.inverted ? { top, hi: this.hi, span: this.hi - this.lo, height: this.height } : null
  }

  yToValue(y: number): number {
    return this.hi - ((this.inverted ? this.height - y : y) / this.height) * (this.hi - this.lo)
  }

  priceToY(price: number): number {
    return this.valueToY(this.toValue(price))
  }

  yToPrice(y: number): number {
    return this.fromValue(this.yToValue(y))
  }

  private referenceRange(min: number, max: number): [number, number] {
    const low = this.toValue(min)
    const high = this.toValue(max)
    if (high - low >= 1e-12) return [low, high]
    const pad = Math.abs(this.mode === 'linear' ? low : 1) * FLAT || FLAT
    return [low - pad, high + pad]
  }

  /** Auto-ajuste à faixa de preços visível (não faz nada com o automático desligado). */
  fit(min: number, max: number): void {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return
    this.ready = true
    if (!this.autoScale) return
    this.growthStep = 0
    if (this.growth && this.mode === 'linear' && max > min) {
      // Growth: hipótese nossa que reproduz A 1D (100–200 / 20) e TSLA 1D (250–550 / 50), nível 3.
      // Cerca de 5 intervalos redondos; a ponta com folga menor que a margem ganha mais um passo.
      const step = niceStep((max - min) / 5)
      let a = Math.floor(min / step) * step
      let b = Math.ceil(max / step) * step
      if ((b - max) / (b - a) < this.options.marginTop) b += step
      if ((min - a) / (b - a) < this.options.marginBottom) a -= step
      this.lo = a
      this.hi = b
      this.growthStep = step
      return
    }
    const [a, b] = this.referenceRange(min, max)
    const { marginTop, marginBottom, marginLimitPx, marginTopPx } = this.options
    const limit = this.height > 0 && marginLimitPx !== undefined ? marginLimitPx / this.height : Infinity
    const mb = Math.min(marginBottom, limit)
    const mt = Math.min(marginTop, limit) + (this.height > 0 ? marginTopPx / this.height : 0)
    const span = (b - a) / Math.max(1e-6, 1 - mt - mb)
    this.hi = b + span * mt
    this.lo = this.hi - span
  }

  /** Arrastar o eixo: multiplica a faixa visível por `factor` (> 1 comprime) em torno do centro e desliga o automático. */
  stretch(factor: number): void {
    if (!this.ready) return
    const mid = (this.hi + this.lo) / 2
    const [min, max] = this.halfLimits(mid)
    const now = (this.hi - this.lo) / 2
    // o limite só segura o sentido do gesto: uma faixa automática já além dele não salta
    const half = factor > 1 ? Math.min(now * factor, Math.max(max, now)) : Math.max(now * factor, Math.min(min, now))
    this.hi = mid + half
    this.lo = mid - half
    this.autoScale = false
  }

  /**
   * Limites da meia-faixa no zoom manual (nossos, 6.10.1; o original não foi levado ao extremo): para
   * dentro, 1,5 passo de rótulo em volta do centro (sempre dois rótulos distintos); para fora, mil vezes
   * o valor do centro (o centro não se perde no ponto flutuante e há volta). Na log, para fora, 100 px
   * por década: com menos, `logTicks` fica com um rótulo só.
   */
  private halfLimits(mid: number): [number, number] {
    if (this.mode === 'log') {
      const p = 10 ** mid
      return [1.5 * Math.log10(1 + this.minStep() / p), this.height / 200]
    }
    return [1.5 * this.minStep(), 1e3 * Math.max(Math.abs(mid), 1)]
  }

  /** Rolar o preço: o conteúdo anda `dy` pixels (só faz sentido sem o automático). */
  pan(dy: number): void {
    if (!this.ready) return
    const dv = ((this.inverted ? -dy : dy) / this.height) * (this.hi - this.lo)
    this.hi += dv
    this.lo += dv
  }

  formatPrice(price: number): string {
    return this.options.format === 'volume' ? formatVolume(price) : price.toFixed(this.options.precision)
  }

  formatValue(price: number): string {
    return this.mode === 'percent' ? `${this.toValue(price).toFixed(2)}%` : this.formatPrice(price)
  }

  private ticksCache: { key: string; ticks: PriceTick[] } | null = null

  /** Rótulos de cima para baixo. Um quadro os pede para a largura do eixo, a grade e os números: a conta é feita uma vez. */
  ticks(minPx = TICK_MIN_PX): PriceTick[] {
    if (this.height <= 0 || !(this.hi > this.lo)) return []
    const key = `${minPx}|${this.options.format}|${this.options.precision}|${this.signature()}`
    if (this.ticksCache?.key !== key) this.ticksCache = { key, ticks: this.computeTicks(minPx) }
    return this.ticksCache.ticks
  }

  private computeTicks(minPx: number): PriceTick[] {
    const out = this.mode === 'log' ? this.logTicks(minPx) : this.linearTicks(minPx)
    return this.inverted ? out.reverse() : out
  }

  /**
   * Menor passo que o rótulo ainda distingue (duas casas): 0,01% no percentual; no volume, 0,01 da
   * unidade (K, M, B) do maior valor visível. Abaixo disso o eixo repetia rótulos (6.10.2).
   */
  private minStep(): number {
    if (this.mode === 'percent') return 0.01
    if (this.options.format === 'volume') return volumeUnit(Math.max(Math.abs(this.fromValue(this.hi)), Math.abs(this.fromValue(this.lo))))[0] / 100
    return 10 ** -this.options.precision
  }

  private linearTicks(minPx: number): PriceTick[] {
    const pxPerUnit = this.height / (this.hi - this.lo)
    const span = this.hi - this.lo
    const limit = 200
    const step = this.growthStep && span / this.growthStep < limit
      ? this.growthStep
      : niceStep(Math.max(minPx / pxPerUnit, span / (limit - 1)), this.minStep())
    const out: PriceTick[] = []
    const first = Math.floor(this.hi / step)
    if (!Number.isSafeInteger(first) || !Number.isFinite(step) || step <= 0) return out
    for (let k = first; out.length < limit && k * step >= this.lo; k--) {
      const v = clean(k * step, step)
      const price = this.fromValue(v)
      const label = this.mode === 'percent' ? `${v.toFixed(2)}%` : this.formatPrice(price)
      out.push({ price, y: this.valueToY(v), label })
    }
    return out
  }

  /**
   * Log: o passo "redondo" muda com o preço. Desce do topo com o passo calculado no preço atual;
   * abaixo dele cada unidade ocupa mais pixels, então o rótulo seguinte nunca fica perto demais.
   */
  private logTicks(minPx: number): PriceTick[] {
    const out: PriceTick[] = []
    const pxPerDecade = this.height / (this.hi - this.lo)
    const bottom = this.fromValue(this.lo)
    let p = this.fromValue(this.hi)
    let lastY: number | null = null
    for (let first = true; out.length < 200; first = false) {
      if (!Number.isFinite(p)) break
      const step = niceStep(minPx / (pxPerDecade / (p * Math.LN10)), this.minStep())
      if (!Number.isFinite(step)) break
      let c = clean(Math.floor(p / step) * step, step)
      if (!first && c >= p) c = clean(c - step, step)
      if (c <= 0 || c < bottom || (!first && c >= p)) break
      const y = this.priceToY(c)
      if (lastY === null || Math.abs(y - lastY) >= minPx - 1e-9) {
        out.push({ price: c, y, label: this.formatPrice(c) })
        lastY = y
      }
      p = c
    }
    return out
  }
}

/** Tira o ruído de ponto flutuante de um múltiplo do passo. */
function clean(v: number, step: number): number {
  const d = Math.max(0, -Math.floor(Math.log10(step)) + 2)
  return +v.toFixed(Math.min(d, 12))
}
