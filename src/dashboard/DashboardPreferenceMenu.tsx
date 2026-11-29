import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { DASHBOARD_WIDGETS } from './preferences.ts';
import type { DashboardPreference, PreferenceScope } from './preferences.ts';

const layoutOptions = {
  joined: { title: 'Caixas', off: 'Caixas separadas', on: 'Caixas unidas' },
  verticalScroll: { title: 'Limite da página', off: 'Limitar à tela', on: 'Permitir rolagem vertical' },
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
  function close() {
    onClose();
    anchor.focus({ preventScroll: true });
  }
  if (change) return <ActionMenu key="scope" anchor={anchor} alignEnd label="Aplicar configuração" onClose={onClose}>
    <div className="section-heading">Aplicar configuração</div>
    <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => { save(change.key, change.value, 'page'); close(); }}>Somente nesta página</button>
    <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => { save(change.key, change.value, 'all'); close(); }}>Todas as páginas</button>
  </ActionMenu>;

  if (mode === 'widgets') return <ActionMenu anchor={anchor} alignEnd label="Widgets" onClose={onClose}>
    <button type="button" role="menuitemcheckbox" aria-checked="true" disabled>Alertas</button>
    {DASHBOARD_WIDGETS.map(({ key, label }) => <button key={key} type="button" role="menuitemcheckbox" tabIndex={-1}
      aria-checked={settings[key]} onClick={() => setChange({ key, value: !settings[key] })}>{label}</button>)}
  </ActionMenu>;

  const { title, off, on } = layoutOptions[mode];
  return <ActionMenu anchor={anchor} alignEnd label={title} onClose={onClose}>
    {[false, true].map(value => <button key={String(value)} type="button" role="menuitemradio" tabIndex={-1}
      aria-checked={settings[mode] === value} onClick={() => setChange({ key: mode, value })}>{value ? on : off}</button>)}
  </ActionMenu>;
}
