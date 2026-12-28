import type { Chart } from './engine/index.ts';

export const SYNC_FIELDS = [
  ['interval', 'Interval'], ['type', 'Chart type'], ['crosshair', 'Crosshair'], ['time', 'Time'],
  ['panZoom', 'Pan and zoom'], ['dateRange', 'Date range'],
  ['drawings', 'Drawings'],
] as const;
export type ChartSyncKey = typeof SYNC_FIELDS[number][0];
export type ChartSyncSettings = Partial<Record<ChartSyncKey, boolean>>;

export function validChartSync(value?: ChartSyncSettings) {
  return value === undefined || !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, enabled]) => SYNC_FIELDS.some(([field]) => key === field) && typeof enabled === 'boolean');
}

export class ChartSyncGroup {
  private readonly charts = new Map<string, Chart>();
  private readonly followers = new Map<string, () => void>();
  private active?: string;

  /** `moved`: called when another chart of the group moves this one. */
  add(id: string, chart: Chart, settings?: ChartSyncSettings, moved?: () => void) {
    const eachOther = (action: (target: Chart, moved?: () => void) => void) => {
      for (const [otherId, other] of this.charts) if (otherId !== id && other.times.length) action(other, this.followers.get(otherId));
    };
    const endOf = (index: number) => {
      const next = chart.timeAt(index + 1);
      return next === undefined ? chart.timeAt(index) : next - 1;
    };
    this.charts.set(id, chart);
    if (moved) this.followers.set(id, moved);
    const lead = () => { this.active = id; };
    let press: { x: number; y: number } | undefined;
    const down = (event: PointerEvent) => {
      press = event.target === chart.el && event.button === 0 && !chart.drawings.tool && !chart.drawings.busy ? { x: event.clientX, y: event.clientY } : undefined;
      lead();
    };
    const up = (event: PointerEvent) => {
      const start = press;
      press = undefined;
      if (!settings?.time || this.active !== id || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
      const index = chart.barAtClientPoint(event.clientX, event.clientY);
      const time = index === null ? undefined : endOf(index);
      if (time === undefined) return;
      eachOther(other => {
        if (other.viewportLocked) return;
        const at = other.indexAtTime(time);
        if (at >= 0) other.resetView(at, 0);
      });
    };
    const cancel = () => { press = undefined; if (this.active === id) this.active = undefined; };
    const leave = () => {
      if (this.active !== id) return;
      this.active = undefined;
      press = undefined;
      if (settings?.crosshair) eachOther(other => other.crosshairAt(null));
    };
    const offCrosshair = chart.on('crosshair', ({ index, pane, price }) => {
      if (!settings?.crosshair || this.active !== id) return;
      const time = index === null ? undefined : chart.timeAt(index);
      eachOther(other => {
        const at = time === undefined ? -1 : other.indexAtTime(time);
        other.crosshairAt(at < 0 ? null : at, pane === 0 && price !== null && other.panes.length ? { pane: 0, value: price } : undefined);
      });
    });
    const offRange = chart.on('range', ({ from, to }) => {
      if (this.active !== id) return;
      const start = chart.timeAt(from), end = endOf(to);
      if (settings?.dateRange && start !== undefined && end !== undefined) eachOther((other, moved) => {
        if (other.viewportLocked) return;
        const first = Math.max(0, other.indexAtTime(start)), last = other.indexAtTime(end);
        if (last < 0) return;
        other.showRange(first, last);
        moved?.();
      });
      else if (settings?.panZoom) eachOther((other, moved) => {
        if (other.viewportLocked) return;
        other.setViewport(chart.viewport());
        moved?.();
      });
    });
    chart.el.addEventListener('pointerenter', lead);
    chart.el.addEventListener('wheel', lead, { passive: true });
    chart.el.addEventListener('pointerdown', down);
    chart.el.addEventListener('pointerup', up);
    chart.el.addEventListener('pointercancel', cancel);
    chart.el.addEventListener('pointerleave', leave);
    return () => {
      this.charts.delete(id);
      this.followers.delete(id);
      if (this.active === id) { leave(); this.active = undefined; }
      offCrosshair();
      offRange();
      chart.el.removeEventListener('pointerenter', lead);
      chart.el.removeEventListener('wheel', lead);
      chart.el.removeEventListener('pointerdown', down);
      chart.el.removeEventListener('pointerup', up);
      chart.el.removeEventListener('pointercancel', cancel);
      chart.el.removeEventListener('pointerleave', leave);
    };
  }
}
