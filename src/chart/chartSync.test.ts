import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChartSyncGroup } from './chartSync.ts';
import type { Chart, CrosshairEvent, RangeEvent } from './engine/index.ts';

function chartFixture(times: number[]) {
  const el = new EventTarget();
  const crosshairWrites: unknown[][] = [];
  const rangeWrites: unknown[][] = [];
  const viewportWrites: unknown[] = [];
  const timeWrites: unknown[][] = [];
  let crosshair: (event: CrosshairEvent) => void = () => {};
  let range: (event: RangeEvent) => void = () => {};
  const chart = {
    el, times, panes: [{}], drawings: { busy: false, tool: null },
    timeAt: (i: number) => times[i],
    indexAtTime: (t: number) => times.findLastIndex(time => time <= t),
    barAtClientPoint: () => 1,
    viewport: () => ({ spacing: 9, rightOffset: 3 }),
    resetView: (...args: unknown[]) => timeWrites.push(args),
    crosshairAt: (...args: unknown[]) => {
      crosshairWrites.push(args);
      crosshair({ index: 0, pane: 0, price: 99 });
    },
    showRange: (...args: unknown[]) => {
      rangeWrites.push(args);
      range({ from: 0, to: 1, atLiveEdge: false });
    },
    setViewport: (value: unknown) => viewportWrites.push(value),
    on(name: 'crosshair' | 'range', callback: unknown) {
      if (name === 'crosshair') crosshair = callback as typeof crosshair;
      else range = callback as typeof range;
      return () => {
        if (name === 'crosshair') crosshair = () => {};
        else range = () => {};
      };
    },
  } as unknown as Chart;
  return {
    chart, el, crosshairWrites, rangeWrites, viewportWrites, timeWrites,
    emitCrosshair: (event: CrosshairEvent) => crosshair(event),
    emitRange: (event: RangeEvent) => range(event),
  };
}

test('only the chart under the pointer publishes and time windows map across intervals', () => {
  const group = new ChartSyncGroup();
  const daily = chartFixture([10, 20, 30]);
  const intraday = chartFixture([10, 15, 20, 25, 30]);
  const flags = { crosshair: true, time: true, dateRange: true, panZoom: true };
  const leaveDaily = group.add('daily', daily.chart, flags);
  const leaveIntraday = group.add('intraday', intraday.chart, flags);
  daily.el.dispatchEvent(new Event('pointerenter'));
  daily.emitCrosshair({ index: 1, pane: 0, price: 75 });
  assert.deepEqual(intraday.crosshairWrites, [[2, { pane: 0, value: 75 }]]);
  assert.deepEqual(daily.crosshairWrites, []);

  daily.emitRange({ from: 0, to: 1, atLiveEdge: false });
  assert.deepEqual(intraday.rangeWrites, [[0, 3]]);
  assert.deepEqual(intraday.viewportWrites, []);
  assert.deepEqual(daily.rangeWrites, []);

  daily.el.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, clientX: 20, clientY: 40 }));
  daily.el.dispatchEvent(Object.assign(new Event('pointerup'), { button: 0, clientX: 21, clientY: 40 }));
  assert.deepEqual(intraday.timeWrites, [[3, 0]]);
  daily.el.dispatchEvent(new Event('pointerleave'));
  assert.equal(intraday.crosshairWrites.at(-1)?.[0], null);

  leaveDaily();
  const stop = group.add('daily', daily.chart, { panZoom: true });
  daily.el.dispatchEvent(new Event('wheel'));
  daily.emitRange({ from: 0, to: 1, atLiveEdge: false });
  assert.deepEqual(intraday.viewportWrites, [{ spacing: 9, rightOffset: 3 }]);
  stop();
  leaveIntraday();
});
