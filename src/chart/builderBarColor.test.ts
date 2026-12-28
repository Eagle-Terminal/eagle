import assert from 'node:assert/strict';
import { it } from 'node:test';
import { builderPinePlan } from './builderPinePlan.ts';
import { runBuilderPine } from './builderPineRuntime.ts';
import { paintPriceBars } from './priceSeries.ts';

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
  const colors = [['#abcdef', '#abcdef'], [undefined, '#ff0000']];
  assert.deepEqual(paintPriceBars(prices, colors).map(item => item.color), ['#abcdef', '#ff0000', undefined]);
  assert.deepEqual(paintPriceBars(prices, []), prices);
  assert.equal(prices[0].color, '#123456');
});

it('rejects invalid colors, unknown options and local calls', () => {
  assert.throws(() => indicator('barcolor(close)'), /barcolor/);
  assert.throws(() => indicator('barcolor(color.red, width=2)'), /barcolor/);
  assert.throws(() => builderPinePlan('indicator("Test")\nif close > open\n    barcolor(color.red)'), /escopo global/);
});
