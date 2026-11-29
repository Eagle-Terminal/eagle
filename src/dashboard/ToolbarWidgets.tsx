import { createContext, useContext, useId } from 'react';
import { ActionMenu, SettingsIcon } from '../ActionMenu.tsx';
import { CLOCK_ZONES, MARKETS, marketStatus } from './marketSessions.ts';
import { DEFAULT_WIDGETS, ZOOM_LEVELS } from './widgetPreferences.ts';
import type { WidgetPreferences } from './widgetPreferences.ts';

export const ToolbarWidgetContext = createContext({
  settings: DEFAULT_WIDGETS,
  save: (_changes: Partial<WidgetPreferences>) => {},
  magnified: false, toggleMagnifier: () => {},
  fullScreen: false, toggleFullScreen: () => {},
  fullScreenAvailable: false,
});

const toolbarWidgets = [
  { key: 'magnifier', label: 'Magnifier' },
  { key: 'marketStatus', label: 'Market status' },
  { key: 'fullScreen', label: 'Full screen' },
] as const;

export type WidgetSettingsMode = typeof toolbarWidgets[number]['key'] | 'clock' | 'date';

export function WidgetMenu({ anchor, onClose, clock, date, toggleLegacy, mode, openSettings }: {
  anchor: HTMLButtonElement; onClose: () => void;
  clock: boolean; date: boolean; toggleLegacy: (key: 'clock' | 'date') => void;
  mode?: WidgetSettingsMode; openSettings: (mode?: WidgetSettingsMode) => void;
}) {
  const { settings, save, fullScreen, toggleFullScreen, fullScreenAvailable } = useContext(ToolbarWidgetContext);
  const rows = [
    ...toolbarWidgets.map(({ key, label }) => ({ key, label, enabled: settings[key], toggle: () => save({ [key]: !settings[key] }) })),
    { key: 'clock', label: 'Clock', enabled: clock, toggle: () => toggleLegacy('clock') },
    { key: 'date', label: 'Date', enabled: date, toggle: () => toggleLegacy('date') },
  ] as const;

  if (mode) return <ActionMenu anchor={anchor} alignEnd dialog label={rows.find(row => row.key === mode)!.label + ' settings'} onClose={onClose}>
    <div className="widget-settings">
      {mode === 'marketStatus' && <>
        <label>Market<select value={settings.market} onChange={event => save({ market: event.target.value as WidgetPreferences['market'] })}>
          {Object.entries(MARKETS).map(([id, market]) => <option key={id} value={id}>{market.label}</option>)}
        </select></label>
        <label>Clock location<select value={settings.timeZone} onChange={event => save({ timeZone: event.target.value as WidgetPreferences['timeZone'] })}>
          {Object.entries(CLOCK_ZONES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
      </>}
      {mode === 'magnifier' && <label>Magnification<select value={settings.zoom} onChange={event => save({ zoom: Number(event.target.value) as WidgetPreferences['zoom'] })}>
        {ZOOM_LEVELS.map(level => <option key={level} value={level}>{level}×</option>)}
      </select></label>}
      {mode === 'clock' && <label>Time format<select value={String(settings.clock24)} onChange={event => save({ clock24: event.target.value === 'true' })}>
        <option value="true">24-hour</option><option value="false">12-hour</option>
      </select></label>}
      {mode === 'date' && <label>Date format<select value={String(settings.dateDayFirst)} onChange={event => save({ dateDayFirst: event.target.value === 'true' })}>
        <option value="true">Day first</option><option value="false">Month first</option>
      </select></label>}
      {mode === 'fullScreen' && <button type="button" disabled={!fullScreenAvailable} onClick={toggleFullScreen}>{fullScreen ? 'Exit full screen' : 'Enter full screen'}</button>}
      <button type="button" onClick={() => openSettings()}>Back to widgets</button>
    </div>
  </ActionMenu>;

  return <ActionMenu anchor={anchor} alignEnd label="Widgets" onClose={onClose}>
    <button type="button" role="menuitemcheckbox" aria-checked="true" disabled>Alerts</button>
    {rows.map(({ key, label, enabled, toggle }) => <div key={key} className="widget-menu-row">
      <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={enabled} onClick={toggle}>{label}</button>
      <button type="button" role="menuitem" tabIndex={-1} className="widget-menu-gear" aria-label={label + ' settings'}
        aria-haspopup="dialog" onClick={() => openSettings(key)}><SettingsIcon /></button>
    </div>)}
  </ActionMenu>;
}

export function MarketStatusWidget({ now }: { now: Date }) {
  const { settings } = useContext(ToolbarWidgetContext);
  const tooltip = useId();
  const state = marketStatus(settings.market, now);
  const market = MARKETS[settings.market];
  const timeZone = settings.timeZone === 'local' ? undefined : settings.timeZone;
  const minutes = state?.changesAt === undefined ? undefined : Math.ceil((state.changesAt - now.getTime()) / 60_000);
  const days = minutes === undefined ? 0 : Math.floor(minutes / 1440);
  const hours = minutes === undefined ? 0 : Math.floor(minutes % 1440 / 60);
  const countdown = minutes === undefined ? '' : [days ? days + 'd' : '', hours ? hours + 'h' : '', minutes % 60 + 'm'].filter(Boolean).join(' ');
  const label = state ? state.open ? 'Open' : 'Closed' : 'Schedule unavailable';

  return <div className="market-status-widget">
    <button type="button" className="topbar-tool market-status-button" data-state={state ? state.open ? 'open' : 'closed' : 'unknown'}
      aria-label={market.label + ' · ' + label} aria-describedby={tooltip}><span aria-hidden="true" /></button>
    <div className="market-status-tooltip" id={tooltip} role="tooltip">
      <strong>{market.label} · {label}</strong>
      <div>{CLOCK_ZONES[settings.timeZone]} · {now.toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: !settings.clock24 })}</div>
      <div>{countdown ? (state?.open ? 'Closes in ' : 'Opens in ') + countdown : 'Next session time unavailable'}</div>
    </div>
  </div>;
}

export function ToolbarMagnifier() {
  const { settings, magnified, toggleMagnifier } = useContext(ToolbarWidgetContext);
  return <button type="button" className="topbar-tool widget-magnifier" aria-label="Magnifier" aria-pressed={magnified}
    title={'Magnifier · ' + settings.zoom + '×'} onClick={toggleMagnifier}>
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="4.5" /><path d="m12 12 4 4M6.5 8.5h4m-2-2v4" /></svg>
  </button>;
}

export function ToolbarFullScreen() {
  const { fullScreen, toggleFullScreen, fullScreenAvailable } = useContext(ToolbarWidgetContext);
  const label = fullScreen ? 'Exit full screen' : 'Enter full screen';
  return <button type="button" className="topbar-tool widget-full-screen" aria-label={label}
    aria-pressed={fullScreen} disabled={!fullScreenAvailable} title={label} onClick={toggleFullScreen}>
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d={fullScreen ? 'M4 8h4V4m4 0v4h4m0 4h-4v4m-4 0v-4H4' : 'M4 8V4h4m4 0h4v4m0 4v4h-4m-4 0H4v-4'} /></svg>
  </button>;
}
