import { useLayoutEffect, useReducer } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { Chart } from '../chart/engine/chart.ts';
import type { Pane } from '../chart/engine/model.ts';
import type { PineResult } from './pineRuntime.ts';
import { PineLayer } from './PineLayer.tsx';

// The chart owns all scales, pane dividers, scrolling and zoom. This layer
// projects only the drawings emitted by Pine, without intercepting gestures.
export function PineOverlay({ chart, pane, result }: { chart: Chart; pane: Pane; result: PineResult }) {
  const [, refresh] = useReducer(value => value + 1, 0);
  useLayoutEffect(() => {
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); });
    }
    // The chart has just drawn at a new size and the frame is still to be painted: the next one would be late.
    function follow() {
      cancelAnimationFrame(frame);
      frame = 0;
      flushSync(refresh);
    }
    const unsubscribe = [chart.on('layout', follow), chart.on('range', schedule),
      chart.on('view', schedule), chart.on('scale', schedule)];
    schedule();
    return () => { unsubscribe.forEach(stop => stop()); cancelAnimationFrame(frame); };
  }, [chart, pane, result]);
  if (!pane.height || !chart.plotWidth || !chart.panes.includes(pane)) return null;
  const { from, to } = chart.visibleRange();
  const first = Math.max(0, Math.floor(from) - 1);
  const count = Math.max(0, Math.ceil(to) - first + 2);
  const x = (index: number) => chart.timeScale.indexToX(index) * 600 / chart.plotWidth;
  const y = (price: number) => (pane.priceToY(price) - pane.top) * 300 / pane.height;
  const step = x(1) - x(0);
  return createPortal(<svg aria-label="Pine drawings" viewBox="0 0 600 300" preserveAspectRatio="none"
    style={{ position:'absolute', left:chart.plotLeft, top:pane.top, width:chart.plotWidth, height:pane.height,
      pointerEvents:'none', overflow:'hidden', zIndex:1 }}>
    {result.draw.background.slice(first, first + count).map((fill, i) => fill &&
      <rect key={i} x={x(first + i) - step/2} y={0} width={step} height="300" fill={fill}/>)}
    {result.fills.map((fill, k) => {
      const upper = result.series[fill.from], lower = result.series[fill.to];
      if (!upper || !lower) return null;
      const paths = new Map<string,string[]>();
      for (let i = first + 1; i < Math.min(first + count, upper.length); i++) {
        const color = fill.colors[i];
        const a = upper[i - 1], b = upper[i], c = lower[i], d = lower[i - 1];
        if (!color || a == null || b == null || c == null || d == null) continue;
        const path = paths.get(color) ?? [];
        path.push('M', String(x(i-1)), String(y(a)), 'L', String(x(i)), String(y(b)), 'V', String(y(c)),
          'L', String(x(i-1)), String(y(d)), 'Z');
        paths.set(color, path);
      }
      return <g key={k}>{Array.from(paths, ([color, path]) => <path key={color} fill={color} d={path.join(' ')}/>)}</g>;
    })}
    <PineLayer draw={result.draw} first={first} count={count} x={x} y={y}/>
  </svg>, chart.el);
}
