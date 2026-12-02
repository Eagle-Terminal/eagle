import { futureTime } from './timeTicks.ts'

/** Contas puras dos overlays: empilhamento de marcadores, tabelas fixas e tempo → índice. */

/** Posição de cada marcador na pilha da sua barra e posição (0 = mais perto da barra). */
export function markerSlots(markers: { index: number; position: string }[]): number[] {
  const seen = new Map<string, number>()
  return markers.map((m) => {
    const key = `${m.index}|${m.position}`
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    return n
  })
}

export interface TableLayout {
  colWidths: number[]
  rowHeight: number
  width: number
  height: number
}

export function tableLayout<C>(rows: C[][], measure: (cell: C) => number, fontSize: number, padding: number): TableLayout {
  const cols = Math.max(0, ...rows.map((r) => r.length))
  const colWidths = Array.from({ length: cols }, (_, c) => Math.max(0, ...rows.map((r) => (r[c] ? measure(r[c]) : 0))) + 2 * padding)
  const rowHeight = fontSize + 2 * padding
  return { colWidths, rowHeight, width: colWidths.reduce((a, b) => a + b, 0), height: rows.length * rowHeight }
}

export function tablePosition(
  corner: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-right',
  w: number,
  h: number,
  rect: { left: number; top: number; width: number; height: number },
  margin: number,
  inset = 0,
): { x: number; y: number } {
  const x = corner === 'top-center' ? rect.left + (rect.width - w) / 2 : corner.endsWith('left') ? rect.left + margin + inset : rect.left + rect.width - margin - inset - w
  const y = corner.startsWith('top') ? rect.top + margin : rect.top + rect.height - margin - h
  return { x, y }
}

/** Índice da barra do tempo `t` (a anterior, se cair entre duas); depois da última, conta as barras do offset. */
export function indexOfTime(times: number[], t: number): number {
  const n = times.length
  if (!n || t <= times[0]) return 0
  const last = times[n - 1]
  if (t >= last) {
    let k = 0
    while (k < 5000 && futureTime(times, k + 1) <= t) k++
    return n - 1 + k
  }
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (times[mid] <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}
