import type { Bar } from '../barAggregation.ts'
import { ema, highest, lowest, rma, sma, stdev, type Series } from './ma.ts'

/** Indicadores genéricos da paleta (grupos TREND, MOMENTUM, VOLATILITY e VOLUME do doc 04). */

/** RSI de Wilder. */
export function rsi(values: Series, n = 14): Series {
  const gains: Series = values.map((v, i) => (i === 0 ? NaN : Math.max(0, v - values[i - 1])))
  const losses: Series = values.map((v, i) => (i === 0 ? NaN : Math.max(0, values[i - 1] - v)))
  const g = rma(gains, n)
  const l = rma(losses, n)
  return g.map((up, i) => {
    const down = l[i]
    if (Number.isNaN(up) || Number.isNaN(down)) return NaN
    if (down === 0) return up === 0 ? 50 : 100
    return 100 - 100 / (1 + up / down)
  })
}

export function macd(values: Series, fast = 12, slow = 26, signalLength = 9) {
  const f = ema(values, fast)
  const s = ema(values, slow)
  const line = f.map((x, i) => x - s[i])
  const signal = ema(line, signalLength)
  return { macd: line, signal, hist: line.map((x, i) => x - signal[i]) }
}

export function stochastic(bars: Bar[], period = 14, smooth = 3, signal = 3) {
  const highs = highest(bars.map((bar) => bar.high), period)
  const lows = lowest(bars.map((bar) => bar.low), period)
  const raw = bars.map(({ close }, i) => highs[i] > lows[i]
    ? 100 * (close - lows[i]) / (highs[i] - lows[i]) : NaN)
  const k = sma(raw, smooth)
  return { k, d: sma(k, signal) }
}

/** Mesma razão por barra do ADR % da tabela do Lab. */
export function adrPercent(bars: Bar[], period = 20): Series {
  return sma(bars.map(({ high, low }) => low > 0 && Number.isFinite(high) && high >= low
    ? 100 * (high / low - 1) : NaN), period)
}

type TrendState = 'aboveRising' | 'belowRising' | 'aboveDeclining' | 'belowDeclining'

export function marketTrend(values: Series, length: number, kind: 'SMA' | 'EMA'): (TrendState | null)[] {
  const avg = (kind === 'EMA' ? ema : sma)(values, length)
  return values.map((price, i) => {
    const current = avg[i], previous = avg[i - 1]
    if (!Number.isFinite(current) || !Number.isFinite(previous) || price === current || current === previous) return null
    if (current > previous) return price > current ? 'aboveRising' : 'belowRising'
    return price > current ? 'aboveDeclining' : 'belowDeclining'
  })
}

/** Hipótese do Lab para o contador do Market Cycle (6.5). */
export function marketCycle(values: Series, length: number, kind: 'SMA' | 'EMA'): Series {
  const average = (kind === 'EMA' ? ema : sma)(values, length)
  let count = 0
  return values.map((price, i) => {
    if (price > average[i]) count = Math.max(count, 0) + 1
    else if (price < average[i]) count = Math.min(count, 0) - 1
    else count = 0
    return count || NaN
  })
}

export function bollinger(values: Series, n = 20, k = 2) {
  const mid = sma(values, n)
  const sd = stdev(values, n)
  return { mid, upper: mid.map((m, i) => m + k * sd[i]), lower: mid.map((m, i) => m - k * sd[i]) }
}

/** VWAP do pregão: recomeça a cada dia (o tempo das barras já está no relógio de Nova York). */
export function vwap(bars: Bar[]): Series {
  let day = NaN
  let pv = 0
  let vol = 0
  return bars.map((b) => {
    const d = Math.floor(b.time / 86400)
    if (d !== day) {
      day = d
      pv = 0
      vol = 0
    }
    pv += ((b.high + b.low + b.close) / 3) * b.volume
    vol += b.volume
    return vol > 0 ? pv / vol : NaN
  })
}

/** Máxima e mínima de 52 semanas pelo tempo (janela de 365 dias), valendo para qualquer timeframe. */
export function yearHighLow(bars: Bar[], days = 365) {
  const span = days * 86400
  const high: Series = []
  const low: Series = []
  const hq: number[] = []
  const lq: number[] = []
  for (let i = 0; i < bars.length; i++) {
    const t = bars[i].time
    while (hq.length && bars[hq[hq.length - 1]].high <= bars[i].high) hq.pop()
    while (lq.length && bars[lq[lq.length - 1]].low >= bars[i].low) lq.pop()
    hq.push(i)
    lq.push(i)
    while (bars[hq[0]].time <= t - span) hq.shift()
    while (bars[lq[0]].time <= t - span) lq.shift()
    high.push(bars[hq[0]].high)
    low.push(bars[lq[0]].low)
  }
  return { high, low }
}

export function sourcePrice(bar: Bar, source: unknown): number {
  const { open, high, low, close } = bar
  switch (source) {
    case 'open': return open
    case 'high': return high
    case 'low': return low
    case 'hl2': return (high + low) / 2
    case 'hlc3': return (high + low + close) / 3
    case 'ohlc4': return (open + high + low + close) / 4
    default: return close
  }
}
