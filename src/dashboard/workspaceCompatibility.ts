import type { Indicator, TemplateSettings } from '../chart/chartSettings.ts';
import type { Dashboard, Workspace } from '../workspace.ts';
import { marketView } from './accountMarket.ts';

// Keep the v4 workspace readable by the pre-Builder release. Put only fields
// that its validator rejects alongside the owning object, in the same write.
// Deleting a chart or template on that release also deletes its extension.
type StoredSettings = TemplateSettings & { builderIndicators?: { index: number; indicator: Indicator }[] };

function storeSettings<T extends TemplateSettings>(settings: T): T {
  if (!settings.indicators.some(item => item.kind === 'builder')) return settings;
  const builderIndicators: NonNullable<StoredSettings['builderIndicators']> = [];
  const indicators = settings.indicators.filter((indicator, index) => {
    if (indicator.kind !== 'builder') return true;
    builderIndicators.push({ index, indicator });
    return false;
  });
  return { ...settings, indicators, builderIndicators };
}

export function serializeWorkspace(state: Workspace) {
  function storeDashboard(dashboard: Dashboard) {
    const marketData = state.accountMarket && dashboard.marketData ? marketView(dashboard.marketData) : dashboard.marketData;
    const panels = dashboard.panels?.map(panel => {
      if (panel.chartSettings) return { ...panel, chartSettings: storeSettings(panel.chartSettings) };
      if (state.accountMarket && panel.watchlist) return { ...panel, watchlist: marketView(panel.watchlist) };
      return panel;
    });
    return { ...dashboard, marketData, panels };
  }
  return JSON.stringify({
    ...state,
    folders: state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(storeDashboard) })),
    looseDashboards: state.looseDashboards.map(storeDashboard),
    chartLibrary: state.chartLibrary && { ...state.chartLibrary, templates: state.chartLibrary.templates.map(template =>
      ({ ...template, settings: storeSettings(template.settings) })) },
    catalogApps: state.catalogApps?.map(app => {
      if (app.engine !== 'jsx' || !app.source || app.source.length <= 10_000) return app;
      const { source, ...rest } = app;
      return { ...rest, builderSource: source };
    }),
  });
}

// Operate on fresh JSON only. The normal workspace validators still verify
// every restored indicator, its id, the engine and the full source length.
export function restoreBuilderFields(state: Workspace) {
  function restore(settings?: StoredSettings) {
    if (!settings || settings.builderIndicators === undefined) return;
    if (!Array.isArray(settings.builderIndicators) || !Array.isArray(settings.indicators)) throw new Error('Invalid chart data');
    let previous = -1;
    for (const { index, indicator } of settings.builderIndicators) {
      if (!Number.isSafeInteger(index) || index <= previous || indicator.kind !== 'builder') throw new Error('Invalid Builder indicator');
      previous = index;
      // The older app may have removed some native indicators.
      settings.indicators.splice(Math.min(index, settings.indicators.length), 0, indicator);
    }
    delete settings.builderIndicators;
  }
  function restoreDashboard(dashboard: Dashboard) {
    dashboard.panels?.forEach(panel => restore(panel.chartSettings));
  }
  state.looseDashboards.forEach(restoreDashboard);
  state.folders.forEach(folder => folder.dashboards.forEach(restoreDashboard));
  state.chartLibrary?.templates.forEach(template => restore(template.settings));
  state.catalogApps?.forEach(app => {
    if (!('builderSource' in app)) return;
    if (app.engine !== 'jsx' || app.source !== undefined || typeof app.builderSource !== 'string') throw new Error('Invalid panel source');
    app.source = app.builderSource;
    delete app.builderSource;
  });
}
