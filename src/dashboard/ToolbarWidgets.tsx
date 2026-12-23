import type { MagnifierPoint } from './MagnifierLens.tsx';
import { createContext, useContext, useId, useState } from 'react';
import { ActionMenu, MoreActionsButton, SettingsIcon, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { CLOCK_ZONES, MARKETS, marketStatus } from './marketSessions.ts';
import { useMarketStatusSound } from './useMarketStatusSound.ts';
import { DEFAULT_WIDGETS, ZOOM_LEVELS } from './widgetPreferences.ts';
import type { WidgetPreferences } from './widgetPreferences.ts';

export const ToolbarWidgetContext = createContext({
  settings: DEFAULT_WIDGETS,
  save: (_changes: Partial<WidgetPreferences>) => {},
  magnified: false, toggleMagnifier: (_origin: MagnifierPoint) => {},
  fullScreen: false, toggleFullScreen: () => {},
  fullScreenAvailable: false,
});

const toolbarWidgets = [
  { key: 'magnifier', label: 'Magnifier' },
  { key: 'marketStatus', label: 'Market status' },
  { key: 'fullScreen', label: 'Full screen' },
] as const;

export type ToolbarWidget = typeof toolbarWidgets[number]['key'];
export type OpenWidgetMenu = (widget: ToolbarWidget, anchor: MenuAnchor) => void;

export function WidgetMenu({ anchor, point, dismissOnAnchor, onClose }: MenuAnchor<HTMLElement> & { dismissOnAnchor?: boolean; onClose: () => void }) {
  const { settings, save } = useContext(ToolbarWidgetContext);
  const [actions, setActions] = useState<ToolbarWidget>();
  if (actions) return <WidgetActions widget={actions} anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} onClose={onClose} onBack={() => setActions(undefined)} />;

  return <ActionMenu anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} alignEnd label="Widgets" onClose={onClose}>
    <button type="button" role="menuitemcheckbox" aria-checked="true" disabled>Alerts</button>
    {toolbarWidgets.map(({ key, label }) => <div key={key} className="widget-menu-row">
      <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={settings[key]}
        onClick={() => { if (!settings[key]) save({ [key]: true }); }}
        {...contextMenuHandlers(() => setActions(key))}>{label}</button>
      <MoreActionsButton label={'Options for ' + label} expanded={false} onClick={() => setActions(key)} />
    </div>)}
  </ActionMenu>;
}

export function WidgetActions({ widget, anchor, point, dismissOnAnchor, onClose, onBack }: MenuAnchor<HTMLElement> & {
  widget: ToolbarWidget; dismissOnAnchor?: boolean; onClose: () => void; onBack?: () => void;
}) {
  const [mode, setMode] = useState<ToolbarWidget>();
  const { settings, save, fullScreen, toggleFullScreen, fullScreenAvailable } = useContext(ToolbarWidgetContext);
  const label = toolbarWidgets.find(item => item.key === widget)!.label;

  if (mode) return <ActionMenu anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} alignEnd dialog label={label + ' settings'} onClose={onClose}>
    <div className="widget-settings">
      {mode === 'marketStatus' && <>
        <label>Market<select value={settings.market} onChange={event => save({ market: event.target.value as WidgetPreferences['market'] })}>
          {Object.entries(MARKETS).map(([id, market]) => <option key={id} value={id}>{market.label}</option>)}
        </select></label>
        <label>Clock location<select value={settings.timeZone} onChange={event => save({ timeZone: event.target.value as WidgetPreferences['timeZone'] })}>
          {Object.entries(CLOCK_ZONES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label className="market-sound-toggle"><input type="checkbox" checked={settings.marketSound !== false}
          onChange={event => save({ marketSound: event.target.checked })} />Opening and closing sound</label>
      </>}
      {mode === 'magnifier' && <><label>Magnification<select value={settings.zoom} onChange={event => save({ zoom: Number(event.target.value) as WidgetPreferences['zoom'] })}>
        {ZOOM_LEVELS.map(level => <option key={level} value={level}>{level}×</option>)}
      </select></label>
        <label>Lens size<select value={settings.lensSize ?? 156} onChange={event => save({ lensSize: Number(event.target.value) as WidgetPreferences['lensSize'] })}>
          <option value="156">Standard</option><option value="200">Large</option><option value="240">Extra large</option>
        </select></label></>}
      {mode === 'fullScreen' && <button type="button" disabled={!fullScreenAvailable} onClick={toggleFullScreen}>{fullScreen ? 'Exit full screen' : 'Enter full screen'}</button>}
      <button type="button" onClick={onBack ?? (() => setMode(undefined))}>{onBack ? 'Back to widgets' : 'Back to actions'}</button>
    </div>
  </ActionMenu>;

  return <ActionMenu anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} alignEnd label={label + ' actions'} onClose={onClose}>
    {onBack && <button type="button" role="menuitem" tabIndex={-1} onClick={onBack}>Back to widgets</button>}
    <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="dialog" onClick={() => setMode(widget)}>
      <SettingsIcon />Settings
    </button>
    {settings[widget] && <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
      save({ [widget]: false });
      (onBack ?? onClose)();
    }}>Remove</button>}
  </ActionMenu>;
}

