import { useMemo, useState } from 'react';
import { colors, type IndicatorDesign, validMetric } from './model.ts';
import { formatValue, metricTitle, type Bar } from './series.ts';
import type { ChartOptions, Output } from './script.ts';
import { PineLayer } from './PineLayer.tsx';
import type { PineResult } from './pineRuntime.ts';

type Indicator = IndicatorDesign<Output> & ChartOptions;

// A cor da barra fecha o segmento anterior. Uma lacuna invalida os dois segmentos adjacentes.
function paths(values: (number | null)[], paint: (string | null)[], x: (i: number) => number,
  y: (v: number) => number, lower?: (number | null)[], bridge = false) {
  const runs: { color: string; top: string[]; bottom: string[] }[] = [];
  let previous: { top: string; bottom: string } | undefined;
  for (let i = 0; i < values.length; i++) {
    const value = values[i], base = lower?.[i], color = paint[i];
    if (bridge && value == null && color) continue;
    if (value == null || !color || (lower && base == null)) {
      previous = undefined;
      continue;
    }
    const point = { top: x(i) + ',' + y(value), bottom: base == null ? '' : x(i) + ',' + y(base) };
    if (previous) {
      let run = runs.at(-1);
      if (run?.color !== color || run.top.at(-1) !== previous.top) {
        run = { color, top: [previous.top], bottom: [previous.bottom] };
        runs.push(run);
      }
      run.top.push(point.top);
      run.bottom.push(point.bottom);
    }
    previous = point;
  }
  return runs.map(run => ({
    color: run.color, d: 'M' + run.top.join(' ') + (lower ? ' L' + run.bottom.reverse().join(' ') + ' Z' : ''),
  }));
}

