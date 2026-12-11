import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { Chart, GridMode } from './engine/index.ts';
import type { ChartSettings } from './chartSettings.ts';
import { DEFAULT_STATIC_RANGE } from './staticChart.ts';

export type ChartContext = MenuAnchor<HTMLElement> & {
  region: Extract<ReturnType<Chart['region']>, { kind: 'plot' | 'timeAxis' | 'priceAxis' | 'leftAxis' }>;
};

export function ChartContextMenu({ request, chart, settings, change, open, onClose }: {
  request: ChartContext; chart: Chart; settings: ChartSettings;
  change: (patch: (current: ChartSettings) => ChartSettings) => void;
  open: (menu: 'picker' | 'settings' | 'tree') => void; onClose: () => void;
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
  const reset = () => settings.staticMode
    ? change(current => ({ ...current, staticRange: DEFAULT_STATIC_RANGE }))
    : chart.resetView();

  return <ActionMenu anchor={anchor} point={point} label={scale ? 'Price scale menu' : region.kind === 'timeAxis' ? 'Time scale menu' : 'Chart actions'} onClose={onClose}>
    {scale ? <>
      {item(scale.autoScale ? 'Turn off auto scale' : 'Auto scale', '↕', () => {
        scale.setAutoScale(!scale.autoScale);
        chart.invalidate('all');
      })}
      <hr className="action-menu-divider" />
      {([['Linear', 'linear'], ['Logarithmic', 'log'], ['Percentage', 'percent']] as const).map(([label, mode]) =>
        item(label, mode === 'percent' ? '%' : '╱', () => {
          if (region.kind === 'priceAxis' && region.pane === chart.panes[0]) {
            change(current => ({ ...current, appearance: { ...current.appearance, scale: mode } }));
          } else {
            scale.setMode(mode);
            chart.invalidate('all');
          }
        }, scale.mode === mode))}
    </> : region.kind === 'timeAxis' ? <>
      {item(settings.staticMode ? 'Reset range' : 'Reset time scale', '↻', reset)}
      <hr className="action-menu-divider" />
      <div className="chart-context-heading">Time grid</div>
      {item('Standard', '▦', () => setGrid('grid'), gridMode === 'grid')}
      {item('Year / Month / Week', '▤', () => setGrid('periods'), gridMode === 'periods')}
      {item('No grid', '⊘', () => setGrid('none'), gridMode === 'none')}
    </> : <>
      {item(settings.staticMode ? 'Reset range' : 'Reset view', '↻', reset)}
      {item('Add indicators and drawings', '+', () => open('picker'))}
      {item('Drawings tree', '▤', () => open('tree'))}
      <hr className="action-menu-divider" />
      {item('Settings', '⚙︎', () => open('settings'))}
    </>}
  </ActionMenu>;
}
