import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sampleDailyBars, sampleMinuteBars } from '../../test/chartSamples.ts';
import { newIndicator } from './chartSettings.ts';
import { Drawing, Series, TOOL_IDS, toolDefaults, type Datum, type OhlcDatum, type PrimitiveView, type SeriesOptions, type SeriesType, type ToolId } from './engine/index.ts';
import { PriceScale } from './engine/core/priceScale.ts';
import { distToSegment } from './engine/drawings/geometry.ts';
import { drawSeries, pointsOf, type Frame } from './engine/render/seriesRender.ts';
import { groupIntraday } from './intraday.ts';
import { dailyInput, sameBars, StudyResults } from './studyResults.ts';
import { TECHNICAL_STUDIES } from './technicalCatalog.ts';
import { calculateTechnical } from './technicalStudies.ts';

let seed = 11;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
const between = (low: number, high: number) => low + random() * (high - low);

/** A context that keeps what each pixel received: how many layers of each translucent colour, or the last opaque one. */
function pixels() {
  const painted = new Map<string, string[]>();
  let open: [number, number, number, number][] = [];
  const paint = (list: [number, number, number, number][], color: string) => {
    const covered = new Set<string>();
    for (const [x, y, w, h] of list) for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) covered.add(`${i},${j}`);
    for (const at of covered) painted.set(at, [...painted.get(at) ?? [], color + (ctx.globalAlpha < 1 ? ' faded' : '')]);
  };
  const saved: number[] = [];
  const ctx = {
    fillStyle: '', globalAlpha: 1, calls: 0,
    save() { saved.push(this.globalAlpha); }, restore() { this.globalAlpha = saved.pop()!; },
    beginPath() { open = []; },
    rect(x: number, y: number, w: number, h: number) { open.push([x, y, w, h]); },
    fill() { paint(open, this.fillStyle); },
    fillRect(x: number, y: number, w: number, h: number) { this.calls++; paint([[x, y, w, h]], this.fillStyle); },
  };
  return { ctx, painted };
}

function frame(ctx: unknown, count: number, spacing: number, dpr: number, linear = true): Frame {
  const time = { width: 300, right: 2, last: count - 1, spacing };
  const price = { top: 4, hi: 130, span: 60, height: 90 };
  return { ctx: ctx as CanvasRenderingContext2D, dpr, from: 0, to: count - 1, spacing, time, price: linear ? price : null, top: 4, bottom: 94,
    x: i => time.width - (time.right + (time.last - i) + 0.5) * spacing, y: value => price.top + (price.hi - value) / price.span * price.height };
}

function seriesOf(type: SeriesType, data: Datum[], options: Partial<SeriesOptions> = {}): Series {
  const series = new Series({ invalidate() {}, invalidateFrom() {} } as unknown as ConstructorParameters<typeof Series>[0], type, options);
  series.setData(data);
  return series;
}

const candles = (count: number, color?: string): OhlcDatum[] => Array.from({ length: count }, () => {
  const open = between(80, 120), close = random() < 0.1 ? open : between(80, 120);
  return { time: 0, open, close, high: Math.max(open, close) + between(0, 6), low: Math.min(open, close) - between(0, 6), ...(color && { color }) };
}) as OhlcDatum[];

