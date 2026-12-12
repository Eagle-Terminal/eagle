type Bar = { time: number; close: number }
import type { Series } from './ma.ts'

/**
 * Relative Strength Line (doc 04): preço do ativo / preço do benchmark (SPY).
 * O original diz que o "Rating Period" (12M) normaliza a linha, e a legenda mostra valores perto de
 * 100 (ex.: 83.00); a cópia normaliza a razão para 100 no começo do período do rating
 * (aproximação: 100 = mesma força relativa de N barras atrás).
 */
export function alignBenchmark(bars: Bar[], bench: { time: number; close: number }[]): Series {
  const out: Series = []
  let j = -1
  for (const b of bars) {
    while (j + 1 < bench.length && bench[j + 1].time <= b.time) j++
    out.push(j >= 0 ? bench[j].close : NaN)
  }
  return out
}

/** `skipGaps`: a crypto pair's intraday line, whose benchmark has gaps; the anchor then steps back to the last value before one. */
export function rsLine(bars: Bar[], bench: Series, period: number, skipGaps = false): Series {
  const ratio = bars.map((b, i) => b.close / bench[i])
  let anchorAt = bars.length - 1 - period
  if (skipGaps) while (anchorAt > 0 && !Number.isFinite(ratio[anchorAt])) anchorAt--
  if (anchorAt < 0 || !Number.isFinite(ratio[anchorAt])) anchorAt = ratio.findIndex(Number.isFinite)
  const anchor = anchorAt >= 0 ? ratio[anchorAt] : NaN
  return ratio.map((r) => (r / anchor) * 100)
}

/**
 * RSNH: a linha de RS renova a máxima da janela (252 barras no diário). RSNHBP ("before price"):
 * renova enquanto o preço não renova a dele. `minBars` evita marcar o começo do histórico.
 */
export function rsNewHighs(bars: Bar[], rs: Series, window: number, o: { minBars?: number } = {}) {
  const minBars = Math.max(1, o.minBars ?? 1)
  const rsnh: boolean[] = []
  const rsnhbp: boolean[] = []
  for (let i = 0; i < bars.length; i++) {
    let hit = false
    let priceHigh = false
    if (i >= minBars && Number.isFinite(rs[i])) {
      let maxRs = -Infinity
      let maxClose = -Infinity
      for (let k = Math.max(0, i - window + 1); k < i; k++) {
        if (Number.isFinite(rs[k])) maxRs = Math.max(maxRs, rs[k])
        maxClose = Math.max(maxClose, bars[k].close)
      }
      hit = rs[i] > maxRs
      priceHigh = bars[i].close > maxClose
    }
    rsnh.push(hit)
    rsnhbp.push(hit && !priceHigh)
  }
  return { rsnh, rsnhbp }
}

/** Cruzamentos de `a` sobre `b`: 'up' quando passa a ficar acima, 'down' quando passa a ficar abaixo. */
export function crossovers(a: Series, b: Series): ('up' | 'down' | null)[] {
  return a.map((x, i) => {
    if (i === 0) return null
    const pa = a[i - 1]
    const pb = b[i - 1]
    if ([x, b[i], pa, pb].some((v) => !Number.isFinite(v))) return null
    if (pa <= pb && x > b[i]) return 'up'
    if (pa >= pb && x < b[i]) return 'down'
    return null
  })
}
