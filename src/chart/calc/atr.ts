import type { Bar } from '../barAggregation.ts'
import { rma, sma, type Series } from './ma.ts'

/** True range: a maior entre máxima − mínima e as distâncias ao fechamento anterior. */
export function trueRange(bars: readonly Pick<Bar, 'high' | 'low' | 'close'>[]): Series {
  return bars.map((b, i) => {
    if (i === 0) return b.high - b.low
    const pc = bars[i - 1].close
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc))
  })
}

/** ATR de Wilder (o mesmo das plataformas de gráfico em geral). */
export const atr = (bars: readonly Pick<Bar, 'high' | 'low' | 'close'>[], n: number): Series => rma(trueRange(bars), n)

export interface AtrMultiple {
  ma: Series
  atr: Series
  /** % acima (ou abaixo) da média, pelo fechamento */
  gainPct: Series
  /** ATR em % do fechamento */
  atrPct: Series
  /** quantos "ATR %" o fechamento está acima da média (a tabela usa este) */
  multiple: Series
  /** o mesmo pela máxima da barra (os pontos usam este) */
  highMultiple: Series
  /** barras em que `highMultiple` atinge o limite */
  signal: boolean[]
}

/**
 * ATR% Multiple from 50-MA (doc 04, "?" do diálogo): o quanto o preço está esticado acima da média
 * em unidades de volatilidade = (% de ganho desde a MA) / (ATR %). A tabela mostra o valor pelo
 * fechamento; o ponto acima da barra aparece quando o valor pela máxima passa do limite (10).
 */
export function atrMultiple(bars: Bar[], p: { atrLength: number; maLength: number; threshold?: number }): AtrMultiple {
  const closes = bars.map((b) => b.close)
  const ma = sma(closes, p.maLength)
  const a = atr(bars, p.atrLength)
  const threshold = p.threshold ?? 10
  const gainPct = closes.map((c, i) => (c / ma[i] - 1) * 100)
  const atrPct = closes.map((c, i) => (a[i] / c) * 100)
  const multiple = gainPct.map((g, i) => g / atrPct[i])
  const highMultiple = bars.map((b, i) => ((b.high / ma[i] - 1) * 100) / atrPct[i])
  return { ma, atr: a, gainPct, atrPct, multiple, highMultiple, signal: highMultiple.map((m) => m >= threshold) }
}
