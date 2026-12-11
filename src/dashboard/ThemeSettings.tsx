import { useState } from 'react';
import { dashboardScales, themes } from '../appearance.ts';
import type { Appearance, Theme } from '../appearance.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { LocatedDashboard } from '../workspace.ts';

const themeNames: Record<Theme, string> = { dark: 'Black', light: 'White', 'golden-hour': 'Golden Hour' };
const sizeNames = ['Small', 'Normal', 'Large'];

export function ThemeSettings({ appearance, dashboardId, dashboards, apply }: {
  appearance: Appearance; dashboardId: string; dashboards: LocatedDashboard[]; apply: ApplyAction;
}) {
  const [selectedIds, setSelectedIds] = useState([dashboardId]);
  const selected = dashboards.filter(item => selectedIds.includes(item.id));
  const savedTheme = selected[0]?.theme ?? '';
  const theme = selected.every(item => (item.theme ?? '') === savedTheme) ? savedTheme : 'mixed';

  return <div className="apps-theme-settings">
    <label>Dashboard theme<select value={appearance.theme} onChange={event => {
      void apply({ type: 'update-appearance', changes: { theme: event.target.value as Theme } });
    }}>
      {themes.map(option => <option key={option} value={option}>{themeNames[option]}</option>)}
    </select></label>
    <label>Size<select value={appearance.scale} onChange={event => {
      void apply({ type: 'update-appearance', changes: { scale: Number(event.target.value) as Appearance['scale'] } });
    }}>
      {dashboardScales.map((scale, index) => <option key={scale} value={scale}>{sizeNames[index]} ({scale * 100}%)</option>)}
    </select></label>
    <label>App sounds<select value={appearance.appSounds === false ? 'off' : 'on'} onChange={event => {
      void apply({ type: 'update-appearance', changes: { appSounds: event.target.value === 'on' } });
    }}>
      <option value="on">On</option><option value="off">Off</option>
    </select></label>
    <fieldset className="theme-pages">
      <legend>Theme by page</legend>
      <div className="theme-pages-list" role="group" aria-label="Pages">
        {dashboards.map(item => <label key={item.id}>
          <input type="checkbox" checked={selectedIds.includes(item.id)} onChange={event => {
            const checked = event.target.checked;
            setSelectedIds(current => checked ? [...current, item.id] : current.filter(id => id !== item.id));
          }} />
          <span>{item.name}{item.folderName && item.folderName !== item.name ? ' · ' + item.folderName : ''}</span>
          <small>{item.theme ? themeNames[item.theme] : 'Default'}</small>
        </label>)}
      </div>
      <label>Page theme<select value={theme} disabled={!selected.length} onChange={event => {
        void apply({ type: 'set-dashboard-themes', ids: selected.map(item => item.id),
          theme: (event.target.value || undefined) as Theme | undefined });
      }}>
        <option value="mixed" disabled>Choose a theme</option>
        <option value="">Use default ({themeNames[appearance.theme]})</option>
        {themes.map(option => <option key={option} value={option}>{themeNames[option]}</option>)}
      </select></label>
    </fieldset>
  </div>;
}
