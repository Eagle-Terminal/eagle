import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { bubbleMetrics, bubblePoints, bubbleRadius, bubbleRange, bubbleSources, defaultBubbleSource } from './bubbleChart.ts';
import type { BubbleChartSettings, BubbleMetric } from './bubbleChart.ts';
import { watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';

const fields = Object.entries(bubbleMetrics);
const ticks = [0, .25, .5, .75, 1];
const initialView = { zoom: 1, x: 0, y: 0 };
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const displayValue = (metric: BubbleMetric, value: number) => formatter.format(value) +
  (metric === 'PCT_D' || metric === 'PCT_WTD' || metric === 'DIVIDEND_YIELD' ? '%' : '');

export function BubbleChart({ data, symbol, selectSymbol, settings, onSettings }: {
  data: MarketData;
  symbol: string | null;
  selectSymbol: (symbol: string) => void;
  settings?: BubbleChartSettings;
  onSettings: (settings: BubbleChartSettings) => void;
}) {
  const sources = bubbleSources(data);
  const source = sources.find(item => item.key === settings?.source) ?? defaultBubbleSource(sources);
  const symbols = source ? watchSymbolsFor(data, source) : [];
  const defaultX = symbols.some(ticker => Number.isFinite(data.watchMetrics?.[ticker]?.RUN_RATE_50D)) ? 'RUN_RATE_50D' : 'PRICE';
  const current: BubbleChartSettings = {
    x: settings?.x ?? defaultX, y: settings?.y ?? 'PCT_D', size: settings?.size ?? null, source: source?.key ?? '',
  };
  const points = bubblePoints(data, symbols, current);

  return <div className="market-bubble-chart">
    <div className="market-tools bubble-chart-tools">
      <select aria-label="Source" value={current.source} disabled={!sources.length}
        onChange={event => onSettings({ ...current, source: event.currentTarget.value })}>
        {!sources.length && <option value="">Source</option>}
        {sources.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
      </select>
      {(['x', 'y', 'size'] as const).map(field => <select key={field}
        aria-label={field === 'size' ? 'Bubble size' : field.toUpperCase() + ' axis'}
        value={current[field] ?? ''} disabled={!source} onChange={event => {
          const value = event.currentTarget.value as BubbleMetric | '';
          if (field === 'size') onSettings({ ...current, size: value || null });
          else if (value) onSettings({ ...current, [field]: value });
        }}>
        {field === 'size' && <option value="">Size</option>}
        {fields.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>)}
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
  const left = 39;
  const bottom = height - 23;
  const plotWidth = Math.max(1, width - left - 11);
  const plotHeight = Math.max(1, bottom - 10);
  const [lowX, highX] = bubbleRange(points.map(point => point.x));
  const [lowY, highY] = bubbleRange(points.map(point => point.y));
  const [minSize, maxSize] = points.reduce(([min, max], { size }) =>
    size === null ? [min, max] : [Math.min(min, size), Math.max(max, size)], [Infinity, -Infinity]);
  const scale = (fraction: number, offset: number) => .5 + (fraction - .5) * view.zoom + offset;
  const unscale = (fraction: number, offset: number) => .5 + (fraction - .5 - offset) / view.zoom;

  function startPan(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    drag.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, view };
    event.currentTarget.setPointerCapture(event.pointerId);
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
        {ticks.map(tick => {
          const x = left + tick * plotWidth;
          const y = bottom - tick * plotHeight;
          return <g key={tick}>
            <path d={`M${x} 10V${bottom} M${left} ${y}H${left + plotWidth}`} />
            <text x={x} y={bottom + 14} textAnchor="middle">{displayValue(xMetric, lowX + unscale(tick, view.x) * (highX - lowX))}</text>
            <text x={left - 5} y={y} textAnchor="end" dominantBaseline="middle">{displayValue(yMetric, lowY + unscale(tick, view.y) * (highY - lowY))}</text>
          </g>;
        })}
      </g>
      <g clipPath={`url(#${clip})`}>
        {points.map(point => {
          const x = scale((point.x - lowX) / (highX - lowX), view.x);
          const y = scale((point.y - lowY) / (highY - lowY), view.y);
          if (x < 0 || x > 1 || y < 0 || y > 1) return null;
          return <circle key={point.symbol} role="button" aria-label={point.symbol} aria-pressed={selected === point.symbol} tabIndex={0}
            cx={left + x * plotWidth} cy={bottom - y * plotHeight} r={bubbleRadius(point.size, minSize, maxSize)}
            onClick={() => selectSymbol(point.symbol)} onKeyDown={event => activate(event, point.symbol)}>
            <title>{point.symbol + '\n' + bubbleMetrics[xMetric] + ': ' + displayValue(xMetric, point.x) + '\n' +
              bubbleMetrics[yMetric] + ': ' + displayValue(yMetric, point.y) +
              (sizeMetric && point.size !== null ? '\n' + bubbleMetrics[sizeMetric] + ': ' + displayValue(sizeMetric, point.size) : '')}</title>
          </circle>;
        })}
      </g>
    </svg>
    <div className="bubble-plot-zoom">
      <button type="button" className="market-compact-button" aria-label="Zoom in" disabled={view.zoom === 8} onClick={() => changeZoom(1.25)}>+</button>
      <button type="button" className="market-compact-button" aria-label="Zoom out" disabled={view.zoom === .5} onClick={() => changeZoom(.8)}>−</button>
      <button type="button" className="market-compact-button" aria-label="Reset view" onClick={() => setView(initialView)}>↺</button>
    </div>
  </div>;
}
