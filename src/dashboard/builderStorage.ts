import { readProjects, type Project } from '../builder/scripts.ts';
import { readLibraryInstallations } from '../builder/library/libraryStore.ts';
import { allDashboards, workspaceReducer, MAX_NAME_LENGTH, type Workspace } from '../workspace.ts';
import { MAX_PANEL_SOURCE } from './catalog.ts';
import { ownsMetric, prepareMetricChange } from './builderMetrics.ts';
import { indicatorUsage, syncIndicator } from './builderStudies.ts';
import type { validateSave } from '../builder/validateSave.ts';

export function projectUsage(state: Workspace, item: Project) {
  if (item.type === 'Indicator') return indicatorUsage(state, item.id);
  return allDashboards(state).filter(dashboard => item.type === 'Panel'
    ? dashboard.panels?.some(panel => panel.kind === 'custom:' + item.id)
    : ownsMetric(dashboard, item)).map(dashboard => dashboard.id).sort();
}

type SaveCheck = Awaited<ReturnType<typeof validateSave>>;

export function syncPanel(state: Workspace, previous: Project | undefined, item: Project, deleting: boolean, activate: boolean) {
  const kind = 'custom:' + item.id;
  const entry = state.catalogApps?.find(app => app.kind === kind);
  if (entry && (!previous || entry.source !== previous.source || entry.name !== previous.name)) {
    throw new Error('This app has changed. Check Add Apps before continuing.');
  }
  if (deleting) return entry ? workspaceReducer(state, { type: 'delete-catalog-app', kind }) : state;
  // Renaming a text-only legacy panel must never turn it into executable code.
  // Likewise, a metadata edit cannot reinstall an app removed through Add Apps.
  if (!entry && previous && !activate) return state;
  const engine = activate ? 'jsx' as const : entry?.engine;
  if (engine && !item.source.trim()) throw new Error('Add panel code before saving to Apps.');
  if (item.source.length > MAX_PANEL_SOURCE) throw new Error('Panel scripts support up to 100,000 characters.');
  const app = { kind, name: item.name, section: item.section, source: item.source, engine };
  const saved = workspaceReducer(state, { type: entry ? 'edit-catalog-app' : 'create-catalog-app', app });
  if (saved === state) throw new Error('This panel could not be saved. Check its name.');
  // A prior drag in Add Apps can override the stored section. Respect an explicit move here.
  if (saved.catalogPreferences?.sections?.[kind]) {
    const sections = { ...saved.catalogPreferences.sections };
    delete sections[kind];
    return { ...saved, catalogPreferences: { ...saved.catalogPreferences, sections } };
  }
  return saved;
}

// Called inside the workspace lock. Merge only the edited project, keeping changes
// from other tabs and rejecting obsolete snapshots of this particular script.
export function prepareProjectChange(state: Workspace, previous: Project | undefined, item: Project, removeFrom?: string[], checked?: SaveCheck) {
  let projects: Project[];
  try { projects = readProjects(); }
  catch { throw new Error('Cannot read saved scripts. Copy your code before leaving this page.'); }
  const matches = projects.filter(project => project.id === item.id);
  if (matches.length > 1 || JSON.stringify(matches[0]) !== JSON.stringify(previous) ||
    previous && previous.type !== item.type || removeFrom && !previous) {
    throw new Error('This script has changed in another tab. Copy your edits before reloading.');
  }
  const rest = projects.filter(project => project.id !== item.id);
  const activate = checked?.type === item.type && checked.source === item.source;
  if (removeFrom) {
    if (JSON.stringify(removeFrom) !== JSON.stringify(projectUsage(state, previous!))) {
      throw new Error('Dashboard usage has changed. Check the dashboards before deleting.');
    }
  } else {
    if (!item.name.trim() || item.name.length > MAX_NAME_LENGTH) throw Error('Use a name with up to 80 characters.');
    if (item.type !== 'Metric' && (!previous || item.source !== previous.source) && !activate) {
      throw new Error('Validate the script before saving it.');
    }
    if (readLibraryInstallations().some(project => project.id === item.id ||
        project.type === item.type && project.name.trim().toUpperCase() === item.name.trim().toUpperCase())) {
      throw new Error('A library installation already uses this name. Choose a different name for your private script.');
    }
    if (rest.some(project => project.type === item.type && project.name.trim().toUpperCase() === item.name.trim().toUpperCase())) {
      throw new Error('Another ' + item.type.toLowerCase() + ' already uses this ' + (item.type === 'Metric' ? 'field ' : '') + 'name.');
    }
    rest.push(item);
  }
  if (item.type === 'Metric') return prepareMetricChange(state, previous, item, !!removeFrom, rest);
  function reconcile(snapshot: Workspace) {
    if (item.type === 'Panel') return syncPanel(snapshot, previous, item, !!removeFrom, activate);
    if (previous && (removeFrom || item.name !== previous.name)) return syncIndicator(snapshot, item, !!removeFrom);
    return snapshot;
  }
  return { state: reconcile(state), value: JSON.stringify(rest), reconcile };
}
