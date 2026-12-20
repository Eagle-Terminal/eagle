import type { Project } from '../builder/scripts.ts';
import { toggleChartFavorite, type Indicator, type TemplateSettings } from '../chart/chartSettings.ts';
import { allDashboards, type Dashboard, type Workspace } from '../workspace.ts';

function uses(settings: TemplateSettings | undefined, id: string) {
  return settings?.indicators.some(item => item.kind === 'builder' && item.builder?.id === id);
}

export function indicatorUsage(state: Workspace, id: string) {
  return allDashboards(state).filter(d => d.panels?.some(panel => uses(panel.chartSettings, id)))
    .map(d => d.id).sort();
}

// Keep instance IDs and overrides. Source changes are read by ID from My Scripts.
// Templates, closed dashboards and undo snapshots must follow renames and deletion too.
export function syncIndicator(state: Workspace, item: Project, deleting: boolean): Workspace {
  const { id, name } = item;
  function settings<T extends TemplateSettings>(input: T): T {
    if (!uses(input, id)) return input;
    const indicators = input.indicators.flatMap((indicator): Indicator[] => {
      if (indicator.kind !== 'builder' || indicator.builder?.id !== id) return [indicator];
      return deleting ? [] : [{ ...indicator, builder: { ...indicator.builder, name } }];
    });
    return { ...input, indicators };
  }
  function update(dashboard: Dashboard) {
    if (!dashboard.panels?.some(panel => uses(panel.chartSettings, id))) return dashboard;
    return { ...dashboard, panels: dashboard.panels.map(panel => panel.chartSettings && uses(panel.chartSettings, id)
      ? { ...panel, chartSettings: settings(panel.chartSettings) } : panel) };
  }
  let next = state;
  if (indicatorUsage(state, id).length) {
    next = { ...state, looseDashboards: state.looseDashboards.map(update),
      folders: state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(update) })) };
  }
  let library = state.chartLibrary;
  if (!library) return next;
  const key = 'indicator:builder:' + id;
  if (deleting && library.favorites.includes(key)) library = toggleChartFavorite(library, key);
  if (library.templates.some(t => uses(t.settings, id))) {
    library = { ...library, templates: library.templates.map(t => uses(t.settings, id)
      ? { ...t, settings: settings(t.settings) } : t) };
  }
  if (library.builderDefaults && Object.hasOwn(library.builderDefaults, id)) {
    const defaults = { ...library.builderDefaults };
    const saved = defaults[id];
    if (deleting) delete defaults[id];
    else if (saved.builder) defaults[id] = { ...saved, builder: { ...saved.builder, name } };
    library = { ...library, builderDefaults: defaults };
  }
  return library === state.chartLibrary ? next : { ...next, chartLibrary: library };
}