export function SeriesChart({ design, color, days, result, history }: { design: Indicator; color: string; days: number;
  result: PineResult; history: readonly Bar[] }) {
  const { style } = design;
  const [hover, setHover] = useState<number>();
  const allPlots = useMemo(() => {
    return (design.plots ?? [{ metric: design.metric }]).map((plot, i) => {
      const base = result.colors[i] ?? plot.color ?? (i ? colors[i % colors.length] : color);
      const raw = (result.series[i] ?? []).slice(-days);
      const dynamic = result.plotColors[i]?.slice(-days);
      const paint = raw.map((_, j) => dynamic?.[j] === undefined ? base : dynamic[j]);
      return { ...plot, style: plot.style ?? style, raw, paint, values: raw.map((value, j) => paint[j] ? value : null) };
    });
  }, [design, days, color, style, result]);
  const plots = allPlots.filter(plot => !plot.hidden);
  const primary = plots[0];
  const series = primary?.values ?? [];
  const metric = primary?.metric ?? design.metric;
  if (metric.method !== 'formula' && !validMetric(metric)) return <p>Indique um período válido para visualizar.</p>;
  if (!history.length) return <p className="series-empty" role="status">No market data available.</p>;
  const bars = history.slice(-days);
  const candles = design.overlay ?? (style === 'line' && metric.method !== 'formula' && metric.method !== 'change' && metric.source !== 'volume');
  const values = series.filter((v): v is number => v !== null);
  const allValues = plots.flatMap(plot => plot.values.filter((v): v is number => v !== null));
  const first = history.length - bars.length;
  const range = result?.draw.markers?.filter(m => m.index >= first && m.index < first + bars.length).map(m => m.price) ?? [];
  if (candles) range.push(...bars.flatMap(bar => [bar.low, bar.high]));
  if (!range.length && !allValues.length) {
    for (const { from, to, colors } of result?.fills ?? []) {
      const upper = allPlots[from], lower = allPlots[to];
      for (let i = 0; i < days; i++) {
        const a = upper?.raw[i], b = lower?.raw[i];
        if (colors[first + i] && a != null && b != null) range.push(a, b);
      }
    }
  }
  if (!allValues.length && !range.length) return <p className="series-empty">Sem valores neste intervalo. Confira os períodos e possíveis divisões por zero.</p>;
  if (plots.some(plot => plot.style === 'bars' || plot.style === 'area')) range.push(0);
  const high = Math.max(...allValues, ...range);
  const low = Math.min(...allValues, ...range);
  const pad = (high - low || Math.abs(high) || 1) * .08 || 1;
  const top = high + pad;
  const bottom = low - pad;
  const y = (v: number) => 300 * (top - v) / (top - bottom);
  const step = 600 / days;
  const x = (i: number) => step * (i + .5);
  const selected = Math.min(hover ?? days - 1, days - 1);
  const value = series[selected];
  const base = y(0);
  const fmt = (v: number | null) => formatValue(v, metric);
  const ticks = [0, 1, 2, 3, 4];
  return <>
    {primary && <div className="series-info">
      <strong style={{ color: primary.paint[selected] ?? '#aaa' }}>{fmt(value)}</strong>
      <span title={metricTitle(metric)}>{primary.title ?? metricTitle(metric)}</span><time>{bars[selected].date}</time>
    </div>}
    {plots.length > 1 && <div className="plot-legend">{plots.slice(1).map((plot, i) =>
      <span key={i} style={{ color: plot.paint[selected] ?? '#aaa' }}>{plot.title ?? metricTitle(plot.metric)} · {formatValue(plot.values[selected], plot.metric)}</span>
    )}</div>}
    <div className="series-plot">
      {ticks.map(i => <div key={i} style={{ top: i * 25 + '%' }} className="series-grid">
        <span>{fmt(top - (top - bottom) * i / 4)}</span>
      </div>)}
      <svg viewBox="0 0 600 300" preserveAspectRatio="none" role="img" aria-label={primary ? metricTitle(metric) : 'Gráfico do indicador'}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.floor((event.clientX - box.left) * days / box.width)));
        }} onPointerLeave={() => setHover(undefined)}>
        {bars.map((_, i) => {
          const fill = result?.draw.background[first + i];
          return fill && <rect key={i} x={step * i} y={0} width={step} height={300} fill={fill} />;
        })}
        {result?.fills?.map(({ from, to, colors }, index) => {
          const upper = allPlots[from], lower = allPlots[to];
          if (!upper || !lower) return null;
          return <g key={index}>{paths(upper.raw, colors.slice(-days), x, y, lower.raw).map(({ color, d }, j) =>
            <path key={j} d={d} fill={color} />)}</g>;
        })}
        {candles && bars.map(({ open, close, high, low }, i) => <g key={i} opacity=".7" color={close >= open ? '#3abc9e' : '#dc656d'}>
          <line x1={x(i)} x2={x(i)} y1={y(high)} y2={y(low)} stroke="currentColor" vectorEffect="non-scaling-stroke" />
          <rect x={x(i) - step * .32} width={step * .64} y={y(Math.max(open, close))}
            height={Math.max(1, Math.abs(y(open) - y(close)))} fill="currentColor" />
        </g>)}
        {plots.map((plot, index) => <g key={index}>
          {plot.style === 'area' && paths(plot.values, plot.paint, x, y, plot.values.map(() => 0)).map(({ color, d }, j) =>
            <path key={j} d={d} fill={color} />)}
          {plot.style === 'circles' ? plot.values.map((v, i) => v == null ? null :
            <circle key={i} cx={x(i)} cy={y(v)} r={(plot.width ?? 1) * 1.6} fill={plot.paint[i] ?? 'none'} />)
            : plot.style !== 'bars' ? paths(plot.values, plot.paint, x, y, undefined, !plot.breakGaps).map(({ color, d }, j) =>
            <path key={j} stroke={color} fill="none" strokeWidth={plot.width ?? 2} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
              strokeDasharray={plot.lineStyle === 'dotted' ? '1 4' : plot.lineStyle === 'dashed' ? '6 4' : undefined} d={d} />)
            : plot.values.map((v, i) => v == null ? null : <rect key={i} x={x(i) - step * .35} y={Math.min(y(v), base)}
              width={step * .7} height={Math.max(1, Math.abs(y(v) - base))} fill={plot.paint[i] ?? 'none'} opacity={v < 0 ? .55 : 1} />)}
        </g>)}
        {result && <PineLayer draw={result.draw} first={first} count={days} x={i => x(i - first)} y={y} />}
        {hover !== undefined && <line x1={x(selected)} x2={x(selected)} y1="0" y2="300" stroke="#aaa" strokeDasharray="4 4" />}
      </svg>
      {plots.map((plot, i) => {
        const point = plot.values[selected];
        return point != null && <i key={i} style={{ left: x(selected) / 6 + '%', top: y(point) / 3 + '%', background: plot.paint[selected] ?? 'transparent' }} />;
      })}
      <div className="series-dates">{ticks.map(i => <span key={i}>{bars[Math.round((days - 1) * i / 4)].date}</span>)}</div>
    </div>
    {primary && <div className="series-stats">
      <span>Mínima <b>{fmt(values.length ? Math.min(...values) : null)}</b></span>
      <span>Máxima <b>{fmt(values.length ? Math.max(...values) : null)}</b></span>
      <span>Último <b>{fmt(series.at(-1)!)}</b></span>
    </div>}
  </>;
}
