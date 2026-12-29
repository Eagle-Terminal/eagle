/**
 * Geometria dos desenhos em pixels CSS do contêiner. Funções puras, testadas.
 */
export interface Pt {
  x: number
  y: number
}

export interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * Segmento `a`→`b` estendido até a borda do retângulo: `left` passa de `a` para trás, `right`
 * passa de `b` para a frente (a ordem é a dos pontos, como no original: Extend left/right).
 */
export function extendSegment(a: Pt, b: Pt, extendLeft: boolean, extendRight: boolean, r: Rect): [Pt, Pt] {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if ((!extendLeft && !extendRight) || (dx === 0 && dy === 0)) return [a, b]
  // parâmetro t ao longo de a + t·(b − a) em que a reta sai do retângulo
  const ts: number[] = []
  if (dx !== 0) ts.push((r.left - a.x) / dx, (r.right - a.x) / dx)
  if (dy !== 0) ts.push((r.top - a.y) / dy, (r.bottom - a.y) / dy)
  const inside = (t: number) => {
    const x = a.x + t * dx
    const y = a.y + t * dy
    return x >= r.left - 1e-6 && x <= r.right + 1e-6 && y >= r.top - 1e-6 && y <= r.bottom + 1e-6
  }
  const valid = ts.filter(inside)
  const lo = valid.length ? Math.min(...valid, 0) : 0
  const hi = valid.length ? Math.max(...valid, 1) : 1
  const at = (t: number): Pt => ({ x: a.x + t * dx, y: a.y + t * dy })
  return [extendLeft ? at(Math.min(lo, 0)) : a, extendRight ? at(Math.max(hi, 1)) : b]
}

/**
 * Deslocamento dos canais: o original desloca a paralela na perpendicular da base (doc 04,
 * "Parte 1": as pontas fazem ângulo reto). Devolve a normal unitária e a distância com sinal do
 * ponto `p` até a reta `a`–`b`; o nível `k` fica em `a + n·d·k`.
 */
export function perpendicular(a: Pt, b: Pt, p: Pt): { n: Pt; d: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len === 0) return { n: { x: 0, y: -1 }, d: a.y - p.y }
  const n = { x: -dy / len, y: dx / len }
  return { n, d: (p.x - a.x) * n.x + (p.y - a.y) * n.y }
}

/**
 * Ponto preso ao múltiplo de 45° mais próximo em torno de `from` (o Shift ao desenhar): a direção
 * sai do ângulo arredondado e a distância é a projeção do cursor nela, para a ponta acompanhar o
 * mouse. Numa trava reta a coordenada presa volta igual à de `from`, sem erro de arredondamento.
 */
export function straighten(from: Pt, to: Pt): Pt {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return to
  const step = Math.PI / 4
  const angle = Math.round(Math.atan2(dy, dx) / step) * step
  // 0, ±1 ou ±√½: cos e sin de um múltiplo de 45° arredondados para o eixo exato
  const ux = Math.abs(Math.cos(angle)) < 1e-9 ? 0 : Math.cos(angle)
  const uy = Math.abs(Math.sin(angle)) < 1e-9 ? 0 : Math.sin(angle)
  const reach = dx * ux + dy * uy
  return { x: ux === 0 ? from.x : from.x + ux * reach, y: uy === 0 ? from.y : from.y + uy * reach }
}

export function offset(p: Pt, n: Pt, d: number): Pt {
  return { x: p.x + n.x * d, y: p.y + n.y * d }
}

/** Ponta de seta cheia com o vértice em `tip` (≈ 10 × 8 px no original). */
export function arrowHead(tip: Pt, from: Pt, length = 10, width = 8): [Pt, Pt, Pt] {
  const dx = tip.x - from.x
  const dy = tip.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const bx = tip.x - ux * length
  const by = tip.y - uy * length
  const hw = width / 2
  return [tip, { x: bx - uy * hw, y: by + ux * hw }, { x: bx + uy * hw, y: by - ux * hw }]
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy))
}

/** Retângulo normalizado de dois cantos opostos. */
export function rectOf(a: Pt, b: Pt): Rect {
  return { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) }
}

export function inRect(p: Pt, r: Rect, pad = 0): boolean {
  return p.x >= r.left - pad && p.x <= r.right + pad && p.y >= r.top - pad && p.y <= r.bottom + pad
}

/** O segmento cruza o retângulo (seleção por área)? */
export function segmentInRect(a: Pt, b: Pt, r: Rect): boolean {
  if (inRect(a, r) || inRect(b, r)) return true
  const corners: Pt[] = [
    { x: r.left, y: r.top },
    { x: r.right, y: r.top },
    { x: r.right, y: r.bottom },
    { x: r.left, y: r.bottom },
  ]
  return corners.some((c, i) => segmentsCross(a, b, c, corners[(i + 1) % 4]))
}

function segmentsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  const d1 = d(p3, p4, p1)
  const d2 = d(p3, p4, p2)
  const d3 = d(p1, p2, p3)
  const d4 = d(p1, p2, p4)
  return d1 * d2 < 0 && d3 * d4 < 0
}

export type MagnetMode = 'off' | 'weak' | 'strong'

/** Revisão 29/10: encaixa a ~30 px, fica livre a 31–35 px (medida visual com ~1 px de incerteza). */
export const WEAK_MAGNET_PX = 30

/**
 * Ímã: o preço mais próximo entre abertura, máxima, mínima e fechamento da barra (só máxima,
 * mínima e fechamento num gráfico HLC). `strong` (e o Ctrl) gruda sempre, sem limite de distância;
 * `weak` só quando o cursor está a até `WEAK_MAGNET_PX` do valor. Observado no original (doc 04).
 */
export function magnetPrice(
  y: number,
  bar: { open: number; high: number; low: number; close: number } | null,
  priceToY: (p: number) => number,
  mode: MagnetMode,
  hlcOnly = false,
): number | null {
  if (!bar || mode === 'off') return null
  const values = hlcOnly ? [bar.high, bar.low, bar.close] : [bar.open, bar.high, bar.low, bar.close]
  let best: number | null = null
  let bestD = Infinity
  for (const v of values) {
    const d = Math.abs(priceToY(v) - y)
    if (d < bestD) [best, bestD] = [v, d]
  }
  if (mode === 'weak' && bestD > WEAK_MAGNET_PX) return null
  return best
}
