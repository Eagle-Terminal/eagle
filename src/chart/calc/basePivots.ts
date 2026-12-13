import type { Bar } from '../barAggregation.ts'

/**
 * Base Pivots, aproximação do Lab (hipótese em evidence/indicadores/base-pivots/hipotese.md).
 * Usa só as barras recebidas: no Replay, o corte é o fim da série e nada depois dele entra no cálculo.
 */
export interface BasePivotOptions {
  lookback: number
  maxPivots: number
  mergePercent: number
  breakoutMode: 'Percent' | 'ADR'
  breakoutPercent: number
  adrLength: number
  adrMultiplier: number
  advancingOnly: boolean
}

export interface BasePivot {
  /** barra da máxima; o traço começa nela */
  origin: number
  /** barra do rompimento (incluída no traço) ou a última barra do corte */
  end: number
  broken: boolean
  price: number
  /** barras de `origin` a `end` */
  duration: number
  /** recuo máximo de (origin, end] em % do preço, inteiro */
  depth: number
}

/** `stageOf(i)`: fase local da barra i; 3 e 4 descartam o pivô com Advancing Stages Only. */
export function basePivots(bars: Bar[], o: BasePivotOptions, stageOf?: (index: number) => number | null | undefined): BasePivot[] {
  const L = Math.max(1, Math.floor(o.lookback))
  const n = bars.length
  const found: BasePivot[] = []
  const limits = breakoutLimits(bars, o)
  for (let i = L; i + L < n; i++) {
    const price = bars[i].high
    let ok = true
    for (let k = i - L; k <= i + L && ok; k++) if (k < i ? bars[k].high > price : k > i && bars[k].high >= price) ok = false
    if (!ok) continue
    if (o.advancingOnly && stageOf) {
      const stage = stageOf(i)
      if (stage === 3 || stage === 4) continue
    }
    let end = n - 1
    let broken = false
    for (let j = i + L + 1; j < n; j++) {
      const limit = limits ? limits[j] : (price * o.breakoutPercent) / 100
      if (bars[j].high > price + limit) { end = j; broken = true; break }
    }
    let low = Infinity
    for (let k = i + 1; k <= end; k++) low = Math.min(low, bars[k].low)
    found.push({ origin: i, end, broken, price, duration: end - i, depth: Math.round(((price - low) / price) * 100) })
  }
  let shown = found
  if (o.mergePercent > 0) {
    const kept: BasePivot[] = []
    for (const p of [...found].sort((a, b) => b.duration - a.duration || a.origin - b.origin)) {
      const merged = kept.some(q => p.origin < q.end && q.origin < p.end && (Math.abs(p.price - q.price) / q.price) * 100 <= o.mergePercent)
      if (!merged) kept.push(p)
    }
    shown = kept.sort((a, b) => a.origin - b.origin)
  }
  return o.maxPivots > 0 ? shown.slice(-o.maxPivots) : shown
}

/**
 * Modo ADR: distância que fecha a linha em cada barra j (mult × média de high − low das N anteriores),
 * calculada uma vez por barra e não a cada pivô; Infinity sem N barras anteriores (não rompe).
 * A soma segue a mesma ordem da janela, para o limite estrito não mudar por arredondamento.
 */
function breakoutLimits(bars: Bar[], o: BasePivotOptions): Float64Array | null {
  if (o.breakoutMode === 'Percent') return null
  const N = Math.max(1, Math.floor(o.adrLength))
  const out = new Float64Array(bars.length).fill(Infinity)
  for (let j = N; j < bars.length; j++) {
    let sum = 0
    for (let k = j - N; k < j; k++) sum += bars[k].high - bars[k].low
    out[j] = o.adrMultiplier * (sum / N)
  }
  return out
}
