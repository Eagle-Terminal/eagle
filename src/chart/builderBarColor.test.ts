import assert from 'node:assert/strict';
import { it } from 'node:test';
import { builderPinePlan } from './builderPinePlan.ts';
import { runBuilderPine } from './builderPineRuntime.ts';
import { paintPriceBars } from './priceSeries.ts';
import { visibleBuilderResults } from './builderPine.ts';

const bars = Array.from({ length: 600 }, (_, i) => ({
  time: 1704067200 + i * 86400, open: 100, close: i % 2 ? 99 : 101, high: 102, low: 98, volume: 1000,
}));

function indicator(body: string) {
  const source = '//@version=6\nindicator("Color")\n' + body;
  const result = runBuilderPine({ id: 'color', source, bars, daily: bars, symbol: 'BTCUSD',
    timeframe: '1D', utc: true, extended: false });
  if ('error' in result) throw Error(result.error);
  return result;
}

it('colors the full price history without allocating drawings or a visible plot', () => {
  const { output, overlay, graphics } = indicator('barcolor(close > open ? #00FF00 : #FF6347)');
  assert.equal(overlay, true);
  assert.equal(graphics, undefined);
  assert.deepEqual(output.lines, []);
  assert.deepEqual(output.barColors, bars.map(bar => bar.close > bar.open ? '#00FF00' : '#FF6347'));
});

it('keeps gaps unpainted and lets the last non-na color win without changing a separate plot', () => {
  const { output, overlay } = indicator('plot(close)\nbarcolor(close > open ? color.lime : na)\n' +
    'barcolor(color=bar_index == 0 ? #abcdef : na)');
  assert.equal(overlay, false);
  assert.deepEqual(output.barColors?.slice(0, 4), ['#abcdef', undefined, '#00e676', undefined]);
  assert.equal(output.lines[0].data[0].value, 101);
});

it('respects offset, show_last and hidden colors', () => {
  const { output } = indicator('barcolor(#ff0000, offset=-1, show_last=2)\nbarcolor(#ffffff, display=display.none)');
  assert.deepEqual(output.barColors?.slice(-4), [undefined, '#ff0000', '#ff0000', undefined]);
});

it('preserves the original data when combining and removing indicators', () => {
  const prices = [{ ...bars[0], color: '#123456' }, bars[1], bars[2]];
  const layers = [{ colors: ['#abcdef', '#abcdef'] }, { colors: [undefined, '#ff0000'], previewOriginal: true }];
  const painted = paintPriceBars(prices, layers);
  assert.deepEqual(painted.map(item => item.color), ['#abcdef', '#ff0000', undefined]);
  assert.deepEqual(painted.map(item => 'close' in item && item.hoverColor), [undefined, null, undefined]);
  assert.deepEqual(paintPriceBars(prices, []), prices);
  assert.equal(prices[0].color, '#123456');
});

it('allows the palette to restore full opacity on a translucent color input', () => {
  const source = 'indicator("Color")\nink = input.color(#00ff0080, "Candles")\nbarcolor(ink)';
  assert.equal(builderPinePlan(source, { 'ink.color': '#43A047' }).inputs[0].value, '#43A047');
});

it('keeps candle colors and the reversal line aligned by time during a history refresh', () => {
  const study = { id: 'linda', source: 'indicator("Linda", overlay=true)\nbarcolor(close > open ? #00FF00 : #FF6347)\nplot(close)' };
  const batch = { studies: [study], bars: bars.slice(10, 40), daily: bars, symbol: 'BTCUSD', timeframe: '1D' as const,
    utc: true, extended: false };
  const result = runBuilderPine({ ...batch, ...study });
  if ('error' in result) throw Error(result.error);
  const snapshot = { batch, results: new Map([[study.id, { ...result, output: { ...result.output, readout: () => [] } }]]) };
  const updated = { ...batch, bars: bars.slice(8, 39) };
  const pending = visibleBuilderResults(snapshot, updated).get(study.id)?.output;
  assert.deepEqual(pending?.barColors?.slice(0, 4), [undefined, undefined, '#00FF00', '#FF6347']);
  assert.deepEqual(pending?.lines[0].data.slice(0, 4).map(point => point.value), [NaN, NaN, 101, 99]);
  assert.equal(visibleBuilderResults(snapshot, { ...updated, symbol: 'AAPL' }).size, 0);
  assert.equal(visibleBuilderResults(snapshot, { ...updated, bars: bars.slice(40) }).size, 0);
  assert.equal(visibleBuilderResults(snapshot, { ...updated, studies: [] }).size, 0);
});

it('rejects invalid colors, unknown options and local calls', () => {
  assert.throws(() => indicator('barcolor(close)'), /barcolor/);
  assert.throws(() => indicator('barcolor(color.red, width=2)'), /barcolor/);
  assert.throws(() => builderPinePlan('indicator("Test")\nif close > open\n    barcolor(color.red)'), /escopo global/);
});
