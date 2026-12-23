import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { WidgetMenu } from './ToolbarWidgets.tsx';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';

const layoutOptions = {
  joined: { title: 'Panels', off: 'Separate panels', on: 'Joined panels' },
  verticalScroll: { title: 'Page overflow', off: 'Fit to screen', on: 'Allow vertical scrolling' },
};

export type PreferenceMenu = keyof typeof layoutOptions | 'widgets';
export type SavePreference = (key: DashboardPreference, value: boolean, scope: PreferenceScope) => void;

export function DashboardPreferenceMenu({ anchor, point, dismissOnAnchor, mode, settings, save, onClose }: MenuAnchor<HTMLElement> & {
  /** Chamado de um ponto, o menu fecha em qualquer clique fora dele. */
  dismissOnAnchor?: boolean;
  mode: PreferenceMenu;
  settings: Record<DashboardPreference, boolean>;
  save: SavePreference;
  onClose: () => void;
}) {
  const [change, setChange] = useState<{ key: DashboardPreference; value: boolean }>();
  function close() {
    onClose();
    anchor.focus({ preventScroll: true });
  }
  if (change) return <ActionMenu key="scope" anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} alignEnd label="Apply setting" onClose={onClose}>
    <div className="section-heading">Apply setting</div>
    <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => { save(change.key, change.value, 'page'); close(); }}>This page only</button>
    <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => { save(change.key, change.value, 'all'); close(); }}>All pages</button>
  </ActionMenu>;

  if (mode === 'widgets') return <WidgetMenu anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} onClose={onClose} />;

  const { title, off, on } = layoutOptions[mode];
  return <ActionMenu anchor={anchor} point={point} dismissOnAnchor={dismissOnAnchor} alignEnd label={title} onClose={onClose}>
    {[false, true].map(value => <button key={String(value)} type="button" role="menuitemradio" tabIndex={-1}
      aria-checked={settings[mode] === value} onClick={() => setChange({ key: mode, value })}>{value ? on : off}</button>)}
  </ActionMenu>;
}
