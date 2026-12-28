import { allDashboards, type Workspace } from '../../workspace.ts';
import type { CommitBuilderProject } from '../../useWorkspace.ts';
import { assertPublicationMetric, ownsMetric } from '../../dashboard/builderMetrics.ts';
import { effectiveLibraryInstallation, prepareLibraryInstall, resolveLibraryInstallation } from '../../dashboard/libraryInstall.ts';
import { notifyBuilderProjects } from '../savedIndicators.ts';
import { validateSave } from '../validateSave.ts';
import type { Publication } from './publications.ts';
import { libraryKey, readLibrary, serializeLibrary, validCover, validDraft } from './libraryStore.ts';
import type { LibraryComment, LibraryInstallation, LibraryRepository, LibraryView, LocalLibrary, LocalPublication,
  LocalRelease, PublishedDraft, PublishRequest, UnavailableInstallation } from './libraryStore.ts';

function publicationOf(p: LocalPublication, actor: string, favorite = false, installed = false): Publication {
  const { draft, source, version, thumbnail } = p.releases[0];
  return {
    id: p.id, projectId: p.projectId, type: p.type, name: draft.name, section: draft.section, draft, source, thumbnail,
    author: p.author, authorId: actor, owned: true, protected: draft.protected, version,
    description: draft.description, tags: draft.tags, installs: Number(installed), stars: Number(favorite),
    updates: p.releases.map(r => ({ version: r.version, date: r.date, description: r.note })),
  };
}

function findItem(data: LocalLibrary, id: string) {
  const local = data.publications.find(item => item.id === id);
  if (!local) throw Error('This publication is no longer available.');
  return publicationOf(local, data.actor);
}

function resolveRelease(data: LocalLibrary, requested: Publication) {
  const item = findItem(data, requested.id);
  if (requested.version !== item.version) throw Error('A newer version is available. Review it before continuing.');
  return item;
}

export function installedView(data: LocalLibrary, state: Workspace, ids: Set<string>) {
  const unavailable: UnavailableInstallation[] = [];
  const installed: Record<string, LibraryView['installed'][string]> = Object.create(null);
  const active = allDashboards(state).find(dashboard => dashboard.id === state.activeDashboardId);
  for (const record of data.installations) {
    const current = effectiveLibraryInstallation(state, record);
    if (!current) continue;
    if (!ids.has(current.publicationId)) {
      // Old installations stay removable without promoting their local code to a publication.
      const { publicationId, name, section, type, version } = current;
      unavailable.push({ publicationId, name, section, type, version });
      continue;
    }
    installed[record.publicationId] = {
      section: current.section, version: current.version, name: current.name,
      onDashboard: current.type === 'Metric' && active ? ownsMetric(active, current) : undefined,
    };
  }
  return { installed, unavailable };
}

function projectView(data: LocalLibrary, state: Workspace): LibraryView {
  const ids = new Set(data.publications.map(p => p.id));
  const { installed, unavailable } = installedView(data, state, ids);
  const comments: Record<string, LibraryComment[]> = Object.create(null);
  for (const { publicationId, ...entry } of data.comments) {
    if (!ids.has(publicationId)) continue;
    (comments[publicationId] ??= []).push({ ...entry, owned: true });
  }
  const favorites = new Set(data.favorites.filter(id => ids.has(id)));
  const items = data.publications.map(p => publicationOf(p, data.actor, favorites.has(p.id), Object.hasOwn(installed, p.id)));
  return { items, installed, unavailable, favorites: [...favorites], following: [], comments };
}

function recordRelease(data: LocalLibrary, request: PublishRequest, author: string) {
  const { file, expectedVersion, draft, thumbnail, note } = request;
  const previous = data.publications.find(p => p.projectId === file.id);
  const last = previous?.releases[0];
  if (last?.version !== expectedVersion || previous && previous.type !== file.type) {
    throw Error('This publication changed. Reopen Publish to review the latest version.');
  }
  if (last && last.draft.protected !== draft.protected) throw Error('Source access cannot change between versions.');
  draft.name = draft.name.trim();
  draft.description = draft.description.trim();
  if (!validDraft(draft)) throw Error('Check the publication name, description, tags and legend.');
  if (note && note.trim().length > 500) throw Error('Release notes support up to 500 characters.');
  if (!validCover(thumbnail)) throw Error('Choose a smaller PNG, JPEG or WebP thumbnail.');
  const version = '1.0.' + (previous?.releases.length ?? 0);
  const release: LocalRelease = { version, source: file.source, date: new Date().toISOString(), draft, thumbnail,
    note: note?.trim() || (last ? 'Updated publication.' : 'First release.') };
  // Only an explicit Publish writes a release. Never serialize the entire open
  // editor tab: its private name, original code and unrelated settings stay local.
  const item: LocalPublication = { id: previous?.id ?? crypto.randomUUID(), projectId: file.id,
    type: file.type, author, releases: [release, ...(previous?.releases ?? [])] };
  data.publications = [item, ...data.publications.filter(p => p.id !== item.id)];
  return version;
}

function setMembership(values: string[], id: string, value: boolean) {
  return value ? [...new Set([...values, id])] : values.filter(v => v !== id);
}

