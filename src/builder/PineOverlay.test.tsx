import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import type { Chart } from '../chart/engine/chart.ts';
import type { Pane } from '../chart/engine/model.ts';
import { PineOverlay } from './PineOverlay.tsx';
import { PineDraw } from './pineDraw.ts';
import type { PineResult } from './pineRuntime.ts';

afterEach(cleanup);

it('follows a new chart size at once: the frame that shows it is still to be painted', async () => {
  const pane = { top: 0, height: 300, priceToY: (price: number) => 300 - price } as Pane;
  let layout = () => {};
  const chart = { el: document.createElement('div'), panes: [pane], plotLeft: 0, plotWidth: 800,
    visibleRange: () => ({ from: 0, to: 1, atLiveEdge: true }), timeScale: { indexToX: (index: number) => index * 10 },
    on(event: string, listener: () => void) { if (event === 'layout') layout = listener; return () => {}; } };
  document.body.append(chart.el);
  const result: PineResult = { series: [], colors: [], plotColors: [], fills: [], draw: new PineDraw() };
  await render(<PineOverlay chart={chart as unknown as Chart} pane={pane} result={result} />);
  const width = () => chart.el.querySelector<SVGElement>('[aria-label="Pine drawings"]')!.style.width;
  assert.equal(width(), '800px');
  chart.plotWidth = 853;
  layout();
  assert.equal(width(), '853px');
});
