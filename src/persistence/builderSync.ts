import { accountLocal } from '../accountStorage.ts';
import { projectKey, readProjects } from '../builder/scripts.ts';
import { emptyLibrary, libraryKey, readLibrary, serializeLibrary } from '../builder/library/libraryStore.ts';
import { libraryChanged } from '../builder/library/localLibrary.ts';
import { notifyBuilderProjects } from '../builder/savedIndicators.ts';
import { initialWorkspace } from '../workspace.ts';
import { readWorkspace, type useWorkspace } from '../useWorkspace.ts';
import type { BuilderCheckpoint } from './backup.ts';
import { assertBuilderOwners, hydrateBuilder, projectBuilder, validateBuilder, validateBuilderActivation,
  type BuilderState } from './builderProjection.ts';
import { mergeAdditions } from './workspaceNavigation.ts';
import { exchangeResources, type Decision, type SyncCodec } from './workspaceSync.ts';
import { stableJson, type WorkspaceStore, type WorkspaceTransport } from './workspaceProtocol.ts';

export const builderReceived = 'eagle:builder-received';
const empty = (): BuilderState => ({ state: initialWorkspace(), projects: [], library: emptyLibrary() });
export const builderCodec: SyncCodec<BuilderState> = {
  scope: 'builder', empty,
  project: projectBuilder,
  hydrate: hydrateBuilder,
  validate: (_state, docs) => validateBuilder(docs),
  assertInitial: (data, docs) => assertBuilderOwners(data.state, docs),
  recovery: () => JSON.stringify({ workspace: null, projects: null, library: null }),
  combine(base, mine, theirs) {
    for (const key of ['builder.order.projects', 'builder.order.apps', 'builder.order.installations']) {
      const before = base[key]?.ids ?? [], left = mine[key]?.ids, right = theirs[key]?.ids;
      if (!Array.isArray(before) || !Array.isArray(left) || !Array.isArray(right)) continue;
      const ids = mergeAdditions(before, left, right);
      if (ids) {
        mine[key] = { ids };
        delete theirs[key];
      }
    }
  },
};

export function exchangeBuilder(accountId: string, replace: ReturnType<typeof useWorkspace>['replaceWorkspace'],
  store: WorkspaceStore, api: WorkspaceTransport, signal: AbortSignal, decision?: Decision, recent = false) {
  function read() {
    signal.throwIfAborted();
    const current = readWorkspace();
    if (current.warning) throw Error('Cannot read this workspace.');
    const raw: BuilderCheckpoint = { workspace: current.saved,
      projects: accountLocal.getItem(projectKey), library: accountLocal.getItem(libraryKey) };
    const state = { state: current.state, projects: readProjects(raw.projects), library: readLibrary(raw.library) };
    const saved = raw.workspace === null && raw.projects === null && raw.library === null ? null : JSON.stringify(raw);
    return { state, saved, lostRecords(base: import('./workspaceProtocol.ts').WorkspaceDocuments) {
      // Real deletions persist an empty list. A missing storage key instead
      // requires a fresh comparison before propagating any removal.
      return (raw.projects === null && !!base['builder.order.projects']) ||
        (raw.library === null && !!base['builder.order.installations']) ||
        (raw.workspace === null && Object.keys(base).some(key => /^builder\.(apps|links|chart|preferences)\b/.test(key)));
    } };
  }

  return exchangeResources(accountId, {
    read,
    async replace(expected, next) {
      const local = read();
      if (local.saved !== expected) return false;
      const raw: BuilderCheckpoint = expected ? JSON.parse(expected) : { workspace: null, projects: null, library: null };
      // Only a private installation list moves. The local publication archive,
      // comments and the local author are never replaced with remote data.
      const library = stableJson(local.state.library.installations) === stableJson(next.library.installations)
        ? raw.library : serializeLibrary({ ...local.state.library, installations: next.library.installations });
      const projects = stableJson(local.state.projects) === stableJson(next.projects)
        ? raw.projects : JSON.stringify(next.projects);
      await validateBuilderActivation(local.state, next);
      signal.throwIfAborted();
      const changed = await replace(raw.workspace, next.state, [
        { key: projectKey, before: raw.projects, after: projects },
        { key: libraryKey, before: raw.library, after: library },
      ]);
      if (changed && !signal.aborted) {
        notifyBuilderProjects();
        window.dispatchEvent(new window.Event(libraryChanged));
        window.dispatchEvent(new window.Event(builderReceived));
      }
      return changed;
    },
  }, store, api, decision, recent, builderCodec);
}
