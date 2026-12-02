/** Dados de série e derivações puras (Heikin-Ashi). */
export interface OhlcPoint {
  open: number
  high: number
  low: number
  close: number
}

/** Heikin-Ashi: os outros campos da barra (ex.: volume) passam intactos. */
export function heikinAshi<T extends OhlcPoint>(bars: T[]): T[] {
  const out: T[] = []
  for (const b of bars) {
    const prev = out[out.length - 1]
    const close = (b.open + b.high + b.low + b.close) / 4
    const open = prev ? (prev.open + prev.close) / 2 : (b.open + b.close) / 2
    out.push({ ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) })
  }
  return out
}
