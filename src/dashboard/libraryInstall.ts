import type { LibraryInstallation } from '../builder/library/libraryStore.ts';
import { readProjects } from '../builder/scripts.ts';
import { allDashboards, MAX_NAME_LENGTH, type Workspace } from '../workspace.ts';
import { assertPublicationMetric, ownsMetric, prepareMetricChange, validBuilderMetricName } from './builderMetrics.ts';
import { syncPanel } from './builderStorage.ts';
import { syncIndicator } from './builderStudies.ts';
import { APP_CATALOG } from './catalog.ts';

// Add Apps can move a panel independently of the library, including in another
// tab. Do not claim a missing destination is still installed.
export function effectiveLibraryInstallation(state: Workspace, item: LibraryInstallation): LibraryInstallation | undefined {
  if (item.type === 'Panel') {
    const kind = 'custom:' + item.id;
    const entry = state.catalogApps?.find(app => app.kind === kind);
    if (!entry) return;
    const section = state.catalogPreferences?.sections?.[kind] ?? entry.section;
    if (section !== item.section) return { ...item, section };
  }
  if (item.type === 'Metric' && !allDashboards(state).some(dashboard => ownsMetric(dashboard, item))) return;
  return item;
}

function assertIdentity(previous?: LibraryInstallation, next?: LibraryInstallation) {
  const item = next ?? previous;
  if (!item || !item.publicationId || item.id !== 'library-' + item.publicationId || item.id.length > 256 ||
      previous && (previous.id !== item.id || previous.type !== item.type || previous.publicationId !== item.publicationId)) {
    throw new Error('Invalid library installation. Reopen this publication.');
  }
  return item;
}

// Publication titles are not unique and can be ordinary prose. Choose a local
// destination once. Later updates keep that alias so a renamed release cannot
// invalidate saved formulas, favorites, or a private project of the same name.
export function resolveLibraryInstallation(state: Workspace, previous: LibraryInstallation | undefined,
  next: LibraryInstallation, installations: readonly LibraryInstallation[] = []): LibraryInstallation {
  assertIdentity(previous, next);
  const current = previous && effectiveLibraryInstallation(state, previous);
  if (current) return { ...next, name: current.name, section: current.section };

  const occupied = new Set<string>();
  const reserve = (name: string) => occupied.add(name.trim().toUpperCase());
  for (const project of [...readProjects(), ...installations]) {
    if (project.type === next.type && project.id !== next.id) reserve(project.name);
  }
  if (next.type === 'Panel') {
    for (const app of [...APP_CATALOG, ...(state.catalogApps ?? [])]) reserve(app.name);
  } else if (next.type === 'Metric') {
    for (const dashboard of allDashboards(state)) {
      for (const name of Object.keys(dashboard.marketData?.customWatchMetrics ?? {})) reserve(name);
      for (const quote of Object.values(dashboard.marketData?.watchMetrics ?? {})) {
        for (const name of Object.keys(quote)) reserve(name);
      }
    }
  }
  const title = next.name.trim();
  if (!title) throw new Error('This publication has no name.');
  const metric = next.type === 'Metric';
  const slug = title.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'METRIC';
  const base = metric ? (/^\d/.test(slug) ? '_' : '') + slug : title;
  const limit = metric ? 32 : MAX_NAME_LENGTH;
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? '' : metric ? (base === 'LAB' || base === 'MS' ? '_FIELD_' : '_') + i :
      i === 2 ? ' (Library)' : ' (Library ' + (i - 1) + ')';
    const name = base.slice(0, limit - suffix.length).trimEnd() + suffix;
    if (!occupied.has(name.toUpperCase()) && (!metric || validBuilderMetricName(name))) return { ...next, name };
  }
}

// The repository checks the release and validates its source before taking
// the workspace lock. Only the local installation belongs in this workspace.
// In particular, never persist a publication in the author's My Scripts key.
export function prepareLibraryInstall(state: Workspace, previous: LibraryInstallation | undefined,
  next: LibraryInstallation | undefined) {
  const item = assertIdentity(previous, next);
  const projects = readProjects();
  if (projects.some(project => project.id === item.id)) throw new Error('This ID belongs to a private script.');
  if (item.type === 'Metric') {
    // A public release cannot import a private formula. On removal, however,
    // check private dependents too, even if their dashboard is no longer open.
    if (next) assertPublicationMetric(next.source);
    const { state: updated, reconcile } = prepareMetricChange(state, previous, item, !next, next ? [item] : projects);
    return { state: updated, reconcile };
  }
  function reconcile(snapshot: Workspace) {
    if (item.type === 'Panel') return syncPanel(snapshot, previous, item, !next, !!next);
    return syncIndicator(snapshot, item, !next);
  }
  return { state: reconcile(state), reconcile };
}
