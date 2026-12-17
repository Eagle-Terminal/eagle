import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { historyPilot } from '../chart/historyPilot.ts';
import { bubbleMetrics, bubblePoints, bubbleRadius, bubbleRange, bubbleSourceGroups, bubbleSources, bubbleTicks, chartMetrics, chartSourceSymbols, defaultBubbleSource } from './bubbleChart.ts';
import type { BubbleChartSettings, BubbleMetric } from './bubbleChart.ts';
import type { MarketData } from './marketData.ts';
import { BubbleChartPicker } from './BubbleChartPicker.tsx';

const options = Object.entries(bubbleMetrics).map(([key, name]) => ({ key, name }));
const initialView = { zoom: 1, x: 0, y: 0 };
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const displayValue = (metric: BubbleMetric, value: number) => formatter.format(value) +
  (metric === 'PCT_D' || metric === 'PCT_WTD' || metric === 'DIVIDEND_YIELD' || metric === 'RUN_RATE_50D' ? '%' : '');

export function BubbleChart({ data, symbol, selectSymbol, settings, onSettings }: {
  data: MarketData;
  symbol: string | null;
  selectSymbol: (symbol: string) => void;
  settings?: BubbleChartSettings;
  onSettings: (settings: BubbleChartSettings) => void;
}) {
  const sources = useMemo(() => bubbleSources(data, historyPilot), [data]);
  const source = sources.find(item => item.key === settings?.source) ?? defaultBubbleSource(sources);
  const symbols = useMemo(() => chartSourceSymbols(data, source), [data, source]);
  const values = useMemo(() => chartMetrics(data, symbols), [data, symbols]);
  const fields = options.filter(({ key }) => key !== 'RS' || [settings?.x, settings?.y, settings?.size].includes(key)
    || symbols.some(ticker => Number.isFinite(values?.[ticker]?.RS)));
  const sizingFields = [{ key: '', name: 'Select' }, ...fields];
  const defaultX = symbols.some(ticker => Number.isFinite(values?.[ticker]?.RUN_RATE_50D)) ? 'RUN_RATE_50D' : 'PRICE';
  const current: BubbleChartSettings = {
    x: settings?.x ?? defaultX, y: settings?.y ?? 'PCT_D', size: settings?.size ?? null, source: source?.key ?? 'list:favorites',
  };
  const points = bubblePoints(values, symbols, current);

  return <div className="market-bubble-chart">
    <div className="market-tools bubble-chart-tools">
      <BubbleChartPicker label="Source" marker="◫" value={current.source} options={sources} groups={bubbleSourceGroups}
        onSelect={source => onSettings({ ...current, source })} />
      {(['x', 'y', 'size'] as const).map(field => <BubbleChartPicker key={field}
        label={field === 'size' ? 'Bubble size' : field.toUpperCase() + ' axis'} marker={field === 'size' ? 'Z' : field.toUpperCase()}
        value={current[field] ?? ''} options={field === 'size' ? sizingFields : fields}
        onSelect={key => {
          const value = key as BubbleMetric | '';
          if (field === 'size') onSettings({ ...current, size: value || null });
          else if (value) onSettings({ ...current, [field]: value });
        }} />)}
    </div>
    {points.length ? <BubblePlot key={JSON.stringify(current)} points={points} xMetric={current.x} yMetric={current.y}
      sizeMetric={current.size} selected={symbol} selectSymbol={selectSymbol} />
      : <p className="grid-panel-placeholder">No data for this source and metric selection.</p>}
  </div>;
}

