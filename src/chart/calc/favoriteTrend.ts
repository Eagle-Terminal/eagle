import type { Bar } from '../barAggregation.ts'
import { atr, trueRange } from './atr.ts'
import { sourcePrice } from './indicators.ts'
import { ema, highest, lowest, rma } from './ma.ts'

export function rateOfChange(bars: Bar[], length: number) {
  return bars.map(({ close }, i) => {
    const previous = bars[i - length]?.close
    return previous ? (close / previous - 1) * 100 : NaN
  })
}

export function keltner(bars: Bar[], length: number, atrLength: number, multiplier: number, source: unknown = 'close') {
  const middle = ema(bars.map(b => sourcePrice(b, source)), length)
  const ranges = atr(bars, atrLength)
  return {
    middle,
    upper: middle.map((m, i) => m + multiplier * ranges[i]),
    lower: middle.map((m, i) => m - multiplier * ranges[i]),
  }
}

export function superTrend(bars: Bar[], length: number, multiplier: number) {
  const ranges = atr(bars, length)
  const up = bars.map(() => NaN)
  const down = bars.map(() => NaN)
  let bullish = false
  let lastUpper = NaN
  let lastLower = NaN
  for (let i = 0; i < bars.length; i++) {
    if (!Number.isFinite(ranges[i])) continue
    const { high, low, close } = bars[i]
    const middle = (high + low) / 2
    const upper = middle + multiplier * ranges[i]
    const lower = middle - multiplier * ranges[i]
    const previous = bars[i - 1]?.close
    const nextUpper = upper < lastUpper || previous > lastUpper ? upper : lastUpper
    const nextLower = lower > lastLower || previous < lastLower ? lower : lastLower
    if (Number.isFinite(lastUpper)) bullish = bullish ? close >= nextLower : close > nextUpper
    lastUpper = Number.isFinite(nextUpper) ? nextUpper : upper
    lastLower = Number.isFinite(nextLower) ? nextLower : lower
    if (bullish) up[i] = lastLower
    else down[i] = lastUpper
  }
  return { up, down }
}

/** Wilder SAR. Seed the initial direction from the first two closes. */
export function parabolicSar(bars: Bar[], start: number, increment: number, maximum: number) {
  const out = bars.map(() => NaN)
  if (bars.length < 2) return out
  let bullish = bars[1].close >= bars[0].close
  let extreme = bullish ? Math.max(bars[0].high, bars[1].high) : Math.min(bars[0].low, bars[1].low)
  const initial = Math.min(start, maximum)
  let factor = initial
  out[1] = bullish ? Math.min(bars[0].low, bars[1].low) : Math.max(bars[0].high, bars[1].high)
  for (let i = 2; i < bars.length; i++) {
    const b = bars[i]
    let sar = out[i - 1] + factor * (extreme - out[i - 1])
    sar = bullish ? Math.min(sar, bars[i - 1].low, bars[i - 2].low) : Math.max(sar, bars[i - 1].high, bars[i - 2].high)
    if (bullish ? b.low < sar : b.high > sar) {
      out[i] = bullish ? Math.max(extreme, b.high) : Math.min(extreme, b.low)
      bullish = !bullish
      extreme = bullish ? b.high : b.low
      factor = initial
      continue
    }
    const next = bullish ? b.high : b.low
    if (bullish ? next > extreme : next < extreme) {
      extreme = next
      factor = Math.min(maximum, factor + increment)
    }
    out[i] = sar
  }
  return out
}

export function dmi(bars: Bar[], length: number, smoothing: number) {
  const movement = bars.map((b, i) => {
    if (!i) return { up: NaN, down: NaN }
    const up = b.high - bars[i - 1].high
    const down = bars[i - 1].low - b.low
    return { up: up > 0 && up > down ? up : 0, down: down > 0 && down > up ? down : 0 }
  })
  const ranges = trueRange(bars)
  if (ranges.length) ranges[0] = NaN
  const tr = rma(ranges, length)
  const ratio = (v: number, i: number) => tr[i] === 0 ? 0 : 100 * v / tr[i]
  const plus = rma(movement.map(m => m.up), length).map(ratio)
  const minus = rma(movement.map(m => m.down), length).map(ratio)
  const dx = plus.map((p, i) => p + minus[i] === 0 ? 0 : 100 * Math.abs(p - minus[i]) / (p + minus[i]))
  return { plus, minus, adx: rma(dx, smoothing) }
}

export function ichimoku(bars: Bar[], conversionLength: number, baseLength: number, spanLength: number, displacement: number, laggingLength = displacement) {
  const high = bars.map(b => b.high)
  const low = bars.map(b => b.low)
  const midpoint = (length: number) => {
    const min = lowest(low, length)
    return highest(high, length).map((max, i) => (max + min[i]) / 2)
  }
  const conversion = midpoint(conversionLength)
  const base = midpoint(baseLength)
  const span = midpoint(spanLength)
  const offsetOf = (period: number) => Number.isFinite(period) ? Math.min(99, Math.max(0, Math.floor(period) - 1)) : 25
  const offset = offsetOf(displacement)
  const lag = offsetOf(laggingLength)
  const leadingA = Array<number>(offset).fill(NaN).concat(conversion.map((v, i) => (v + base[i]) / 2))
  const leadingB = Array<number>(offset).fill(NaN).concat(span)
  const lagging = bars.map((_, i) => bars[i + lag]?.close ?? NaN)
  return { conversion, base, leadingA, leadingB, lagging }
}