describe('the drawing of the series', () => {
  it('reveals only the hovered candle, including its original wick and border, without changing its data', () => {
    const data = [0, 1, 2].map(() => ({ open: 90, high: 120, low: 80, close: 110, color: '#00ff00', hoverColor: null }));
    const series = seriesOf('candlestick', data, { upColor: '#112233', wickUpColor: '#334455', borderUpColor: '#556677' });
    const { ctx, painted } = pixels();
    const f = frame(ctx, data.length, 20, 1);
    drawSeries({ ...f, hoveredBar: 1 }, series);
    const at = (index: number, price: number) => painted.get(`${Math.round(f.x(index))},${Math.round(f.y(price))}`)?.at(-1);
    assert.equal(at(0, 100), '#00ff00');
    assert.equal(at(1, 100), '#112233');
    assert.equal(at(1, 115), '#334455');
    assert.equal(at(1, 110), '#556677');
    assert.equal(at(2, 100), '#00ff00');
    drawSeries(f, series);
    assert.equal(at(1, 100), '#00ff00');
    assert.equal(series.data[1].color, '#00ff00');
  });

  it('never lays a translucent colour twice on a pixel, whatever overlaps', () => {
    for (const color of ['#ff000080', '#f008', 'rgba(1, 2, 3, 0.5)', 'rgb(1, 2, 3, 0.5)', 'rgb(1 2 3 / 50%)', 'transparent']) {
      for (const type of ['candlestick', 'hollowCandles', 'ohlc', 'hlc', 'classicHlc'] as const) for (const spacing of [0.4, 1.3, 3, 9]) {
        const { ctx, painted } = pixels();
        // One part of the candle: its body and its border are separate fills, as before.
        drawSeries(frame(ctx, 40, spacing, 1.25), seriesOf(type, candles(40, color), { bodyVisible: false, borderVisible: false, wickVisible: true }));
        assert.ok(painted.size, `${type} ${color} drew something`);
        for (const [at, layers] of painted) assert.equal(layers.length, 1, `${type} ${color} at ${spacing}: ${at}`);
      }
    }
    for (const spacing of [0.4, 1.3, 1.9, 3, 9]) for (const dpr of [1, 1.25, 2]) for (const opacity of [1, 0.5]) for (const color of ['#3366ff', '#3366ff80']) {
      const { ctx, painted } = pixels();
      drawSeries(frame(ctx, 60, spacing, dpr), seriesOf('columns', Array.from({ length: 60 }, () => ({ value: between(-20, 125) })), { color, opacity, maxColumnWidth: 40 }));
      for (const [at, layers] of painted) if (color.length === 9 || layers[0].endsWith(' faded')) assert.equal(layers.length, 1, `columns ${color} ${opacity} at ${spacing} × ${dpr}: ${at}`);
    }
  });

  it('fills opaque bars rectangle by rectangle, over the same pixels', () => {
    for (const type of ['candlestick', 'hollowCandles', 'ohlc', 'hlc', 'classicHlc'] as const) for (const spacing of [0.4, 1.3, 3, 9, 22]) for (const dpr of [1, 1.5]) {
      const data = candles(40), translucent = pixels(), opaque = pixels();
      const options = { upColor: '#00ff00', downColor: '#ff0000' };
      drawSeries(frame(opaque.ctx, 40, spacing, dpr), seriesOf(type, data, options));
      drawSeries(frame(translucent.ctx, 40, spacing, dpr), seriesOf(type, data, { upColor: '#00ff0080', downColor: '#ff000080' }));
      assert.ok(opaque.ctx.calls > 0);
      // The path of the translucent colours is the previous drawing: the same pixels end in the same colour.
      const last = (map: Map<string, string[]>) => new Map([...map].map(([at, layers]) => [at, layers.at(-1)!.slice(0, 7)]));
      assert.deepEqual(last(opaque.painted), last(translucent.painted), `${type} at ${spacing} × ${dpr}`);
    }
  });

  it('places the points of a line exactly where the scales do, with its gaps', () => {
    const data = Array.from({ length: 500 }, (_, i) => ({ value: i % 37 === 5 ? NaN : between(70, 130) }));
    for (const spacing of [1.3, 2.7183, 11.1]) for (const dpr of [1, 1.25, 1.5]) for (const linear of [true, false]) {
      const f = frame(null, 500, spacing, dpr, linear);
      const points = pointsOf(f, data, 20, 480);
      for (let i = 20; i <= 480; i++) {
        assert.ok(Object.is(points[2 * (i - 20)], f.x(i) * dpr));
        assert.ok(Object.is(points[2 * (i - 20) + 1], Number.isNaN(data[i].value) ? NaN : f.y(data[i].value) * dpr));
      }
    }
  });
});

