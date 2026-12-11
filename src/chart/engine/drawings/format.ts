import type { DrawingOptions } from './types.ts'

/**
 * Textos das estatísticas dos desenhos, nos formatos lidos no original (doc 04, "Parte 1"):
 * Trendline "29 bars (42d 0h)"; Info Line "+4.36 (+4.56%)", "20 bars (28d 0h)", "distance: 207 px",
 * "16.89°"; Measure e régua "+$7.27 (+7.72%)", "30 bars · 42d 0h", "Ann. +90.78%" ("$-12.57" no
 * negativo); Price Range "7.27 (7.72%) 727"; Date Range "30 bars, 42d" e "Vol 688.38 M".
 */

export const UP = '#22C55E'
export const DOWN = '#EF4444'

const DAY = 86400
/** Menor intervalo com a linha "Ann." no Measure e na régua (medido no original em 25/10). */
export const ANNUALIZED_MIN_DAYS = 30

/** "42d 0h"; abaixo de uma hora, "35m" (desenhado por nós: o intraday não foi visto). */
export function duration(seconds: number): string {
  const s = Math.abs(seconds)
  const sign = seconds < 0 ? '-' : ''
  if (s < 3600) return `${sign}${Math.round(s / 60)}m`
  const d = Math.floor(s / DAY)
  const h = Math.floor((s - d * DAY) / 3600)
  return `${sign}${d}d ${h}h`
}

/** "42d" no diário (Date Range); com horas quando houver (desenhado por nós). */
export function shortDuration(seconds: number): string {
  const s = Math.abs(seconds)
  const d = Math.floor(s / DAY)
  const h = Math.floor((s - d * DAY) / 3600)
  if (!d) return duration(seconds)
  return `${seconds < 0 ? '-' : ''}${d}d${h ? ` ${h}h` : ''}`
}

export function signed(v: number, digits: number): string {
  return `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.abs(v).toFixed(digits)}`
}

export function percent(from: number, to: number): number {
  return from ? ((to - from) / Math.abs(from)) * 100 : 0
}

/** Variação anualizada (composta em 365 dias corridos); sem tempo, `null`. */
export function annualized(from: number, to: number, seconds: number): number | null {
  const days = seconds / DAY
  if (!(days > 0) || !(from > 0) || !(to > 0)) return null
  return ((to / from) ** (365 / days) - 1) * 100
}

/** "688.38 M" (com espaço, como no Date Range do original). */
export function volume(v: number): string {
  const a = Math.abs(v)
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)} B`
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)} M`
  if (a >= 1e3) return `${(v / 1e3).toFixed(2)} K`
  return v.toFixed(0)
}

export interface StatLine {
  text: string
  color?: string
}

export interface LineStatsInput {
  from: number
  to: number
  bars: number
  seconds: number
  /** pixels entre os pontos */
  dx: number
  dy: number
  digits: number
}

/** Linhas do rótulo de estatísticas da Trendline e da Info Line, na ordem do original. */
export function lineStats(o: DrawingOptions, s: LineStatsInput): StatLine[] {
  const out: StatLine[] = []
  const change = s.to - s.from
  const pct = percent(s.from, s.to)
  const color = change > 0 ? UP : change < 0 ? DOWN : undefined
  if (o.showPriceRange && o.showPercentPriceRange) out.push({ text: `${signed(change, s.digits)} (${signed(pct, 2)}%)`, color })
  else if (o.showPriceRange) out.push({ text: signed(change, s.digits), color })
  else if (o.showPercentPriceRange) out.push({ text: `${signed(pct, 2)}%`, color })
  const bars = `${s.bars} bars`
  const time = `(${duration(s.seconds)})`
  if (o.showBarsRange && o.showDateTimeRange) out.push({ text: `${bars} ${time}` })
  else if (o.showBarsRange) out.push({ text: bars })
  else if (o.showDateTimeRange) out.push({ text: time })
  if (o.showDistance) out.push({ text: `distance: ${Math.round(Math.hypot(s.dx, s.dy))} px` })
  // ângulo na tela, positivo para cima
  if (o.showAngle) out.push({ text: `${((Math.atan2(-s.dy, s.dx) * 180) / Math.PI).toFixed(2)}°` })
  return out
}

/** "+$7.27" / "$-12.57", como no Measure e na régua do original. */
export function dollars(change: number, digits: number): string {
  return change >= 0 ? `+$${change.toFixed(digits)}` : `$-${Math.abs(change).toFixed(digits)}`
}

/** Rótulo do Measure e da régua com Shift. */
export function measureStats(from: number, to: number, bars: number, seconds: number, digits: number): StatLine[] {
  const change = to - from
  const color = change >= 0 ? UP : DOWN
  // o original só anualiza a partir de 30 dias corridos (sem a linha com 27, 28 e 29 dias)
  const ann = seconds >= ANNUALIZED_MIN_DAYS * DAY ? annualized(from, to, seconds) : null
  const out: StatLine[] = [
    { text: `${dollars(change, digits)} (${signed(percent(from, to), 2)}%)`, color },
    { text: `${bars} bars · ${duration(seconds)}` },
  ]
  if (ann !== null && Number.isFinite(ann)) out.push({ text: `Ann. ${signed(ann, 2)}%`, color })
  return out
}

/** "7.27 (7.72%) 727": variação, percentual e variação em ticks ("pips"). */
export function priceRangeLabel(o: DrawingOptions, from: number, to: number, digits: number): string {
  const change = to - from
  const parts: string[] = []
  const neg = change < 0 ? '-' : ''
  if (o.showPriceRange) parts.push(`${neg}${Math.abs(change).toFixed(digits)}`)
  if (o.showPercentPriceRange) parts.push(`(${neg}${Math.abs(percent(from, to)).toFixed(2)}%)`)
  if (o.showPips) parts.push(`${Math.round(change * 10 ** digits)}`)
  return parts.join(' ')
}

/** "30 bars, 42d" e "Vol 688.38 M". */
export function dateRangeLabel(o: DrawingOptions, bars: number, seconds: number, vol: number | null): string[] {
  const first = [o.showBarsRange ? `${bars} bars` : '', o.showDateTimeRange ? shortDuration(seconds) : ''].filter(Boolean).join(', ')
  const out = first ? [first] : []
  if (o.showVolume && vol !== null) out.push(`Vol ${volume(vol)}`)
  return out
}

/** "0.236" sem zeros à direita. */
export function levelText(v: number): string {
  return String(Number(v.toFixed(3)))
}
