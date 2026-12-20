import { useLayoutEffect, useRef, useState } from 'react';

export function Splitter({ value, change, label = 'Resize editor and preview', reset = 47, min = 26, max = 74 }: {
  value: number; change: (ratio: number) => void; label?: string; reset?: number; min?: number; max?: number;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const ref = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const parent = ref.current!.parentElement!;
    if (!window.ResizeObserver) return;
    const watch = new ResizeObserver(() => setStacked(getComputedStyle(parent).flexDirection === 'column'));
    watch.observe(parent);
    return () => watch.disconnect();
  }, []);
  return <div ref={ref} className="eb-splitter" role="separator" aria-label={label} tabIndex={0}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-orientation={stacked ? 'horizontal' : 'vertical'}
    title="Drag to resize · Double-click to reset" onDoubleClick={() => change(reset)}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const bounds = event.currentTarget.parentElement!.getBoundingClientRect();
      const ratio = stacked ? (event.clientY - bounds.top) / bounds.height : (event.clientX - bounds.left) / bounds.width;
      change(clamp(Math.round(ratio * 100)));
    }}
    onKeyDown={event => {
      const shifts: Record<string, number> = { ArrowLeft: -2, ArrowRight: 2, ArrowUp: -2, ArrowDown: 2, Home: -100, End: 100 };
      if (event.key in shifts || event.key === 'Enter') {
        event.preventDefault();
        change(event.key === 'Enter' ? reset : clamp(value + shifts[event.key]));
      }
    }}><span/></div>;
}
