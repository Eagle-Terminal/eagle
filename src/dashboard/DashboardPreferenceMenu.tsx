import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { WidgetMenu } from './ToolbarWidgets.tsx';
import type { WidgetSettingsMode } from './ToolbarWidgets.tsx';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';

const layoutOptions = {
  joined: { title: 'Panels', off: 'Separate panels', on: 'Joined panels' },
  verticalScroll: { title: 'Page overflow', off: 'Fit to screen', on: 'Allow vertical scrolling' },
};

export type PreferenceMenu = keyof typeof layoutOptions | 'widgets';
export type SavePreference = (key: DashboardPreference, value: boolean, scope: PreferenceScope) => void;

export function DashboardPreferenceMenu({ anchor, mode, settings, save, onClose }: {
  anchor: HTMLButtonElement;
  mode: PreferenceMenu;
  settings: Record<DashboardPreference, boolean>;
  save: SavePreference;
  onClose: () => void;
}) {
  const [change, setChange] = useState<{ key: DashboardPreference; value: boolean }>();
  const [widgetMode, setWidgetMode] = useState<WidgetSettingsMode>();
  function close() {
    onClose();
    anchor.focus({ preventScroll: true });
  }
  if (change) return <ActionMenu key="scope" anchor={anchor} alignEnd label="Apply setting" onClose={onClose}>
    <div className="section-heading">Apply setting</div>
    <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => { save(change.key, change.value, 'page'); close(); }}>This page only</button>
    <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => { save(change.key, change.value, 'all'); close(); }}>All pages</button>
  </ActionMenu>;

  if (mode === 'widgets') return <WidgetMenu anchor={anchor} onClose={onClose} clock={settings.clock} date={settings.date}
    toggleLegacy={key => setChange({ key, value: !settings[key] })} mode={widgetMode} openSettings={setWidgetMode} />;

  const { title, off, on } = layoutOptions[mode];
  return <ActionMenu anchor={anchor} alignEnd label={title} onClose={onClose}>
    {[false, true].map(value => <button key={String(value)} type="button" role="menuitemradio" tabIndex={-1}
      aria-checked={settings[mode] === value} onClick={() => setChange({ key: mode, value })}>{value ? on : off}</button>)}
  </ActionMenu>;
}
