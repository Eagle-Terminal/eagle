import { adrPercent, bollinger, macd, marketCycle, marketTrend, rsi, sourcePrice, stochastic, vwap, yearHighLow } from './calc/indicators.ts';
import { atr, atrMultiple } from './calc/atr.ts';
import { dmi, ichimoku, keltner, parabolicSar, rateOfChange, superTrend } from './calc/favoriteTrend.ts';
import { anchoredVwap, off52WeekHigh, sessionVolumeProfiles, upDownVolumeRatio } from './calc/favoriteVolume.ts';
import { ema, sma, wma } from './calc/ma.ts';
import { pivots, supportResistance } from './calc/pivots.ts';
import { basePivots } from './calc/basePivots.ts';
import { CANDLE_PATTERNS, candlePatterns } from './calc/candlePatterns.ts';
import { breakouts, rmvPivots } from './calc/favoriteLab.ts';
import { navigatorSignals } from './calc/navigator.ts';
import { trendTemplate } from './calc/trend.ts';
import { barsForTimeframe, demoBars } from './demoBars.ts';
import { rmv } from './calc/rmv.ts';
import { accumulation, avgDollarVolume, distribution, highVolumeLabels, pocketPivot, dryUp, udRatio, volumeColors, volumePeaks } from './calc/volume.ts';
import type { Indicator, Timeframe } from './chartSettings.ts';
import type { Bar } from './demoBars.ts';
import { technicalDefinition } from './technicalCatalog.ts';
import type { Band, LineStyle, Marker, Pane, PriceBox, PriceLine, Segment, Series, SeriesOptions, SeriesType, Table, TextLabel, ValueDatum } from './engine/index.ts';

export type StudyLine = { key: string; type: SeriesType; data: ValueDatum[]; options: Partial<SeriesOptions> };
type StudyFill = { upper: string; lower: string; color: string; colorBelow?: string };
export type StudyOutput = {
  lines: StudyLine[]; references: PriceLine[]; fills: StudyFill[]; tables: Table[]; markers: Marker[]; texts: TextLabel[]; segments: Segment[]; bands: Band[]; boxes: PriceBox[]; barColors?: (string | undefined)[];
};

