import { accountLocal } from '../accountStorage.ts';
import { projectKey, readProjects } from '../builder/scripts.ts';
import { emptyLibrary, libraryKey, readLibrary, serializeLibrary } from '../builder/library/libraryStore.ts';
import { libraryChanged } from '../builder/library/localLibrary.ts';
import { notifyBuilderProjects } from '../builder/savedIndicators.ts';
import { initialWorkspace } from '../workspace.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { readWorkspace, type useWorkspace } from '../useWorkspace.ts';
import type { BuilderCheckpoint } from './backup.ts';
import { assertBuilderOwners, hydrateBuilder, projectBuilder, recoverBuilderFiles, validateBuilder, validateBuilderActivation,
  type BuilderState } from './builderProjection.ts';
import { mergeAdditions } from './workspaceNavigation.ts';
import { builderCreation } from './continuity.ts';
import { exchangeResources, type Decision, type SyncCodec } from './workspaceSync.ts';
import { stableJson, type WorkspaceDocuments, type WorkspaceStore, type WorkspaceTransport } from './workspaceProtocol.ts';

function includeNewFiles<T extends { id: string }>(confirmed: T[], local: T[]) {
  const files = new Map(confirmed.map(file => [file.id, file]));
  for (const file of local) files.set(file.id, file);
  return [...files.values()];
}

export const builderReceived = 'eagle:builder-received';
const empty = (): BuilderState => ({ state: initialWorkspace(), projects: [], library: emptyLibrary() });
export const builderCodec: SyncCodec<BuilderState> = {
  scope: 'builder', empty,
  project: projectBuilder,
  hydrate: hydrateBuilder,
  validate: (_state, docs) => validateBuilder(docs),
  assertInitial: (data, docs) => assertBuilderOwners(data.state, docs),
  recovery: data => JSON.stringify({ workspace: serializeWorkspace(data.state),
    projects: JSON.stringify(data.projects), library: serializeLibrary(data.library) }),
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

export async function exchangeBuilder(accountId: string, replace: ReturnType<typeof useWorkspace>['replaceWorkspace'],
  store: WorkspaceStore, api: WorkspaceTransport, signal: AbortSignal, decision?: Decision, recent = false,
  discontinuous = () => false) {
  const scriptsCreated = builderCreation(projectKey);
  const libraryCreated = builderCreation(libraryKey);
  function read() {
    signal.throwIfAborted();
    const current = readWorkspace();
    if (current.warning) throw Error('Cannot read this workspace.');
    const raw: BuilderCheckpoint = { workspace: current.saved,
      projects: accountLocal.getItem(projectKey), library: accountLocal.getItem(libraryKey) };
    const state = { state: current.state, projects: readProjects(raw.projects), library: readLibrary(raw.library) };
    const saved = raw.workspace === null && raw.projects === null && raw.library === null ? null : JSON.stringify(raw);
    const scriptsLost = (base: WorkspaceDocuments) =>
      (raw.projects === null || scriptsCreated.pending()) && !!base['builder.order.projects'];
    const libraryLost = (base: WorkspaceDocuments) =>
      (raw.library === null || libraryCreated.pending()) && !!base['builder.order.installations'];
    return { state, saved,
      recoverMissing(base: WorkspaceDocuments) {
        const restored = recoverBuilderFiles(state, base, scriptsLost(base), libraryLost(base));
        if (!restored) return;
        // Preserve newly saved files alongside confirmed ones required by
        // active panels. The ordinary first-comparison choice still applies.
        if (restored.projects !== state.projects)
          restored.projects = includeNewFiles(restored.projects, state.projects);
        if (restored.library !== state.library)
          restored.library.installations = includeNewFiles(restored.library.installations, state.library.installations);
        return restored;
      },
      lostRecords(base: WorkspaceDocuments) {
        return discontinuous() || scriptsLost(base) || libraryLost(base) ||
          (raw.workspace === null && Object.keys(base).some(key => /^builder\.(apps|links|chart|preferences)\b/.test(key)));
      },
    };
  }

  const result = await exchangeResources(accountId, {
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
  signal.throwIfAborted();
  if (result.state === 'synced') {
    scriptsCreated.confirm();
    libraryCreated.confirm();
  }
  return result;
}
