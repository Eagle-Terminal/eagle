import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { act, useState } from 'react';
import { DEFAULT_CHART } from './chartSettings.ts';
import { createChart, toolDefaults } from './engine/index.ts';
import type { Chart, DrawingSpec } from './engine/index.ts';
import { useChartDrawings } from './useChartDrawings.ts';

HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, {
  get: (_, key) => key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : () => {}, set: () => true,
})) as unknown as typeof HTMLCanvasElement.prototype.getContext;
afterEach(cleanup);

const { style, options } = toolDefaults('trendline');
// The fields in another order than the chart writes them: a copy that went through another program.
const saved = ['first', 'second'].map(id => ({ hidden: false, locked: false, text: '', options, style, type: 'trendline', id,
  points: [{ price: 100, time: 86400 }, { price: 103, time: 86400 * 5 }] })) as DrawingSpec[];

it('loads saved drawings once, whatever the order of their fields, and still follows both sides', async () => {
  let loads = 0, renders = 0;
  let stored: DrawingSpec[] = [], replace: (drawings: DrawingSpec[]) => void;
  const element = document.body.appendChild(document.createElement('div'));
  const chart: Chart = createChart(element);
  chart.addPane?.();
  const { load } = chart.drawings;
  chart.drawings.load = function (...args) { loads++; load.apply(this, args); };
  function Panel() {
    const [settings, setSettings] = useState({ ...DEFAULT_CHART, drawingBook: { 'symbol:AAPL': saved } });
    renders++;
    stored = settings.drawingBook['symbol:AAPL'];
    replace = drawings => setSettings(current => ({ ...current, drawingBook: { 'symbol:AAPL': drawings } }));
    useChartDrawings(chart, 'AAPL', settings, undefined, async patch => { setSettings(current => patch(current) as typeof current); return true; });
    return null;
  }
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
  await render(<Panel />);
  await settle();
  assert.equal(loads, 1);
  assert.ok(renders < 10, `${renders} renders with nothing happening`);
  assert.deepEqual(chart.drawings.drawings().map(item => item.id), ['first', 'second']);

  await act(async () => chart.drawings.remove(['first']));
  await settle();
  assert.deepEqual(stored.map(item => item.id), ['second'], 'an edit on the chart is saved');
  await act(async () => replace([{ ...saved[1], text: 'from another tab' }]));
  await settle();
  assert.deepEqual(chart.drawings.drawings().map(item => item.text), ['from another tab'], 'a change of the saved ones is loaded');
  chart.destroy();
});
