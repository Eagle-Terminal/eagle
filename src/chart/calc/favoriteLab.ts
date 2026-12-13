import type { Bar } from '../barAggregation.ts'
import { sma } from './ma.ts'
import { rmv } from './rmv.ts'

export function breakouts(bars: Bar[], percent: number): (-1 | 0 | 1)[] {
  return bars.map((b, i) => {
    const previous = bars[i - 1]
    if (!previous || !(previous.close > 0 && b.volume >= 100_000 && b.volume > previous.volume)) return 0
    const move = (b.close - previous.close) / previous.close * 100
    if (Math.abs(move) + 1e-10 < percent) return 0
    return move > 0 ? 1 : -1
  })
}

interface RmvPivotOptions {
  lookback: number
  tight: number
  merge: number
  maxPivots: number
  mode: string
  breakout: number
  adrLength: number
  adrMultiplier: number
}

interface RmvPivot {
  origin: number
  price: number
  end: number
}

export function rmvPivots(bars: Bar[], options: RmvPivotOptions): RmvPivot[] {
  const readings = rmv(bars, options.lookback)
  const adr = options.mode === 'ADR' ? sma(bars.map(b => b.high - b.low), options.adrLength) : null
  const pivots: RmvPivot[] = []
  let active: RmvPivot[] = []
  let lastOrigin = -1
  for (let i = 1; i < bars.length; i++) {
    const { high } = bars[i]
    active = active.filter(p => {
      const distance = adr ? adr[i - 1] * options.adrMultiplier : p.price * options.breakout / 100
      if (!(high > p.price + distance)) return true
      p.end = i
      return false
    })
    if (!(readings[i] < options.tight)) continue
    const origin = high >= bars[i - 1].high ? i : i - 1
    if (origin === lastOrigin) continue
    lastOrigin = origin
    const price = bars[origin].high
    if (active.some(p => Math.abs(price - p.price) <= p.price * options.merge / 100)) continue
    const pivot = { origin, price, end: bars.length - 1 }
    pivots.push(pivot)
    active.push(pivot)
  }
  return options.maxPivots > 0 ? pivots.slice(-options.maxPivots) : pivots
}