export function calculateTechnical(indicator: Indicator, bars: Bar[], timeframe: Timeframe, daily = bars, extended = false): StudyOutput {
  const values = Object.fromEntries(technicalDefinition(indicator.kind)?.fields.map(field => [field.key, indicator.study?.[field.key] ?? field.initial]) ?? []);
  const n = (key: string) => Number(values[key]);
  const c = (key: string) => String(values[key]);
  const on = (key: string) => values[key] === true;
  const price = (key = 'source') => bars.map(bar => sourcePrice(bar, c(key).toLowerCase()));
  const out: StudyOutput = { lines: [], references: [], fills: [], tables: [], markers: [], texts: [], segments: [], bands: [], boxes: [] };
  const series = (key: string, data: number[], color = indicator.color, options: Partial<SeriesOptions> = {},
    type: SeriesType = 'line', colors?: string[]) => {
    out.lines.push({ key, type, data: data.map((value, i) => ({ value, color: colors?.[i] })),
      options: { color, lineWidth: indicator.width, lastValueBadge: type !== 'columns', maxColumnWidth: 5, ...options } });
  };
  const shade = (index: number, color: string) => {
    const previous = out.bands.at(-1);
    if (previous?.color === color && previous.to === index - 1) previous.to = index;
    else out.bands.push({ from: index, to: index, color });
  };
  const levels = (...prices: number[]) => prices.forEach(price => out.references.push({ price, color: '#888888', style: 'dashed' }));
  const bands = (upper: number[], mid: number[], lower: number[], midColor = indicator.color) => {
    series('upper', upper);
    series('mid', mid, midColor);
    series('lower', lower);
    if (on('fill')) out.fills.push({ upper: 'upper', lower: 'lower', color: indicator.color + '24' });
  };

  switch (indicator.kind) {
    case 'vwap':
      if (timeframe === '5m') series('main', vwap(bars));
      break;
    case 'sessionProfile':
      if (timeframe !== '5m') break;
      for (const profile of sessionVolumeProfiles(bars, n('rows'), n('area'), c('session'))) {
        const peak = profile.bins[profile.poc];
        const from = profile.from - 0.5;
        const to = profile.to + 0.5;
        const scale = (to - from) * 0.7 / (peak.up + peak.down);
        profile.bins.forEach((bin, i) => {
          const opacity = i >= profile.valueLow && i <= profile.valueHigh ? '66' : '2e';
          const split = from + bin.up * scale;
          if (bin.up) out.boxes.push({ from, to: split, low: bin.low, high: bin.high, color: c('up') + opacity });
          if (bin.down) out.boxes.push({ from: split, to: split + bin.down * scale, low: bin.low, high: bin.high, color: c('down') + opacity });
        });
        const levels = [
          { price: (peak.high + peak.low) / 2, color: c('poc') },
          { price: profile.bins[profile.valueHigh].high, color: c('value') },
          { price: profile.bins[profile.valueLow].low, color: c('value') },
        ];
        for (const level of levels) out.segments.push({ ...level, from, to, width: 1, style: 'solid', autoscale: false });
      }
      break;
    case 'wma':
      series('main', wma(price(), n('length')));
      break;
    case 'yearhl': {
      const { high, low } = yearHighLow(bars);
      series('high', high, c('high'));
      series('low', low, c('low'));
      break;
    }
    case 'rsi':
      series('main', rsi(price(), n('length')));
      levels(n('upper'), n('lower'));
      break;
    case 'macd': {
      const data = macd(price(), n('fast'), n('slow'), n('signal'));
      series('hist', data.hist, c('up'), {}, 'columns', data.hist.map(value => value >= 0 ? c('up') : c('down')));
      series('main', data.macd);
      series('signal', data.signal, c('signalColor'));
      break;
    }
    case 'bb': {
      const { upper, mid, lower } = bollinger(price(), n('length'), n('mult'));
      bands(upper, mid, lower, c('mid'));
      break;
    }
    case 'atr':
      series('main', atr(bars, n('length')));
      break;
    case 'adr':
      series('main', adrPercent(bars, n('length')), indicator.color, { includeZero: false, lastValueBadge: true }, 'columns');
      break;
    case 'stochastic': {
      const { k, d } = stochastic(bars, n('length'), n('smooth'), n('signal'));
      series('k', k);
      series('d', d, c('signalColor'), { lineStyle: 'dotted' });
      levels(n('upper'), n('lower'));
      break;
    }
    case 'guppy': {
      const source = price();
      for (const period of [3, 5, 8, 10, 12, 15, 30, 35, 40, 45, 50, 60]) {
        series(String(period), ema(source, period), c(period < 30 ? 'short' : 'long'), { lastValueBadge: on('badges') });
      }
      break;
    }
    case 'roc':
      series('main', rateOfChange(bars, n('length')));
      levels(0);
      break;
    case 'keltner': {
      const { upper, middle, lower } = keltner(bars, n('length'), n('atr'), n('mult'), c('source').toLowerCase());
      bands(upper, middle, lower);
      break;
    }
    case 'supertrend': {
      const { up, down } = superTrend(bars, n('length'), n('mult'));
      series('up', up, c('up'));
      series('down', down, c('down'));
      break;
    }
    case 'sar':
      series('main', parabolicSar(bars, n('start'), n('increment'), n('max')), indicator.color, {}, 'lineMarkers');
      break;
    case 'dmi': {
      const { plus, minus, adx } = dmi(bars, n('length'), n('smooth'));
      series('plus', plus, c('plus'));
      series('minus', minus, c('minus'));
      series('adx', adx);
      break;
    }
    case 'ichimoku': {
      const calculated = ichimoku(bars, n('conversion'), n('base'), n('span'), n('displacement'), n('lagging'));
      series('conversion', calculated.conversion);
      series('base', calculated.base, c('baseColor'));
      series('leadingA', calculated.leadingA, c('up'), { projected: true, lastValueBadge: false });
      series('leadingB', calculated.leadingB, c('down'), { projected: true, lastValueBadge: false });
      series('lagging', calculated.lagging, '#9ca3af', { lastValueBadge: false });
      if (on('fill')) out.fills.push({ upper: 'leadingA', lower: 'leadingB', color: c('up') + '35', colorBelow: c('down') + '35' });
      break;
    }
    case 'avwap': {
      const explicit = Date.parse(c('anchor')) / 1000;
      const fallback = bars[Math.max(0, bars.length - n('lookback'))]?.time;
      series('main', anchoredVwap(bars, Number.isFinite(explicit) ? explicit : fallback, c('source').toLowerCase()));
      break;
    }
    case 'offHigh':
      series('main', off52WeekHigh(bars, timeframe === '5m'));
      break;
    case 'udVolume':
      series('main', upDownVolumeRatio(bars, n('length')));
      levels(1);
      break;
    case 'evol': {
      const intraday = timeframe === '5m';
      const direction = volumeColors(bars, on('previousClose'));
      const pivot = on('pivots') ? pocketPivot(bars, n('pivotLength')) : [];
      const dry = on('dryup') ? dryUp(bars, n('average'), n('dryRatio')) : [];
      const record = on('record') && timeframe !== '5m' ? highVolumeLabels(bars, { unit: timeframe === '1D' ? 'D' : timeframe === '1W' ? 'W' : 'M', fullHistory: false }) : [];
      const dist = !intraday && (on('distribution') || on('labelDistribution')) ? distribution(bars, n('average')) : [];
      const acc = !intraday && (on('accumulation') || on('labelAccumulation')) ? accumulation(bars, n('average')) : [];
      const volume = bars.map(bar => bar.volume);
      const average = sma(volume, n('average'));
      const peaks = on('labelPeaks') ? volumePeaks(bars, n('average')) : [];
      const format = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
      series('volume', volume, c('up'), {}, 'columns', volume.map((_, i) =>
        record[i] ? c('recordColor') : pivot[i] ? c('pivot') : dry[i] ? c('dry') :
          on('distribution') && dist[i] ? c('distributionColor') : on('accumulation') && acc[i] ? c('accumulationColor') : c(direction[i])));
      if (on('averageOn')) series('average', average, c('averageColor'));
      volume.forEach((value, i) => {
        const text = [
          on('labelRecords') && record[i], peaks[i] && format.format(value),
          on('labelDistribution') && dist[i] && 'D', on('labelAccumulation') && acc[i] && 'A',
        ].filter(Boolean).join(' ');
        if (text) out.texts.push({ index: i, price: value, text, color: c('recordColor'), size: 9, align: 'center', baseline: 'bottom' });
      });
      if (on('stats')) {
        const ratio = udRatio(bars, n('udLength')).at(-1);
        const dollars = avgDollarVolume(bars, n('dollarLength')).at(-1);
        const rows = [
          ['Avg Vol', average.at(-1), ''], ['Avg $ Vol', dollars, '$'], ['U/D Vol', ratio, ''],
        ] as const;
        out.tables.push({ corner: 'top-right', rows: rows.map(([label, value, prefix]) => [
          { text: label, color: '#b8b8b8' },
          { text: value !== undefined && Number.isFinite(value) ? prefix + format.format(value) : '-', color: indicator.color },
        ]), fontSize: 10, padding: 3 });
      }
      break;
    }
    case 'atrMultiple': {
      const data = atrMultiple(bars, { atrLength: n('atr'), maLength: n('ma'), threshold: n('threshold') });
      const row = (label: string, value: number, suffix = '') => [
        { text: label, color: '#d8d8d8' },
        { text: Number.isFinite(value) ? value.toFixed(2) + suffix : '—', color: indicator.color },
      ];
      if (on('readout') && timeframe === '1D') out.tables.push({ corner: 'bottom-right', rows: [
        row('ATR% Multiple', data.multiple.at(-1) ?? NaN), row('% from MA', data.gainPct.at(-1) ?? NaN, '%'),
        row('ATR', data.atr.at(-1) ?? NaN), row('ATR %', data.atrPct.at(-1) ?? NaN, '%'),
      ], borderColor: indicator.color, fontSize: 10, padding: 4 });
      if (on('signals')) data.signal.forEach((value, index) => {
        if (value) out.markers.push({ index, position: 'above', shape: 'cross', color: indicator.color, size: 7 });
      });
      break;
    }
    case 'priceLabels': {
      const points = pivots(bars, n('length')).filter(item => on(item.kind));
      for (const point of points) {
        const color = c(point.kind + 'Color');
        if (on('dots')) out.markers.push({ index: point.index, position: point.kind === 'high' ? 'above' : 'below', shape: 'circle', color, size: 6 });
        else {
          const change = on('change') && point.changePct !== null ? ` (${point.changePct.toFixed(1)}%)` : '';
          out.texts.push({ index: point.index, price: point.price, text: point.price.toFixed(2) + change, color,
            align: 'center', fitHorizontally: true, baseline: point.kind === 'high' ? 'bottom' : 'top', size: 10 });
        }
      }
      if (on('support')) for (const line of supportResistance(bars, points, n('maxLines'))) {
        out.segments.push({ from: line.from, to: line.to ?? bars.length - 1, price: line.price,
          color: c(line.kind + 'Color'), width: 1, style: 'dashed', autoscale: false });
      }
      break;
    }
    case 'rmv':
      series('main', rmv(bars, n('length')));
      levels(n('tight'), n('volatile'));
      break;
    case 'marketTrend': {
      const bench = barsForTimeframe(demoBars(c('benchmark')), timeframe, extended);
      const type = c('type') === 'SMA' ? 'SMA' : 'EMA';
      const states = marketTrend(bench.map(bar => bar.close), n('length'), type);
      const byTime = new Map(bench.map((bar, i) => [bar.time, states[i]]));
      bars.forEach((bar, i) => {
        const state = byTime.get(bar.time);
        if (state) shade(i, c(state) + '33');
      });
      break;
    }
    case 'marketCycle': {
      if (timeframe !== '1D') break;
      const bench = demoBars(c('benchmark'));
      const counts = marketCycle(bench.map(bar => bar.close), n('length'), c('type') === 'SMA' ? 'SMA' : 'EMA');
      const byTime = new Map(bench.map((bar, i) => [bar.time, counts[i]]));
      const values = bars.map(bar => byTime.get(bar.time) ?? NaN);
      const colors = values.map(value => value > 0 ? c('up') : c('down'));
      if (on('background')) values.forEach((value, i) => { if (Number.isFinite(value)) shade(i, colors[i] + '1a'); });
      series('main', values, c('up'), {}, 'columns', colors);
      levels(0);
      break;
    }
    case 'trendTemplate': {
      if (!on('table') || timeframe !== '1D') break;
      const result = trendTemplate(daily, { rsRating: null });
      const rows = result.criteria.map(item => [{ text: item.label, color: '#b8b8b8' },
        { text: item.pass == null ? '—' : item.pass ? 'Yes' : 'No', color: item.pass ? '#86edaa' : item.pass === false ? '#ff989c' : '#b8b8b8' }]);
      out.tables.push({ corner: c('position') as Table['corner'], rows, borderColor: '#555555', fontSize: 10, padding: 4 });
      break;
    }
    case 'candlePatterns': {
      const all = candlePatterns(bars, {
        requireTrend: on('requireTrend'), extraShapes: on('extraShapes'), dojiSize: n('dojiSize'),
        trendLookback: n('trendLookback'), minTrendMove: n('minTrendMove'),
      }).flatMap((patterns, index) => patterns.filter(on).map((pattern): Marker => {
        const [text, tone] = CANDLE_PATTERNS[pattern];
        return { index, text, shape: 'circle', position: tone === 'up' ? 'below' : 'above', color: c(tone), size: 3 };
      }));
      out.markers = n('maxPatterns') > 0 ? all.slice(-n('maxPatterns')) : all;
      break;
    }
    case 'breakouts': {
      if (timeframe !== '1D') break;
      const signals = breakouts(bars, 4);
      const colorFor = (signal: number) => signal > 0 ? c('up') : c('down');
      out.markers = signals.flatMap((signal, index) => signal === 0 ? [] : [{
        index, color: colorFor(signal), position: signal > 0 ? 'below' : 'above',
        shape: signal > 0 ? 'diamond' : 'square', size: 6,
      }]);
      if (on('colorBars')) out.barColors = signals.map(signal => signal ? colorFor(signal) : undefined);
      break;
    }
    case 'navigator':
      navigatorSignals(bars).forEach((signal, index) => {
        for (const side of ['buy', 'sell'] as const) {
          const conditions = signal[side];
          const fired = c('mode') === 'Individual Signals' ? conditions.some((hit, i) => hit && on(side + (i + 1))) :
            conditions.filter(Boolean).length >= n(side + 'Count');
          if (on(side) && fired) out.markers.push({
            index, color: c(side + 'Color'), position: side === 'buy' ? 'below' : 'above',
            shape: side === 'buy' ? 'triangleUp' : 'triangleDown', size: 6,
          });
        }
      });
      break;
    case 'basePivots':
      if (timeframe === '1D') for (const pivot of basePivots(bars, {
        lookback: n('lookback'), maxPivots: n('maxPivots'), mergePercent: n('merge'),
        breakoutMode: c('mode') === 'ADR' ? 'ADR' : 'Percent', breakoutPercent: n('breakout'),
        adrLength: n('adr'), adrMultiplier: n('mult'), advancingOnly: false,
      })) {
        out.segments.push({ from: pivot.origin, to: pivot.end, price: pivot.price, color: indicator.color, width: indicator.width,
          style: c('style') as LineStyle });
        const text = [on('price') ? '$' + pivot.price.toFixed(2) : '', on('stats') ? `${pivot.duration} days · ${pivot.depth}%` : ''].filter(Boolean).join(' · ');
        if (text) out.texts.push({ index: (pivot.origin + pivot.end) / 2, price: pivot.price, text,
          color: indicator.color, size: 11, align: 'center', baseline: 'bottom' });
      }
      break;
    case 'rmvPivots':
      if (timeframe === '1D') for (const pivot of rmvPivots(bars, {
        lookback: n('lookback'), tight: n('tight'), maxPivots: n('maxPivots'), merge: n('merge'), mode: c('mode'),
        breakout: n('breakout'), adrLength: n('adr'), adrMultiplier: n('mult'),
      })) {
        out.segments.push({ from: pivot.origin, to: pivot.end, price: pivot.price, color: indicator.color, width: indicator.width,
          style: c('style') as LineStyle, autoscale: false });
        if (on('price')) out.texts.push({ index: (pivot.origin + pivot.end) / 2, price: pivot.price, text: '$' + pivot.price.toFixed(2),
          color: indicator.color, size: 11, align: 'center', baseline: 'bottom' });
      }
      break;
  }
  return out;
}

export function updateStudyLines(pane: Pane, existing: Map<string, Series>, lines: StudyLine[]) {
  const live = new Set(lines.map(line => line.key));
  for (const [key, series] of existing) {
    if (live.has(key)) continue;
    pane.removeSeries(series);
    existing.delete(key);
  }
  for (const line of lines) {
    let series = existing.get(line.key);
    if (!series) {
      series = pane.addSeries(line.type, line.options);
      existing.set(line.key, series);
    } else series.applyOptions(line.options);
    series.setData(line.data);
  }
}

export function resolveStudyFills(existing: Map<string, Series>, fills: StudyFill[]) {
  return fills.flatMap(({ upper, lower, color, colorBelow }) => {
    const higher = existing.get(upper), lesser = existing.get(lower);
    return higher && lesser ? [{ upper: higher, lower: lesser, color, colorBelow }] : [];
  });
}
