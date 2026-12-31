import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleBuilderResults } from './builderPine.ts';
import { runBuilderPine, type BuilderPineRequest } from './builderPineRuntime.ts';
import { Series } from './engine/model.ts';
import { drawSeries } from './engine/render/seriesRender.ts';

const bars = [2, -3, 5, -1].map((value, i) => ({
  time: 1704067200 + i * 86400, open: 100, close: 100 + value, high: 110, low: 90, volume: 100,
}));
const study = { id: 'oscillator', source: [
  'indicator("Oscillator", overlay=false)',
  'value = close - open',
  'plot(value, color=#C62828, style=plot.style_histogram, linewidth=1)',
  'plot(value, color=#FFAA00)',
  'plot(value, style=plot.style_columns)',
].join('\n') };
const request: BuilderPineRequest = { ...study, symbol: 'AAPL', timeframe: '1D', bars, daily: bars, utc: false, extended: false };

test('histogram tips and line use identical coordinates at each zoom and pixel ratio', () => {
  const reply = runBuilderPine(request);
  assert.ok(!('error' in reply));
  const [histogram, line, columns] = reply.output.lines;
  assert.equal(histogram.options.maxColumnWidth, 1);
  assert.equal(columns.options.maxColumnWidth, 5);
  const host = { invalidate() {}, invalidateFrom() {} };
  const series = [histogram, line].map(item => {
    const s = new Series(host, item.type, item.options);
    s.setData(item.data);
    return s;
  });
  for (const spacing of [1.3, 2.7, 7.5, 16, 65]) for (const dpr of [1, 1.25, 2]) {
    const vertices: number[][] = [];
    const ctx = {
      save() {}, restore() {}, beginPath() {}, stroke() {}, setLineDash() {},
      moveTo(x: number, y: number) { vertices.push([x, y]); },
      lineTo(x: number, y: number) { vertices.push([x, y]); },
    } as unknown as CanvasRenderingContext2D;
    const time = { width: 420, right: 0.3, last: bars.length - 1, spacing };
    const frame = { ctx, dpr, time, spacing, from: 0, to: time.last, top: 0, bottom: 150, price: null,
      x: (i: number) => time.width - (time.right + (time.last - i) + 0.5) * spacing,
      y: (value: number) => 70 - value * 7.8 };
    drawSeries(frame, series[0]);
    assert.equal(ctx.lineWidth, dpr);
    const tips = vertices.splice(0).filter((_, i) => i % 2 === 1);
    drawSeries(frame, series[1]);
    assert.deepEqual(tips, vertices);
  }
});

test('older history keeps the oscillator and histogram together until the worker replies', () => {
  const reply = runBuilderPine(request);
  assert.ok(!('error' in reply));
  const batch = { ...request, studies: [study] };
  const snapshot = { batch, results: new Map([[study.id, { ...reply, output: { ...reply.output, readout: () => [] } }]]) };
  const more = { ...batch, bars: [{ ...bars[0], time: bars[0].time - 86400 }, ...bars] };
  const output = visibleBuilderResults(snapshot, more).get(study.id)?.output;
  assert.ok(output);
  output.lines.forEach((line, index) => {
    assert.ok(Number.isNaN(line.data[0].value));
    assert.deepEqual(line.data.slice(1), reply.output.lines[index].data);
  });
  assert.equal(visibleBuilderResults(snapshot, { ...more, symbol: 'MSFT' }).size, 0);
  assert.equal(visibleBuilderResults(snapshot, { ...more, studies: [{ ...study, source: 'changed' }] }).size, 0);
});
