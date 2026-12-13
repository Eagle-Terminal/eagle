import type { Bar } from '../barAggregation.ts'

/**
 * Price Labels (doc 04): topos e fundos marcados. Um pivô de alta precisa ter a máxima acima das
 * `period` barras anteriores e não abaixo das `period` seguintes (o de baixa, o espelho); por isso
 * as últimas `period` barras ainda não têm pivô confirmado. A variação é desde o pivô oposto anterior.
 */
export interface Pivot {
  index: number
  kind: 'high' | 'low'
  price: number
  changePct: number | null
}

export function pivots(bars: Bar[], period: number): Pivot[] {
  const out: Pivot[] = []
  let lastHigh: number | null = null
  let lastLow: number | null = null
  for (let i = period; i < bars.length - period; i++) {
    let isHigh = true
    let isLow = true
    for (let k = i - period; k <= i + period && (isHigh || isLow); k++) {
      if (k === i) continue
      const left = k < i
      if (left ? bars[k].high >= bars[i].high : bars[k].high > bars[i].high) isHigh = false
      if (left ? bars[k].low <= bars[i].low : bars[k].low < bars[i].low) isLow = false
    }
    if (isHigh) {
      const p = bars[i].high
      out.push({ index: i, kind: 'high', price: p, changePct: lastLow === null ? null : ((p - lastLow) / lastLow) * 100 })
      lastHigh = p
    }
    if (isLow) {
      const p = bars[i].low
      out.push({ index: i, kind: 'low', price: p, changePct: lastHigh === null ? null : ((p - lastHigh) / lastHigh) * 100 })
      lastLow = p
    }
  }
  return out
}

export interface SrLine {
  price: number
  kind: 'high' | 'low'
  from: number
  /** barra em que o fechamento rompeu a linha; null = ainda vale */
  to: number | null
}

/** Linhas de suporte/resistência de cada pivô até o rompimento; só as `max` mais recentes não rompidas ficam. */
export function supportResistance(bars: Bar[], piv: Pivot[], max: number): SrLine[] {
  const lines: SrLine[] = piv.map((p) => {
    let to: number | null = null
    for (let k = p.index + 1; k < bars.length; k++) {
      const c = bars[k].close
      if (p.kind === 'high' ? c > p.price : c < p.price) {
        to = k
        break
      }
    }
    return { price: p.price, kind: p.kind, from: p.index, to }
  })
  const open = lines.filter((l) => l.to === null)
  const drop = new Set(open.slice(0, Math.max(0, open.length - max)))
  return lines.filter((l) => !drop.has(l))
}