describe('what the scales keep between frames', () => {
  it('finds the same range as a walk over the bars, after every kind of change', () => {
    for (const type of ['candlestick', 'line', 'columns'] as const) {
      const make = (count: number): Datum[] => type === 'candlestick' ? candles(count) :
        Array.from({ length: count }, () => ({ value: random() < 0.1 ? NaN : between(-50, 50) }));
      const series = seriesOf(type, make(700));
      const check = (step: string) => {
        for (let k = 0; k < 60; k++) {
          const from = Math.floor(between(-20, series.data.length)), to = Math.floor(between(from - 2, series.data.length + 20));
          let min = Infinity, max = -Infinity;
          for (const d of series.data.slice(Math.max(0, from), Math.max(0, to + 1))) {
            const [low, high] = 'close' in d ? [d.low, d.high] : [d.value, d.value];
            if (low < min) min = low;
            if (high > max) max = high;
          }
          if (type === 'columns' && min <= max) [min, max] = [Math.min(min, 0), Math.max(max, 0)];
          assert.deepEqual(series.minMax(from, to), min <= max ? { min, max } : null, `${type}, ${step}: ${from}…${to}`);
        }
      };
      check('opened');
      series.prepend(make(333)); check('older bars');
      series.setData([...make(500), ...series.data]); check('an older block, as the panel sends it');
      series.append(make(1)[0]); check('a new bar');
      series.updateLast(make(1)[0]); check('a tick');
      const corrected = series.data.slice(); corrected[200] = type === 'candlestick' ? { open: 1, high: 900, low: -900, close: 1 } as Datum : { value: 900 };
      series.setData(corrected); check('a correction');
      series.setData(make(90)); check('another asset');
    }
  });

  it('takes the same array again only when the series still holds it', () => {
    let asked = 0;
    const series = new Series({ invalidate() { asked++; }, invalidateFrom() { asked++; } } as unknown as ConstructorParameters<typeof Series>[0], 'line');
    const data = [1, 2, 3].map(value => ({ value })), values = () => series.data.map(d => (d as { value: number }).value);
    series.setData(data);
    series.setData(data);
    assert.equal(asked, 1, 'nothing new, nothing redrawn');
    for (const change of [() => series.updateLast({ value: 9 }), () => series.append({ value: 4 }), () => series.prepend([{ value: 0 }]), () => series.setData([{ value: 7 }])]) {
      change();
      assert.notDeepEqual(values(), [1, 2, 3]);
      series.setData(data);
      assert.deepEqual(values(), [1, 2, 3]);
    }
  });

  it('labels a price scale as a new one would, whatever changed since the last labels', () => {
    const scale = new PriceScale();
    scale.setHeight(400);
    scale.setAutoScale(false);
    const steps: (() => void)[] = [() => scale.restorePriceRange(90, 110), () => scale.stretch(1.7), () => scale.setHeight(251), () => scale.setMode('log'),
      () => scale.restorePriceRange(3, 900), () => { scale.options.precision = 4; }, () => { scale.options.format = 'volume'; }, () => scale.setMode('linear')];
    const seen = new Set<string>();
    for (const step of steps) {
      step();
      const labels = scale.ticks();
      (scale as unknown as { ticksCache: null }).ticksCache = null;
      assert.deepEqual(labels, scale.ticks());
      seen.add(JSON.stringify(labels));
    }
    assert.ok(seen.size >= 5, 'the steps do change the labels');
  });
});

