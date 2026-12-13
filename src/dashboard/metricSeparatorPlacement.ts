import type { MetricsSplitSide } from './metricsProfilePreferences.ts';

type Point = { x: number; y: number };
type Line = Point & { length: number; orientation: 'horizontal' | 'vertical' };
export type SeparatorPlacement = Line & (
  { kind: 'metric'; column: number; item?: string; after?: boolean } | { kind: 'results' } | { kind: 'boundary'; side: MetricsSplitSide }
);

const snapDistance = 12;
const inside = (value: number, start: number, end: number) => value >= start && value <= end;

export function findSeparatorPlacement(panel: HTMLElement, id: string, { x, y }: Point): SeparatorPlacement | undefined {
  const panelBox = panel.closest('.grid-panel-content')?.getBoundingClientRect() ?? panel.getBoundingClientRect();
  if (!inside(x, panelBox.left, panelBox.right) || !inside(y, panelBox.top, panelBox.bottom)) return;

  const metrics = panel.querySelector('.metrics-panel-sections > .metric-panel-block');
  if (metrics) for (const group of panel.querySelectorAll<HTMLElement>('[data-metric-results-side]')) {
    if (group.dataset.boundaryId && group.dataset.boundaryId !== id) continue;
    const side = group.dataset.metricResultsSide as MetricsSplitSide;
    const a = group.getBoundingClientRect();
    const b = metrics.getBoundingClientRect();
    const seam = (side === 'above' ? a.bottom + b.top : b.bottom + a.top) / 2;
    if (inside(x, a.left, a.right) && Math.abs(y - seam) <= 7) {
      return { kind: 'boundary', side, orientation: 'horizontal', x: a.left, y: seam, length: a.width };
    }
  }

  const viewport = panel.querySelector('.market-metrics-scroll');

  const columns = [...panel.querySelectorAll<HTMLElement>('.market-metrics > dl')];
  const boxes = columns.map(column => column.getBoundingClientRect());
  if (viewport && boxes.length) {
    const view = viewport.getBoundingClientRect();
    if (inside(x, view.left, view.right) && inside(y, view.top - 4, view.bottom + 4)) {
      let closest: SeparatorPlacement | undefined;
      let distance = snapDistance;
      for (let index = 0; index < boxes.length - 1; index++) {
        const center = (boxes[index].right + boxes[index + 1].left) / 2;
        const delta = Math.abs(x - center);
        if (!inside(center, view.left, view.right) || delta > distance) continue;
        distance = delta;
        const top = Math.max(view.top, panelBox.top);
        closest = { kind: 'metric', column: index, orientation: 'vertical', x: center, y: top,
          length: Math.max(12, Math.min(view.bottom, panelBox.bottom) - top) };
      }
      if (closest) return closest;

      const column = boxes.findIndex(box => inside(x, box.left, box.right));
      if (column < 0) return;
      const columnBox = boxes[column];
      const rows = [...columns[column].querySelectorAll<HTMLElement>(':scope > [data-metric-item]')]
        .filter(row => row.dataset.metricItem !== id && !row.hasAttribute('data-vertical-separator'));
      const before = rows.find(row => {
        const box = row.getBoundingClientRect();
        return y < (box.top + box.bottom) / 2;
      });
      const anchor = before ?? rows.at(-1);
      const anchorBox = anchor?.getBoundingClientRect();
      const left = Math.max(columnBox.left, view.left);
      return { kind: 'metric', column, item: anchor?.dataset.metricItem, after: !before, orientation: 'horizontal',
        x: left, y: before ? anchorBox!.top : anchorBox?.bottom ?? columnBox.top, length: Math.min(columnBox.right, view.right) - left };
    }
  }

  const tables = panel.querySelectorAll('.metric-panel-block > .market-quarterly');
  if (tables.length !== 2) return;
  const [first, second] = [...tables].map(table => table.closest('.metric-result-row')!);
  if (first === second) {
    const [left, , right] = first.children.length === 3 ? first.children : [first.firstElementChild, null, first.lastElementChild];
    if (!left || !right) return;
    const a = left.getBoundingClientRect();
    const b = right.getBoundingClientRect();
    const center = (a.right + b.left) / 2;
    if (Math.abs(x - center) <= snapDistance && inside(y, a.top, Math.max(a.bottom, b.bottom))) {
      return { kind: 'results', orientation: 'vertical', x: center, y: a.top, length: Math.max(a.bottom, b.bottom) - a.top };
    }
  } else if (first.parentElement === second.parentElement) {
    const a = tables[0].getBoundingClientRect();
    const b = tables[1].getBoundingClientRect();
    const center = (a.bottom + b.top) / 2;
    if (Math.abs(y - center) <= snapDistance && inside(x, a.left, a.right)) {
      return { kind: 'results', orientation: 'horizontal', x: a.left, y: center, length: a.width };
    }
  }
}
