import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { Chart, GridMode } from './engine/index.ts';
import type { ChartSettings } from './chartSettings.ts';
import { CHART_TOOL_SECTIONS, type PickerSection } from './ChartMenus.tsx';

const toolIcons: Record<PickerSection, string> = {
  Indicators: 'ƒ', Templates: '▦', Drawings: '✎', 'Chart Types': '▥', Timeframes: '◷', 'Drawings tree': '▤',
};

export type ChartContext = MenuAnchor<HTMLElement> & {
  region: Extract<ReturnType<Chart['region']>, { kind: 'plot' | 'timeAxis' | 'priceAxis' | 'leftAxis' }>;
};

export function ChartContextMenu({ request, chart, settings, change, open, onClose }: {
  request: ChartContext; chart: Chart; settings: ChartSettings;
  change: (patch: (current: ChartSettings) => ChartSettings) => void;
  open: (section: PickerSection | 'Settings') => void; onClose: () => void;
}) {
  const { region, anchor, point } = request;
  function item(label: string, icon: string, run: () => void, checked?: boolean) {
    return <button key={label} type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked} tabIndex={-1} onClick={() => { onClose(); run(); }}>
      <span className="chart-context-icon" aria-hidden="true">{icon}</span>{label}
    </button>;
  }
  const scale = region.kind === 'leftAxis' ? region.axis.scale : region.kind === 'priceAxis' ? region.pane.scale : undefined;
  const gridMode = settings.appearance.advanced?.gridMode ?? (settings.appearance.grid ? 'grid' : 'none');
  function setGrid(mode: GridMode) {
    change(current => ({ ...current, appearance: { ...current.appearance,
      advanced: { ...current.appearance.advanced, gridMode: mode } } }));
  }
  return <ActionMenu anchor={anchor} point={point} dismissOnAnchor label={scale ? 'Price scale menu' : region.kind === 'timeAxis' ? 'Time scale menu' : 'Chart actions'} onClose={onClose}>
    {scale ? <>
      {item(scale.autoScale ? 'Turn off auto scale' : 'Auto scale', '↕', () => {
        scale.setAutoScale(!scale.autoScale);
        chart.invalidate('all');
      })}
      <hr className="action-menu-divider" />
      {([['Linear', 'linear'], ['Logarithmic', 'log'], ['Percentage', 'percent']] as const).map(([label, mode]) =>
        item(label, mode === 'percent' ? '%' : '╱', () => {
          if (region.kind === 'priceAxis' && region.pane === chart.drawings.pane) {
            change(current => ({ ...current, appearance: { ...current.appearance, scale: mode } }));
          } else {
            scale.setMode(mode);
            chart.invalidate('all');
          }
        }, scale.mode === mode))}
    </> : region.kind === 'timeAxis' ? <>
      {!settings.staticMode && <>
        {item('Reset time scale', '↻', () => chart.resetView())}
        <hr className="action-menu-divider" />
      </>}
      <div className="chart-context-heading">Time grid</div>
      {item('Standard', '▦', () => setGrid('grid'), gridMode === 'grid')}
      {item('Year / Month / Week', '▤', () => setGrid('periods'), gridMode === 'periods')}
      {item('No grid', '⊘', () => setGrid('none'), gridMode === 'none')}
    </> : <>
      {CHART_TOOL_SECTIONS.map(section => item(section, toolIcons[section], () => open(section)))}
      <hr className="action-menu-divider" />
      {item('Settings', '⚙︎', () => open('Settings'))}
    </>}
  </ActionMenu>;
}