describe('drawings outside the view', () => {
  const view: PrimitiveView = {
    left: 0, right: 800, top: 0, bottom: 400, spacing: 8, digits: 2,
    timeToX: time => time * 8, xToTime: x => x / 8, priceToY: price => 400 - price * 4, yToPrice: y => (400 - y) / 4,
    timeToIndex: time => time, indexToTime: index => index, indexToX: index => index * 8, xToIndex: x => x / 8, bar: () => null,
    formatPrice: price => price.toFixed(2),
  };
  const clicks: Partial<Record<ToolId, number>> = { horizontalLine: 1, horizontalRay: 1, verticalLine: 1, crossLine: 1, text: 1, parallelChannel: 3, fibChannel: 3, flatTopBottom: 3 };
  const make = (type: ToolId, low: number, high: number) => {
    const { style, options } = toolDefaults(type);
    if (random() < 0.2) style.extendRight = !style.extendRight;
    if (random() < 0.2) style.extendLeft = !style.extendLeft;
    if (random() < 0.3) options.extendLines = !options.extendLines;
    if (random() < 0.5) options.showPriceLabels = options.alwaysShowStats = true;
    const drawing = new Drawing({ id: type, type, style, options, text: random() < 0.5 ? 'A note longer than most of them' : '', locked: false, hidden: false,
      points: Array.from({ length: clicks[type] ?? 2 }, () => ({ time: Math.round(between(low, high)), price: between(5, 95) })) });
    drawing.selected = random() < 0.3;
    return drawing;
  };

  it('are left out only when nothing of theirs would show', () => {
    let left = 0, drawn = 0;
    for (const type of TOOL_IDS) for (let k = 0; k < 120; k++) {
      const drawing = make(type, k % 2 ? -500 : -60, k % 3 ? 160 : 700);
      let calls = 0;
      const ctx = new Proxy({} as Record<string | symbol, unknown>, { get: (target, key) => key in target ? target[key] :
        key === 'measureText' ? (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : () => { calls++; },
      set: (target, key, value) => { target[key] = value; return true; } });
      drawing.draw(ctx as unknown as CanvasRenderingContext2D, view);
      if (calls) { drawn++; continue; }
      left++;
      const shape = drawing.shape(view);
      const outside = (...xs: number[]) => Math.max(...xs) <= view.left || Math.min(...xs) >= view.right;
      for (const { a, b } of shape.strokes) assert.ok(outside(a.x, b.x), `${type}: a line at ${a.x}…${b.x}`);
      for (const { poly } of shape.fills) if (poly.length) assert.ok(outside(...poly.map(p => p.x)), `${type}: an area`);
      for (const label of shape.labels) {
        const width = Math.max(...label.lines.map(line => line.text.length)) * label.size * 0.8 + 2 * (label.padX ?? 0);
        const start = label.align === 'left' ? label.x : label.align === 'right' ? label.x - width : label.x - width / 2;
        assert.ok(outside(start, start + width), `${type}: a label at ${start}…${start + width}`);
      }
    }
    assert.ok(left > 200 && drawn > 200, `${left} left out, ${drawn} drawn`);
  });

  it('are found by the pointer exactly where their lines are', () => {
    let hits = 0;
    for (const type of TOOL_IDS) for (let k = 0; k < 40; k++) {
      const drawing = make(type, -30, 130);
      const { strokes } = drawing.shape(view);
      for (let n = 0; n < 60; n++) {
        const stroke = strokes[Math.floor(random() * strokes.length)], along = random();
        const near = stroke && n % 2 ? { x: stroke.a.x + (stroke.b.x - stroke.a.x) * along + between(-9, 9), y: stroke.a.y + (stroke.b.y - stroke.a.y) * along + between(-9, 9) } :
          { x: between(0, 800), y: between(0, 400) };
        // The tolerance of a line (HIT in drawing.ts) and half its width.
        const distances = strokes.map(s => distToSegment(near, s.a, s.b) - s.width / 2);
        const found = drawing.hitTest(near.x, near.y, view);
        if (found) { hits++; assert.ok(Math.min(...distances) <= 8, `${type}: found far from its lines`); }
        else assert.ok(!(Math.min(...distances) <= 3), `${type}: missed at ${Math.min(...distances)}`);
      }
    }
    assert.ok(hits > 1000, String(hits));
  });
});

describe('the results the panel keeps for its studies', () => {
  it('names every study that reads the daily bars', () => {
    const all = sampleDailyBars('EAGLE').slice(-300), minutes = groupIntraday(sampleMinuteBars(all), 5, 'regular').slice(-600);
    const readers: string[] = [];
    for (const { id } of TECHNICAL_STUDIES) for (const [timeframe, bars] of [['5m', minutes], ['1W', all]] as const) {
      const indicator = newIndicator(id);
      let read = false;
      const daily = new Proxy(all, { get: (target, key, receiver) => { read = true; return Reflect.get(target, key, receiver); } });
      calculateTechnical(indicator, bars, timeframe, daily, undefined, all, minutes);
      if (read) readers.push(id);
      if (read) assert.equal(dailyInput(indicator, daily), daily, `${id} reads the daily bars on ${timeframe}: list it in dailyInput`);
    }
    assert.ok(new Set(readers).size >= 1, 'the probe sees the studies that do');
  });

  it('computes again when an input is another object, and only then', () => {
    const results = new StudyResults(), bars = [1, 2], indicator = {};
    let runs = 0;
    const get = (...inputs: unknown[]) => results.get('sma', inputs, () => ++runs);
    assert.deepEqual([get(indicator, bars), get(indicator, bars), get(indicator, [1, 2]), get({}, bars), get({}, bars, 1)], [1, 1, 2, 3, 4]);
    results.keepOnly(new Set(['sma']));
    const last = [indicator, bars];
    assert.deepEqual([get(...last), get(...last)], [5, 5]);
    results.keepOnly(new Set());
    assert.equal(get(...last), 6, 'a study removed from the chart is forgotten');
  });

  it('keeps the daily bars while a filter selects the same ones', () => {
    const [a, b, c] = [{}, {}, {}], first = [a, b];
    assert.equal(sameBars(first, [a, b]), first);
    for (const other of [[a], [a, c], [c, a, b], []]) assert.equal(sameBars(first, other), other);
    assert.equal(sameBars(undefined, first), first);
  });
});