function BubblePlot({ points, xMetric, yMetric, sizeMetric, selected, selectSymbol }: {
  points: ReturnType<typeof bubblePoints>;
  xMetric: BubbleMetric;
  yMetric: BubbleMetric;
  sizeMetric: BubbleMetric | null;
  selected: string | null;
  selectSymbol: (symbol: string) => void;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const clip = useId();
  const [dimensions, setDimensions] = useState({ width: 360, height: 220 });
  const [view, setView] = useState(initialView);
  const drag = useRef<{ id: number; clientX: number; clientY: number; view: typeof initialView } | null>(null);

  useEffect(() => {
    const element = plot.current;
    const Observer = element?.ownerDocument.defaultView?.ResizeObserver;
    if (!element || !Observer) return;
    const observer = new Observer(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setDimensions({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { width, height } = dimensions;
  const left = width >= 180 ? 54 : 39;
  const bottom = Math.max(11, height - 33);
  const plotWidth = Math.max(1, width - left - 12);
  const plotHeight = Math.max(1, bottom - 10);
  const [lowX, highX] = bubbleRange(points.map(point => point.x));
  const [lowY, highY] = bubbleRange(points.map(point => point.y));
  const [minSize, maxSize] = points.reduce(([min, max], { size }) =>
    size === null ? [min, max] : [Math.min(min, size), Math.max(max, size)], [Infinity, -Infinity]);
  const scale = (fraction: number, offset: number) => .5 + (fraction - .5) * view.zoom + offset;
  const unscale = (fraction: number, offset: number) => .5 + (fraction - .5 - offset) / view.zoom;
  const xPosition = (value: number) => left + scale((value - lowX) / (highX - lowX), view.x) * plotWidth;
  const yPosition = (value: number) => bottom - scale((value - lowY) / (highY - lowY), view.y) * plotHeight;
  const xValue = (fraction: number) => lowX + unscale(fraction, view.x) * (highX - lowX);
  const yValue = (fraction: number) => lowY + unscale(fraction, view.y) * (highY - lowY);
  const xTicks = bubbleTicks(xValue(0), xValue(1), Math.max(2, Math.floor(plotWidth / 64)));
  const yTicks = bubbleTicks(yValue(0), yValue(1), Math.max(2, Math.floor(plotHeight / 30)));
  const visible = points.map(point => ({
    ...point, cx: xPosition(point.x), cy: yPosition(point.y), radius: bubbleRadius(point.size, minSize, maxSize),
  })).filter(point => point.cx >= left && point.cx <= left + plotWidth && point.cy >= 10 && point.cy <= bottom);
  const labelBounds: { left: number; right: number; top: number; bottom: number }[] = [];
  const labels = new Map<string, number>();
  const labelCandidates = [...visible].sort((a, b) =>
    Number(b.symbol === selected) - Number(a.symbol === selected) || b.radius - a.radius);
  for (const point of labelCandidates) {
    const halfWidth = point.symbol.length * 3 + 2;
    const box = { left: point.cx - halfWidth, right: point.cx + halfWidth, top: point.cy + point.radius + 3, bottom: point.cy + point.radius + 14 };
    if (box.bottom > bottom) { box.top = point.cy - point.radius - 14; box.bottom = point.cy - point.radius - 3; }
    if (box.left < left || box.right > left + plotWidth || box.top < 10 ||
      labelBounds.some(label => label.left < box.right && box.left < label.right && label.top < box.bottom && box.top < label.bottom)) continue;
    labelBounds.push(box);
    labels.set(point.symbol, box.bottom - 2);
  }

  function startPan(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    drag.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, view };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function pan(event: PointerEvent<SVGSVGElement>) {
    const start = drag.current;
    if (!start || event.pointerId !== start.id) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setView({ ...start.view, x: start.view.x + (event.clientX - start.clientX) * width / rect.width / plotWidth,
      y: start.view.y - (event.clientY - start.clientY) * height / rect.height / plotHeight });
  }

  function endPan(event: PointerEvent<SVGSVGElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }

  function changeZoom(factor: number) {
    setView(previous => {
      const zoom = Math.max(.5, Math.min(8, previous.zoom * factor));
      const ratio = zoom / previous.zoom;
      return { zoom, x: previous.x * ratio, y: previous.y * ratio };
    });
  }

  function activate(event: KeyboardEvent<SVGCircleElement>, symbol: string) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    selectSymbol(symbol);
  }

  return <div className="bubble-plot" ref={plot}>
    <svg viewBox={`0 0 ${width} ${height}`} aria-label={`${bubbleMetrics[xMetric]} × ${bubbleMetrics[yMetric]}`}
      onPointerDown={startPan} onPointerMove={pan} onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan}>
      <defs><clipPath id={clip}><rect x={left} y="10" width={plotWidth} height={plotHeight} /></clipPath></defs>
      <g className="bubble-plot-guides" pointerEvents="none">
        {xTicks.map(tick => {
          const x = xPosition(tick);
          return <g key={tick}>
            <path d={`M${x} 10V${bottom}`} />
            <text x={x} y={bottom + 13} textAnchor="middle">{displayValue(xMetric, tick)}</text>
          </g>;
        })}
        {yTicks.map(tick => {
          const y = yPosition(tick);
          return <g key={tick}>
            <path d={`M${left} ${y}H${left + plotWidth}`} />
            <text x={left - 5} y={y} textAnchor="end" dominantBaseline="middle">{displayValue(yMetric, tick)}</text>
          </g>;
        })}
        <path className="bubble-plot-axes" d={`M${left} 10V${bottom}H${left + plotWidth}`} />
        <text className="bubble-axis-title" x={left + plotWidth / 2} y={bottom + 27} textAnchor="middle">{bubbleMetrics[xMetric]}</text>
        {width >= 180 && <text className="bubble-axis-title" x={12} y={10 + plotHeight / 2} textAnchor="middle"
          transform={`rotate(-90 12 ${10 + plotHeight / 2})`}>{bubbleMetrics[yMetric]}</text>}
      </g>
      <g clipPath={`url(#${clip})`}>
        {visible.map(point => <circle key={point.symbol} role="button" aria-label={point.symbol} aria-pressed={selected === point.symbol} tabIndex={0}
            cx={point.cx} cy={point.cy} r={point.radius}
            onClick={() => selectSymbol(point.symbol)} onKeyDown={event => activate(event, point.symbol)}>
            <title>{point.symbol + '\n' + bubbleMetrics[xMetric] + ': ' + displayValue(xMetric, point.x) + '\n' +
              bubbleMetrics[yMetric] + ': ' + displayValue(yMetric, point.y) +
              (sizeMetric && point.size !== null ? '\n' + bubbleMetrics[sizeMetric] + ': ' + displayValue(sizeMetric, point.size) : '')}</title>
          </circle>)}
        {visible.filter(point => labels.has(point.symbol)).map(point => <text key={point.symbol} className="bubble-point-label"
          data-selected={point.symbol === selected} x={point.cx} y={labels.get(point.symbol)} textAnchor="middle" aria-hidden="true">{point.symbol}</text>)}
      </g>
    </svg>
    <div className="bubble-plot-zoom">
      <button type="button" className="market-compact-button" aria-label="Zoom in" disabled={view.zoom === 8} onClick={() => changeZoom(1.25)}>+</button>
      <button type="button" className="market-compact-button" aria-label="Zoom out" disabled={view.zoom === .5} onClick={() => changeZoom(.8)}>−</button>
      <button type="button" className="market-compact-button" aria-label="Reset view" onClick={() => setView(initialView)}>↺</button>
    </div>
  </div>;
}