const unchanged = (state: Workspace) => state;
export const libraryChanged = 'eagle:library-changed';

// Local adapter. Reads and writes share the workspace lock with Save. Only the
// installation step can change dashboard records. A failed workspace write
// rolls back the library record too, including the version pinned by the user.
export function localLibrary(data: LocalLibrary, state: Workspace, commit: CommitBuilderProject,
  hostedRelease?: (item: Publication) => Publication): LibraryRepository {
  const author = state.profile?.username?.trim() || 'You';
  const published = new Map<string, PublishedDraft>();
  for (const item of data.publications) {
    const { draft, thumbnail, version } = item.releases[0];
    published.set(item.projectId, { draft, thumbnail, version });
  }
  async function write(mutate: (latest: LocalLibrary, workspace: Workspace) => ReturnType<typeof prepareLibraryInstall> | void) {
    await commit(libraryKey, workspace => {
      const latest = readLibrary();
      const change = mutate(latest, workspace);
      return { ...(change ?? { state: workspace, reconcile: unchanged }), value: serializeLibrary(latest) };
    });
    window.dispatchEvent(new window.Event(libraryChanged));
  }
  return {
    view: projectView(data, state),
    published,
    async publish(input) {
      // Snapshot the exact revision submitted, even while validation is pending.
      const request = structuredClone(input);
      if (request.file.type === 'Metric') {
        request.file.source = request.file.source.trim();
        assertPublicationMetric(request.file.source);
      } else await validateSave(request.file);
      let version = '';
      await write(latest => { version = recordRelease(latest, request, author); });
      return version;
    },
    copySource(requested) {
      // Check the actual release, not the source access flag supplied by a view.
      const item = resolveRelease(readLibrary(), requested);
      if (item.protected) throw Error('This publication does not allow copying.');
      const { id, name, section, source, type } = item;
      return { id, name, section, source, type };
    },
    originalSource(requested) {
      const latest = readLibrary();
      // Only local publications belong to this profile. A view flag or an
      // author display name cannot grant access to an original.
      const publication = latest.publications.find(p => p.id === requested.id);
      if (!publication || latest.actor !== data.actor) throw Error('Only the author can edit the original.');
      const { name, section, source, type } = resolveRelease(latest, requested);
      return { id: publication.projectId, name, section, source, type };
    },
    actions: {
      favorite(id, value) {
        return write(latest => {
          findItem(latest, id);
          latest.favorites = setMembership(latest.favorites, id, value);
        });
      },
      follow(authorId, value) {
        return write(latest => {
          // There is only one profile in local storage and an author cannot follow themselves.
          if (value || !latest.following.includes(authorId))
            throw Error('This author cannot be followed.');
          latest.following = setMembership(latest.following, authorId, value);
        });
      },
      comment(id, message) {
        return write(latest => {
          findItem(latest, id);
          const text = message.trim();
          if (!text || text.length > 1000) throw Error('Use 1 to 1,000 characters for your comment.');
          latest.comments.unshift({ id: crypto.randomUUID(), publicationId: id, text, created: Date.now(), author });
        });
      },
      removeComment(id, commentId) {
        return write(latest => {
          const index = latest.comments.findIndex(c => c.publicationId === id && c.id === commentId);
          if (index < 0) throw Error('This comment is no longer available.');
          latest.comments.splice(index, 1);
        });
      },
      async removeUnavailable(publicationId) {
        const previous = data.installations.find(i => i.publicationId === publicationId);
        await write((latest, workspace) => {
          const saved = latest.installations.find(i => i.publicationId === publicationId);
          if (!previous || !saved || latest.publications.some(p => p.id === publicationId) ||
              JSON.stringify(previous) !== JSON.stringify(saved))
            throw Error('The installation changed in another tab. Please check Installed.');
          const change = prepareLibraryInstall(workspace, saved, undefined);
          latest.installations = latest.installations.filter(i => i.publicationId !== publicationId);
          return change;
        });
        if (previous?.type === 'Indicator') notifyBuilderProjects();
      },
      async install(requested, section) {
        const selected = hostedRelease ? hostedRelease(requested) : resolveRelease(data, requested);
        const previous = data.installations.find(i => i.publicationId === selected.id);
        if (section) await validateSave(selected);
        await write((latest, workspace) => {
          const item = hostedRelease ? hostedRelease(selected) : resolveRelease(latest, selected);
          const saved = latest.installations.find(i => i.publicationId === item.id);
          if (JSON.stringify(previous) !== JSON.stringify(saved) || !section && !saved ||
              selected.source !== item.source || selected.type !== item.type) {
            throw Error('The installation changed in another tab. Please check Installed.');
          }
          let next: LibraryInstallation | undefined;
          if (section) {
            const candidate = { id: 'library-' + item.id, publicationId: item.id, version: item.version,
              type: item.type, section, name: item.name, source: item.source };
            next = resolveLibraryInstallation(workspace, saved, candidate, latest.installations);
          }
          const change = prepareLibraryInstall(workspace, saved, next);
          latest.installations = latest.installations.filter(i => i.publicationId !== item.id);
          if (next) latest.installations.push(next);
          return change;
        });
        if (selected.type === 'Indicator') notifyBuilderProjects();
      },
    },
  };
}
