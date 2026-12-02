import { DEFAULT_GRID } from './core.ts';
import type { GridRect } from './core.ts';

export type JoinedDivider = {
  id: string;
  axis: 'x' | 'y';
  position: number;
  start: number;
  end: number;
  before: string;
  after: string;
};

function edges(panel: GridRect, axis: JoinedDivider['axis']) {
  return axis === 'x'
    ? { from: panel.x, size: panel.w, start: panel.y, end: panel.y + panel.h }
    : { from: panel.y, size: panel.h, start: panel.x, end: panel.x + panel.w };
}

export function joinedDividers(layout: readonly GridRect[]): JoinedDivider[] {
  const panels = layout.filter(panel => !panel.overlay);
  const dividers: JoinedDivider[] = [];
  for (const axis of ['x', 'y'] as const) {
    for (const before of panels) {
      const a = edges(before, axis);
      const position = a.from + a.size;
      for (const after of panels) {
        const b = edges(after, axis);
        const start = Math.max(a.start, b.start);
        const end = Math.min(a.end, b.end);
        if (position !== b.from || start >= end) continue;
        dividers.push({ id: JSON.stringify([axis, before.id, after.id]), axis, position, start, end, before: before.id, after: after.id });
      }
    }
  }
  return dividers;
}

export function panelGaps(layout: readonly GridRect[]): JoinedDivider[] {
  const panels = layout.filter(panel => !panel.overlay);
  const gaps: JoinedDivider[] = [];
  for (const axis of ['x', 'y'] as const) {
    for (const before of panels) {
      const first = edges(before, axis);
      const boundary = first.from + first.size;
      for (const after of panels) {
        const second = edges(after, axis);
        const start = Math.max(first.start, second.start);
        const end = Math.min(first.end, second.end);
        if (boundary > second.from || start >= end) continue;
        const position = (boundary + second.from) / 2;
        if (panels.some(panel => {
          const blocker = edges(panel, axis);
          return blocker.from < position && blocker.from + blocker.size > position && blocker.start < end && blocker.end > start;
        })) continue;
        gaps.push({ id: JSON.stringify([axis, before.id, after.id]), axis, position, start, end, before: before.id, after: after.id });
      }
    }
  }
  return gaps;
}

export function closestGap(rect: GridRect, axis: JoinedDivider['axis'], gaps: readonly JoinedDivider[]) {
  const x = rect.x + rect.w / 2;
  const y = rect.y + rect.h / 2;
  let best: JoinedDivider | undefined;
  let bestDistance = Infinity;
  for (const gap of gaps) {
    if (gap.axis !== axis) continue;
    const cross = axis === 'x' ? y : x;
    const along = axis === 'x' ? x : y;
    const distance = Math.hypot(gap.position - along, Math.max(gap.start - cross, cross - gap.end, 0));
    if (distance < bestDistance) { best = gap; bestDistance = distance; }
  }
  return best;
}

export function resizeJoinedDivider<T extends GridRect>(
  panels: T[], dividers: JoinedDivider[], divider: JoinedDivider, delta: number,
): T[] {
  if (!Number.isSafeInteger(delta) || !delta) return panels;
  const { axis, position } = divider;
  const line = dividers.filter(item => item.axis === axis && item.position === position);
  const before = new Set([divider.before]);
  const after = new Set([divider.after]);
  // A panel can meet several neighbors at a T-junction. Move all connected edges together.
  let changed = true;
  while (changed) {
    const size = before.size + after.size;
    for (const item of line) {
      if (before.has(item.before) || after.has(item.after)) {
        before.add(item.before);
        after.add(item.after);
      }
    }
    changed = size !== before.size + after.size;
  }

  const minimum = axis === 'x' ? DEFAULT_GRID.minWidth : DEFAULT_GRID.minHeight;
  const stationary = panels.filter(panel => !panel.overlay && !before.has(panel.id) && !after.has(panel.id)).map(panel => edges(panel, axis));
  let lower = -Infinity;
  let upper = Infinity;
  for (const panel of panels) {
    const leading = before.has(panel.id);
    if (!leading && !after.has(panel.id)) continue;
    const edge = edges(panel, axis);
    const minSize = Math.min(minimum, edge.size);
    if (leading) lower = Math.max(lower, edge.from + minSize);
    else upper = Math.min(upper, edge.from + edge.size - minSize);
    for (const other of stationary) {
      if (edge.start >= other.end || edge.end <= other.start) continue;
      if (leading && other.from >= position) upper = Math.min(upper, other.from);
      if (!leading && other.from + other.size <= position) lower = Math.max(lower, other.from + other.size);
    }
  }

  const shift = Math.max(lower, Math.min(upper, position + delta)) - position;
  if (!shift) return panels;
  return panels.map(panel => {
    if (before.has(panel.id)) return axis === 'x' ? { ...panel, w: panel.w + shift } : { ...panel, h: panel.h + shift };
    if (after.has(panel.id)) return axis === 'x'
      ? { ...panel, x: panel.x + shift, w: panel.w - shift }
      : { ...panel, y: panel.y + shift, h: panel.h - shift };
    return panel;
  });
}
