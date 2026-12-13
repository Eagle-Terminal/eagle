import type { Bar } from '../barAggregation.ts'
import { sourcePrice, yearHighLow } from './indicators.ts'
import { highest, sma } from './ma.ts'

const DAY = 86400

export function anchoredVwap(bars: Bar[], anchor = bars[0]?.time, source: unknown = 'ohlc4') {
  const anchorDayLoaded = bars.length > 0 && Math.floor(anchor / DAY) >= Math.floor(bars[0].time / DAY)
  let volume = 0
  let weighted = 0
  return bars.map(b => {
    if (!anchorDayLoaded || b.time < anchor) return NaN
    volume += b.volume
    weighted += sourcePrice(b, source) * b.volume
    return volume > 0 ? weighted / volume : NaN
  })
}

const distanceFromHigh = (close: number, high: number) => high > 0 ? (close - high) / high * 100 : NaN

export function off52WeekHigh(bars: Bar[], intraday = false) {
  // No intraday, o original conta barras do gráfico, com a atual na janela.
  const highs = intraday
    ? highest(bars.map(bar => bar.high), 252, true)
    : yearHighLow(bars, 52 * 7).high
  return bars.map((bar, i) => distanceFromHigh(bar.close, highs[i]))
}

export function upDownVolumeRatio(bars: Bar[], length: number) {
  const up = sma(bars.map((b, i) => !i ? NaN : b.close > bars[i - 1].close ? b.volume : 0), length)
  const down = sma(bars.map((b, i) => !i ? NaN : b.close < bars[i - 1].close ? b.volume : 0), length)
  let last = NaN
  return up.map((volume, i) => {
    if (down[i] > 0) last = volume / down[i]
    return last
  })
}

interface Bin {
  low: number
  high: number
  up: number
  down: number
}

export interface SessionVolumeProfile {
  from: number
  to: number
  bins: Bin[]
  poc: number
  valueLow: number
  valueHigh: number
}

const total = (b: Bin) => b.up + b.down

export function volumeProfile(bars: Bar[], from: number, to: number, rows: number, percent: number): SessionVolumeProfile | null {
  if (from < 0 || from > to || to >= bars.length) return null
  let low = Infinity
  let high = -Infinity
  for (let i = from; i <= to; i++) {
    low = Math.min(low, bars[i].low)
    high = Math.max(high, bars[i].high)
  }
  const step = (high - low) / rows
  const bins: Bin[] = Array.from({ length: step > 0 ? rows : 1 }, (_, i) => ({
    low: low + i * step, high: low + (i + 1) * step, up: 0, down: 0,
  }))
  const rowAt = (price: number) => step ? Math.min(rows - 1, Math.max(0, Math.floor((price - low) / step))) : 0
  for (let i = from; i <= to; i++) {
    const b = bars[i]
    if (!(b.volume > 0)) continue
    const side = b.close >= b.open ? 'up' : 'down'
    const first = rowAt(b.low)
    const last = rowAt(b.high)
    if (last === first || b.high === b.low) {
      bins[first][side] += b.volume
      continue
    }
    for (let bin = first; bin <= last; bin++) {
      const row = bins[bin]
      const overlap = Math.max(0, Math.min(row.high, b.high) - Math.max(row.low, b.low))
      row[side] += b.volume * overlap / (b.high - b.low)
    }
  }
  const sessionVolume = bins.reduce((sum, b) => sum + total(b), 0)
  if (sessionVolume <= 0) return null
  const poc = bins.reduce((best, b, i) => total(b) > total(bins[best]) ? i : best, 0)
  let valueLow = poc
  let valueHigh = poc
  let covered = total(bins[poc])
  const target = sessionVolume * percent / 100
  // Folga para o arredondamento da divisão das barras pelas linhas, que chega a ~1e-13 do volume.
  const slack = sessionVolume * 1e-9
  while (covered < target - slack && (valueLow > 0 || valueHigh < bins.length - 1)) {
    const below = valueLow > 0 ? total(bins[valueLow - 1]) : -1
    const above = valueHigh < bins.length - 1 ? total(bins[valueHigh + 1]) : -1
    // O original nunca passa do alvo: a linha que o ultrapassaria fica de fora (GE, 23 e 24/11).
    if (covered + Math.max(above, below) > target + slack) break
    if (above > below) {
      valueHigh++
      covered += above
    } else {
      valueLow--
      covered += below
    }
  }
  return { from, to, bins, poc, valueLow, valueHigh }
}

function sessionPart(time: number) {
  const seconds = time % DAY
  if (seconds < 9.5 * 3600) return 'Pre-market'
  return seconds < 16 * 3600 ? 'Market' : 'Post-market'
}

/** Bar times are already aligned to the exchange clock by the chart feed. */
export function sessionVolumeProfiles(bars: Bar[], rows: number, percent: number, session = 'All'): SessionVolumeProfile[] {
  const out: SessionVolumeProfile[] = []
  const rowCount = Number.isFinite(rows) ? Math.min(80, Math.max(2, Math.floor(rows))) : 24
  let from = 0
  for (let i = 1; i <= bars.length; i++) {
    const next = bars[i]
    const start = bars[from].time
    const part = sessionPart(start)
    if (next && Math.floor(next.time / DAY) === Math.floor(start / DAY) &&
        (session === 'All' || sessionPart(next.time) === part)) continue
    if (session === 'All' || session === 'Each' || part === session) {
      const result = volumeProfile(bars, from, i - 1, rowCount, percent)
      if (result) out.push(result)
    }
    from = i
  }
  return out
}
