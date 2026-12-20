import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { PanelHeader } from '../dashboard/PanelHeader.tsx';
import type { PanelSize } from '../workspace.ts';
import type { WatchFlag } from '../dashboard/marketData.ts';
import type { Project } from './scripts.ts';
import type { RuntimeStatus } from './usePine.ts';
import './program-frame.css';

const ProgramFrame = lazy(() => import('./ProgramFrame.tsx'));
const IndicatorFrame = lazy(() => import('./IndicatorFrame.tsx'));
const MetricFrame = lazy(() => import('./MetricFrame.tsx'));

type Props = {
  file: Project; projects: Project[]; code: string; size: string; revision: number;
  setSize: (size: string) => void; setDimensions?: (text: string) => void;
  run?: () => void; report?: (status: RuntimeStatus) => void;
};
export function Preview({ file, projects, code, size, setSize, setDimensions, run, report, revision }: Props) {
  const panel = useRef<HTMLElement>(null);
  const [scale, setScale] = useState<PanelSize>('normal');
  const [color, setColor] = useState<WatchFlag>('yellow');
  const [custom, change] = useState<number[]>();
  const bounds = size === 'Fit' ? undefined : size === 'Custom' ? custom : size.split(' × ').map(Number);
  useLayoutEffect(() => {
    if (!setDimensions || !window.ResizeObserver) return;
    const element = panel.current!;
    const observer = new ResizeObserver(() => {
      if (element.offsetWidth) setDimensions(element.offsetWidth + ' × ' + element.offsetHeight);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [setDimensions]);
  const title = file.type === 'Panel' ? file.name : file.type === 'Metric' ? 'Screener' : 'Chart';
  const header = <PanelHeader title={title} size={scale} onSize={setScale} color={color} onColor={setColor}/>;
  const blank = !code && <div className="eb-prompt">
    {file.source.trim() ? <button onClick={run}>Run to preview</button> :
      <span>{file.type === 'Metric' ? 'Enter a formula' : file.type === 'Panel' ? 'Write or paste JSX' : 'Write or paste Pine code'} in the editor</span>}
  </div>;
  return <div className="eb-stage">
    <article className="grid-panel eb-sample" ref={panel} data-size={scale} data-type={file.type}
      style={{width: bounds?.[0] ?? '100%', height: bounds?.[1] ?? '100%'}}>
      <Suspense fallback={header}>
        {file.type === 'Panel' ? code ? <ProgramFrame key={revision} code={code} header={header} report={report}/> : header :
          file.type === 'Indicator' ? <IndicatorFrame header={header} code={code} revision={revision} projects={projects} report={report}/> :
          <MetricFrame header={header} code={code} name={file.name} projects={projects}/>}
      </Suspense>
      {blank}
      <button className="eb-grip" title="Drag to resize · Double-click to fit" aria-label="Resize preview panel"
        onDoubleClick={() => setSize('Fit')} onPointerDown={event => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
        }} onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const el = panel.current!;
          const rect = el.getBoundingClientRect();
          change([Math.max(240, Math.round((event.clientX - rect.left) * el.offsetWidth / rect.width)),
            Math.max(160, Math.round((event.clientY - rect.top) * el.offsetHeight / rect.height))]);
          setSize('Custom');
        }} onKeyDown={event => {
          if (event.key === 'Enter') setSize('Fit');
          const moves: Record<string, number[]> = { ArrowLeft: [-10,0], ArrowRight: [10,0], ArrowUp: [0,-10], ArrowDown: [0,10] };
          const move = moves[event.key];
          if (!move) return;
          event.preventDefault();
          change([Math.max(240, panel.current!.offsetWidth + move[0]), Math.max(160, panel.current!.offsetHeight + move[1])]);
          setSize('Custom');
        }}/>
    </article>
  </div>;
}
