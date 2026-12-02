/** Geometria do hit-testing dos primitives (tolerância em pixels CSS; desenhada por nós). */
export const HIT_TOLERANCE = 5

/** Linha horizontal em `y` que vai de `left` a `right`. */
export function hitHorizontal(y: number, py: number, px: number, left: number, right: number, tolerance = HIT_TOLERANCE): boolean {
  return px >= left && px <= right && Math.abs(py - y) <= tolerance
}

/** Menor distância de (px, py) à poligonal `points` (pontos ligados em ordem). */
export function distanceToPolyline(points: { x: number; y: number }[], px: number, py: number): number {
  let best = Infinity
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[i + 1] ?? a
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len)) : 0
    best = Math.min(best, Math.hypot(a.x + t * dx - px, a.y + t * dy - py))
  }
  return best
}

/** Índice do ponto mais perto de (px, py) dentro de `radius`, ou −1. */
export function nearestPoint(points: { x: number; y: number }[], px: number, py: number, radius: number): number {
  let best = -1
  let bestD = radius
  points.forEach((p, i) => {
    const d = Math.hypot(p.x - px, p.y - py)
    if (d <= bestD) [best, bestD] = [i, d]
  })
  return best
}
