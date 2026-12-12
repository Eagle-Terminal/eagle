import type { Bar } from '../barAggregation.ts'
import { sma, type Series } from './ma.ts'

/**
 * Destaques e rótulos do Enhanced Volume (doc 04). Os tooltips do original dizem o que cada um
 * marca, mas não os limites; os números abaixo seguem as definições clássicas e são aproximação.
 */
export type VolumeUnit = 'intraday' | 'D' | 'W' | 'M'
export type HighVolumeLabel = 'HVIPO' | 'HVIPOW' | 'HVE' | 'HV1' | 'HVLE'

const isUp = (bars: Bar[], i: number) => i > 0 && bars[i].close > bars[i - 1].close
const isDown = (bars: Bar[], i: number) => i > 0 && bars[i].close < bars[i - 1].close
const volumes = (bars: Bar[]) => bars.map((b) => b.volume)
/** Posição do fechamento no range da barra (0 = mínima, 1 = máxima). */
const closePosition = (b: Bar) => (b.high > b.low ? (b.close - b.low) / (b.high - b.low) : 0.5)

/** Pocket Pivot: barra de alta com volume maior que o maior volume de baixa das `lookback` anteriores. */
export function pocketPivot(bars: Bar[], lookback = 10): boolean[] {
  return bars.map((b, i) => {
    if (i < lookback || !isUp(bars, i)) return false
    let maxDown = 0
    for (let k = i - lookback; k < i; k++) if (isDown(bars, k)) maxDown = Math.max(maxDown, bars[k].volume)
    return b.volume > maxDown
  })
}

/** Volume Dry Up: volume abaixo de `ratio` (metade) da média de volume. */
export function dryUp(bars: Bar[], maLength = 50, ratio = 0.5): boolean[] {
  const avg = sma(volumes(bars), maLength)
  return bars.map((b, i) => b.volume < avg[i] * ratio)
}

/** Distribution: baixa com volume acima da média, a não ser que feche nos 40% superiores do range. */
export function distribution(bars: Bar[], maLength = 50): boolean[] {
  const avg = sma(volumes(bars), maLength)
  return bars.map((b, i) => isDown(bars, i) && b.volume > avg[i] && closePosition(b) < 0.6)
}

/** Accumulation: alta com volume acima da média e fechamento nos 40% superiores do range. */
export function accumulation(bars: Bar[], maLength = 50): boolean[] {
  const avg = sma(volumes(bars), maLength)
  return bars.map((b, i) => isUp(bars, i) && b.volume > avg[i] && closePosition(b) >= 0.6)
}

const HV1: Record<Exclude<VolumeUnit, 'intraday'>, number> = { D: 252, W: 52, M: 12 }
const HVE: Record<Exclude<VolumeUnit, 'intraday'>, number> = { D: 756, W: 156, M: 36 }
const IPO_WEEK: Record<Exclude<VolumeUnit, 'intraday'>, number> = { D: 5, W: 1, M: 1 }

/**
 * Rótulos de maior volume, do mais forte para o mais fraco: desde o IPO (HVIPO), desde a semana do
 * IPO (HVIPOW), na janela HVE (~3 anos), no ano (HV1) e desde o último resultado (HVLE). "Desde o
 * IPO" só vale com o histórico completo carregado. Cada barra leva no máximo um rótulo.
 */
export function highVolumeLabels(
  bars: Bar[],
  o: { unit: VolumeUnit; fullHistory: boolean; lastEarnings?: number | null; hve?: boolean; hv1?: boolean },
): (HighVolumeLabel | null)[] {
  const out: (HighVolumeLabel | null)[] = bars.map(() => null)
  if (o.unit === 'intraday') return out
  const v = volumes(bars)
  // máxima corrente desde o começo, a partir da semana do IPO e desde o resultado
  let maxAll = -Infinity
  let maxIpoW = -Infinity
  let maxLe = -Infinity
  const ipoW = IPO_WEEK[o.unit]
  const le = o.lastEarnings ?? null
  const leStart = le === null ? -1 : bars.findIndex((b) => b.time >= le)
  const windowMax = (i: number, n: number) => {
    if (i < n) return Infinity
    let m = -Infinity
    for (let k = i - n; k < i; k++) m = Math.max(m, v[k])
    return m
  }
  for (let i = 0; i < bars.length; i++) {
    const x = v[i]
    let label: HighVolumeLabel | null = null
    if (o.fullHistory && i > 0 && x > maxAll) label = 'HVIPO'
    else if (o.fullHistory && i > ipoW && x > maxIpoW) label = 'HVIPOW'
    else if (o.hve !== false && x > windowMax(i, HVE[o.unit])) label = 'HVE'
    else if (o.hv1 !== false && x > windowMax(i, HV1[o.unit])) label = 'HV1'
    else if (leStart >= 0 && i > leStart && x > maxLe) label = 'HVLE'
    out[i] = label
    maxAll = Math.max(maxAll, x)
    if (i >= ipoW) maxIpoW = Math.max(maxIpoW, x)
    if (leStart >= 0 && i >= leStart) maxLe = Math.max(maxLe, x)
  }
  return out
}

/** Cor da barra de volume: pelo fechamento anterior (padrão) ou pela abertura. */
export function volumeColors(bars: Bar[], byPrevClose: boolean): ('up' | 'down')[] {
  return bars.map((b, i) => {
    const ref = byPrevClose && i > 0 ? bars[i - 1].close : b.open
    return b.close < ref ? 'down' : 'up'
  })
}

/** Picos de volume para o "Label Volume": dominam `side` barras de cada lado e passam de 1,5x a média. */
export function volumePeaks(bars: Bar[], maLength = 50, side = 10, mult = 1.5): boolean[] {
  const v = volumes(bars)
  const avg = sma(v, maLength)
  return v.map((x, i) => {
    if (i < side || i + side >= v.length || !(x > avg[i] * mult)) return false
    for (let k = i - side; k < i; k++) if (v[k] >= x) return false
    for (let k = i + 1; k <= i + side; k++) if (v[k] > x) return false
    return true
  })
}

/** U/D Vol: volume dos dias de alta / volume dos dias de baixa nas últimas `n` barras. */
export function udRatio(bars: Bar[], n = 50): Series {
  return bars.map((_, i) => {
    if (i < n) return NaN
    let up = 0
    let down = 0
    for (let k = i - n + 1; k <= i; k++) {
      if (isUp(bars, k)) up += bars[k].volume
      else if (isDown(bars, k)) down += bars[k].volume
    }
    return down > 0 ? up / down : NaN
  })
}

/** Média de volume financeiro (fechamento × volume). */
export const avgDollarVolume = (bars: Bar[], n = 20): Series => sma(bars.map((b) => b.close * b.volume), n)