export function MarketStatusWidget({ now, openMenu }: { now: Date; openMenu: OpenWidgetMenu }) {
  const { settings } = useContext(ToolbarWidgetContext);
  const tooltip = useId();
  const state = marketStatus(settings.market, now);
  useMarketStatusSound(settings.market, state?.open, settings.marketSound !== false);
  const market = MARKETS[settings.market];
  const timeZone = settings.timeZone === 'local' ? undefined : settings.timeZone;
  const minutes = state?.changesAt === undefined ? undefined : Math.ceil((state.changesAt - now.getTime()) / 60_000);
  const days = minutes === undefined ? 0 : Math.floor(minutes / 1440);
  const hours = minutes === undefined ? 0 : Math.floor(minutes % 1440 / 60);
  const countdown = minutes === undefined ? '' : [days ? days + 'd' : '', hours ? hours + 'h' : '', minutes % 60 + 'm'].filter(Boolean).join(' ');
  const label = state ? state.open ? 'Open' : 'Closed' : 'Schedule unavailable';

  return <div className="market-status-widget">
    <button type="button" className="topbar-tool market-status-button" data-state={state ? state.open ? 'open' : 'closed' : 'unknown'}
      aria-label={market.label + ' · ' + label} aria-describedby={tooltip}
      {...contextMenuHandlers(anchor => openMenu('marketStatus', anchor))}><span aria-hidden="true" /></button>
    <div className="market-status-tooltip" id={tooltip} role="tooltip">
      <div>{CLOCK_ZONES[settings.timeZone]} · {now.toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</div>
      <div>{countdown ? (state?.open ? 'Closes in ' : 'Opens in ') + countdown : 'Next session time unavailable'}</div>
    </div>
  </div>;
}

export function ToolbarMagnifier({ openMenu }: { openMenu: OpenWidgetMenu }) {
  const { settings, magnified, toggleMagnifier } = useContext(ToolbarWidgetContext);
  return <button type="button" className="topbar-tool widget-magnifier" aria-label="Magnifier" aria-pressed={magnified}
    title={'Magnifier · ' + settings.zoom + '×'} onClick={event => {
      const bounds = event.currentTarget.getBoundingClientRect();
      toggleMagnifier(event.detail ? { x: event.clientX, y: event.clientY } :
        { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
    }}
    {...contextMenuHandlers(anchor => openMenu('magnifier', anchor))}>
    <svg viewBox="2.5 2.5 15 15" width="21" height="21" aria-hidden="true"><circle cx="8.5" cy="8.5" r="4.5" /><path d="m12 12 4 4M6.5 8.5h4m-2-2v4" /></svg>
  </button>;
}

export function ToolbarFullScreen({ openMenu }: { openMenu: OpenWidgetMenu }) {
  const { fullScreen, toggleFullScreen, fullScreenAvailable } = useContext(ToolbarWidgetContext);
  const label = fullScreen ? 'Exit full screen' : 'Enter full screen';
  return <button type="button" className="topbar-tool widget-full-screen" aria-label={label}
    aria-pressed={fullScreen} aria-disabled={!fullScreenAvailable || undefined} title={label} onClick={toggleFullScreen}
    {...contextMenuHandlers(anchor => openMenu('fullScreen', anchor))}>
    <svg viewBox="2.5 2.5 15 15" width="21" height="21" aria-hidden="true"><path d={fullScreen ? 'M4 8h4V4m4 0v4h4m0 4h-4v4m-4 0v-4H4' : 'M4 8V4h4m4 0h4v4m0 4v4h-4m-4 0H4v-4'} /></svg>
  </button>;
}
