import { delivered, storageState } from '../../monitor/delivery.ts';
import { eagleLibraryFetch } from '../../eagleFetch.ts';
import { storageGeneration, isAccountStorageLocked } from '../../accountStorage.ts';
import { assertPublicationMetric } from '../../dashboard/builderMetrics.ts';
import type { Workspace } from '../../workspace.ts';
import type { CommitBuilderProject } from '../../useWorkspace.ts';
import type { Project } from '../scripts.ts';
import { validateSave } from '../validateSave.ts';
import { installedView, localLibrary } from './localLibrary.ts';
import { validCover, validDraft, validSource, type LibraryComment, type LibraryRepository,
  type LibraryView, type LocalLibrary, type PublishedDraft, type PublishRequest } from './libraryStore.ts';
import type { Publication } from './publications.ts';

type Query = Record<string, string>;
type ProjectLink = { publication_id: string; project_key: string };
type Latest = { publication_id: string; revision: number; draft: PublishedDraft['draft']; thumbnail_path: string | null };
type Header = { id: string; author_id: string; kind: Project['type']; protected: boolean };
type Release = { publication_id: string; revision: number; released_at: string; note: string };
type Counts = { publication_id: string; installs: number; stars: number };
type Comment = { id: string; publication_id: string; user_id: string; created_at: string; body: string };
type Author = { user_id: string; username: string };
type Catalog = Pick<LibraryView, 'comments' | 'favorites' | 'following' | 'loadCover' | 'loadDetails'> & {
  items: Map<string, Publication>;
  published: Map<string, PublishedDraft>;
  originals: Map<string, string>;
  // Never persist the feed, or include source code in the feed query.
  loaded?: { id: string; version: string; source: string };
};

const version = (revision: number) => '1.0.' + (revision - 1);
const changed = 'This publication changed. Reopen Publish to review the latest version.';
const offline = 'Cannot reach the Public Library. Check your connection and try again.';

async function request(path: string, method: 'GET' | 'POST' | 'DELETE', query: Query,
  body?: Record<string, unknown>, signal?: AbortSignal) {
  const response = await eagleLibraryFetch(path, method, query, body, signal).catch(() => { throw Error(offline); });
  if (!response.ok) {
    if (!signal?.aborted && query.offset !== undefined) delivered('storage', 'library', storageState(response.status, false));
    if (path === 'library_publish') {
      const error = await response.json().catch(() => null);
      if (response.status === 409 || error?.code === '23505' || error?.message === 'Publication changed') throw Error(changed);
    }
    if (response.status === 401 || response.status === 403) throw Error('Sign in again to use the Public Library.');
    throw Error('Could not complete the library request. Check the latest version and try again.');
  }
  return response;
}

async function list<T>(path: string, order: string, signal: AbortSignal, query: Query = {}, limit = 500) {
  const rows: T[] = [];
  for (;;) {
    const response = await request(path, query.select ? 'GET' : 'POST',
      { ...query, order, offset: String(rows.length), limit: String(limit) }, undefined, signal);
    const page: T[] = await response.json();
    if (!signal.aborted) delivered('storage', 'library', storageState(response.status, Array.isArray(page)));
    if (!Array.isArray(page)) throw Error('Invalid library response.');
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}

// One queue per authenticated catalog. Coalesce visible rows and the selected
// preview, cap concurrent payloads and discard images when switching accounts.
function coverLoader(items: Map<string, Publication>, signal: AbortSignal) {
  type Resolve = (value: string | undefined) => void;
  const pending = new Map<string, Resolve[]>();
  const cache = new Map<string, string | undefined>();
  let running = false;
  async function flush() {
    while (pending.size) {
      const ids = [...pending.keys()].slice(0, 8);
      const covers = new Map<string, string>();
      try {
        signal.throwIfAborted();
        const response = await request('library_latest', 'GET', {
          select: 'publication_id,revision,thumbnail_path', publication_id: 'in.(' + ids.join(',') + ')',
        }, undefined, signal);
        for (const row of await response.json()) {
          if (items.get(row.publication_id)?.version === version(row.revision) && validCover(row.thumbnail_path))
            covers.set(row.publication_id, row.thumbnail_path);
        }
        for (const id of ids) {
          cache.set(id, covers.get(id));
          if (cache.size > 24) cache.delete(cache.keys().next().value!);
        }
      } catch { /* Optional covers must not block opening a publication. */ }
      for (const id of ids) {
        for (const resolve of pending.get(id)!) resolve(signal.aborted ? undefined : covers.get(id));
        pending.delete(id);
      }
    }
    running = false;
  }
  return async (item: Publication) => {
    if (signal.aborted || items.get(item.id)?.version !== item.version) return;
    if (cache.has(item.id)) return cache.get(item.id);
    return new Promise<string | undefined>(resolve => {
      const waiters = pending.get(item.id) ?? [];
      waiters.push(resolve);
      pending.set(item.id, waiters);
      if (!running) { running = true; queueMicrotask(() => void flush()); }
    });
  };
}

// Builder only needs the release forms for this author's own projects.
// Fetch the community feed only when the Public Library is actually open.
export async function fetchCatalog(actor: string, community: boolean, signal: AbortSignal): Promise<Catalog> {
  const links = await list<ProjectLink>('library_my_projects', 'publication_id', signal);
  const originals = new Map(links.map(link => [link.publication_id, link.project_key]));
  const published = new Map<string, PublishedDraft>();
  const items = new Map<string, Publication>();
  const comments: Record<string, LibraryComment[]> = Object.create(null);
  const covers = (filter: Query = {}) => list<Latest>('library_latest', 'publication_id', signal,
    { select: community ? 'publication_id,revision,draft' : 'publication_id,revision,draft,thumbnail_path', ...filter }, 25);
  let latest: Latest[] = [];
  if (community) latest = await covers();
  else for (let i = 0; i < links.length; i += 50) {
    const ids = links.slice(i, i + 50).map(link => link.publication_id);
    latest.push(...await covers({ publication_id: 'in.(' + ids.join(',') + ')' }));
  }
  const valid = new Map<string, Latest>();
  for (const release of latest) {
    const { publication_id: id, revision, draft, thumbnail_path } = release;
    if (!validDraft(draft) || !Number.isSafeInteger(revision) || revision < 1) continue;
    valid.set(id, release);
    const project = originals.get(id);
    const thumbnail = thumbnail_path ?? undefined;
    if (project) published.set(project, { draft, version: version(revision), thumbnail: validCover(thumbnail) ? thumbnail : undefined });
  }
  if (!community) return { published, originals, items, comments, favorites: [], following: [] };

  const [headers, releases, authors, counts, favorites, following] = await Promise.all([
    list<Header>('library_publications', 'created_at.desc,id', signal, { select: 'id,kind,protected,author_id' }),
    list<Release>('library_releases', 'publication_id,revision.desc', signal, { select: 'publication_id,revision,released_at' }),
    list<Author>('library_authors', 'user_id', signal),
    list<Counts>('library_counts', 'publication_id', signal),
    list<{ publication_id: string }>('library_favorites', 'publication_id', signal, { select: 'publication_id' }),
    list<{ author_id: string }>('library_follows', 'author_id', signal, { select: 'author_id' }),
  ]);
  const usernames = new Map(authors.map(row => [row.user_id, row.username]));
  const stats = new Map(counts.map(row => [row.publication_id, row]));
  const history = new Map<string, Release[]>();
  for (const row of releases) {
    if (row.revision > (valid.get(row.publication_id)?.revision ?? 0)) continue;
    if (!history.has(row.publication_id)) history.set(row.publication_id, []);
    history.get(row.publication_id)!.push(row);
  }
  for (const { id, kind, author_id, protected: hidden } of headers) {
    const newest = valid.get(id);
    const updates = history.get(id);
    if (!newest || !updates || updates[0].revision !== newest.revision || newest.draft.protected !== hidden) continue;
    const { draft, revision } = newest;
    items.set(id, {
      id, type: kind, name: draft.name, section: draft.section, draft, source: '',
      protected: hidden,
      author: usernames.get(author_id) ?? 'Member', authorId: author_id, owned: actor === author_id && originals.has(id),
      projectId: actor === author_id ? originals.get(id) : undefined,
      version: version(revision), description: draft.description, tags: draft.tags,
      installs: stats.get(id)?.installs ?? 0, stars: stats.get(id)?.stars ?? 0,
      updates: updates.map(r => ({ version: version(r.revision), date: r.released_at, description: '' })),
    });
  }
  async function loadDetails(selected: Publication, active: AbortSignal) {
    const item = items.get(selected.id);
    if (!item || item.version !== selected.version) throw Error(changed);
    const filter = { publication_id: 'eq.' + item.id };
    const stop = AbortSignal.any([signal, active]);
    const [discussion, revisions] = await Promise.all([
      list<Comment>('library_comments', 'created_at.desc,id', stop, { ...filter, select: 'id,publication_id,user_id,body,created_at' }),
      list<Release>('library_releases', 'revision.desc', stop, { ...filter, select: 'publication_id,revision,released_at,note' }),
    ]);
    stop.throwIfAborted();
    const updates = revisions.filter(row => row.publication_id === item.id && row.revision <= valid.get(item.id)!.revision)
      .map(row => ({ version: version(row.revision), date: row.released_at, description: row.note }));
    if (updates[0]?.version !== item.version) throw Error(changed);
    const entries = discussion.filter(row => row.publication_id === item.id).map(row => ({
      id: row.id, author: usernames.get(row.user_id) ?? 'Member', created: Date.parse(row.created_at),
      text: row.body, owned: actor === row.user_id, byAuthor: row.user_id === item.authorId,
    }));
    for (const id of Object.keys(comments)) delete comments[id];
    comments[item.id] = entries;
    return { updates, comments: entries };
  }
  return { published, originals, items, comments, loadCover: coverLoader(items, signal), loadDetails,
    favorites: favorites.map(f => f.publication_id),
    following: following.map(f => f.author_id) };
}

async function publish(input: PublishRequest, catalog: Catalog, guard: () => void) {
  const { file, expectedVersion, draft, thumbnail, note } = structuredClone(input);
  const previous = catalog.published.get(file.id);
  if (previous?.version !== expectedVersion) throw Error(changed);
  if (previous && previous.draft.protected !== draft.protected) throw Error('Source access cannot change between versions.');
  draft.name = draft.name.trim();
  draft.description = draft.description.trim();
  if (!validDraft(draft) || !validSource(file.type, file.source)) throw Error('Check the code and publication details.');
  if (note && note.trim().length > 500) throw Error('Release notes support up to 500 characters.');
  if (!validCover(thumbnail)) throw Error('Choose a smaller PNG, JPEG or WebP thumbnail.');
  if (file.type === 'Metric') {
    file.source = file.source.trim();
    assertPublicationMetric(file.source);
  } else await validateSave(file);
  guard();
  const expected = expectedVersion ? Number(expectedVersion.split('.')[2]) + 1 : 0;
  // Never pass an editor tab or a workspace to the publication endpoint.
  const response = await request('library_publish', 'POST', {}, {
    project_key: file.id, kind: file.type, protected: draft.protected, expected_revision: expected,
    draft, source: file.source, note: note?.trim() || '', thumbnail_path: thumbnail ?? null,
  });
  const result = await response.json();
  if (result?.[0]?.revision !== expected + 1) throw Error(changed);
  return version(result[0].revision);
}

export function hostedLibrary(data: LocalLibrary, state: Workspace, commit: CommitBuilderProject,
  catalog: Catalog | undefined, reload: () => Promise<void>): LibraryRepository {
  const local = localLibrary(data, state, commit);
  const legacy = new Set(local.view.items.map(p => p.id));
  const owner = storageGeneration();
  function guard() {
    if (owner !== storageGeneration() || isAccountStorageLocked()) throw Error('Eagle session changed.');
    if (!catalog) throw Error('Wait for the Public Library to reconnect and try again.');
  }
  function remote(requested: Publication) {
    guard();
    const item = catalog?.items.get(requested.id);
    if (!item || item.version !== requested.version) throw Error(changed);
    if (item.protected && !item.owned) throw Error('Only the author can run this protected release.');
    return item;
  }
  function resolved(requested: Publication) {
    const item = remote(requested);
    const cache = catalog?.loaded;
    if (!cache || cache.id !== item.id || cache.version !== item.version) throw Error('Reopen this release to load the code.');
    return { ...item, source: cache.source };
  }
  const installs = localLibrary(data, state, commit, resolved);
  const online = catalog?.items ?? new Map<string, Publication>();
  const all = [...online.values(), ...local.view.items.filter(p => !online.has(p.id)).map(p => ({ ...p, localOnly: true }))];
  const view = installedView(data, state, new Set(all.map(item => item.id)));
  const isLegacy = (id: string) => legacy.has(id) && !online.has(id);
  async function toggle(path: string, key: string, id: string, value: boolean) {
    guard();
    if (value) await request(path, 'POST', {}, { [key]: id });
    else await request(path, 'DELETE', { [key]: 'eq.' + id });
    await reload();
  }
  return {
    published: catalog?.published ?? new Map(),
    view: {
      loadCover: catalog?.loadCover, loadDetails: catalog?.loadDetails,
      items: all, installed: view.installed, unavailable: catalog ? view.unavailable : [],
      comments: { ...Object.fromEntries(Object.entries(local.view.comments).filter(([id]) => isLegacy(id))), ...catalog?.comments },
      following: catalog?.following ?? [], favorites: [...local.view.favorites.filter(isLegacy), ...(catalog?.favorites ?? [])],
    },
    async publish(input) {
      guard();
      try { return await publish(input, catalog!, guard); } finally { await reload(); }
    },
    copySource(requested) {
      if (isLegacy(requested.id)) return local.copySource(requested);
      const { id, name, section, source, type, protected: hidden } = resolved(requested);
      if (hidden) throw Error('This publication does not allow copying.');
      return { id, name, section, source, type };
    },
    originalSource(requested) {
      if (isLegacy(requested.id)) return local.originalSource(requested);
      const item = resolved(requested);
      const id = catalog?.originals.get(item.id);
      if (!id || !item.owned) throw Error('Only the author can edit the original.');
      return { id, name: item.name, section: item.section, type: item.type, source: item.source };
    },
    actions: {
      async loadSource(requested, signal) {
        const item = remote(requested);
        const cache = catalog!.loaded;
        if (cache?.id === item.id && cache.version === item.version) return cache.source;
        const response = await request('library_sources', 'GET', { select: 'source', publication_id: 'eq.' + item.id,
          revision: 'eq.' + (Number(item.version.split('.')[2]) + 1) }, undefined, signal);
        const source = (await response.json())?.[0]?.source;
        guard();
        signal.throwIfAborted();
        if (!validSource(item.type, source)) throw Error('Source unavailable. Reopen the Public Library.');
        catalog!.loaded = { id: item.id, version: item.version, source };
        return source;
      },
      install(item, section) {
        return (isLegacy(item.id) ? local : installs).actions.install(item, section);
      },
      removeUnavailable: local.actions.removeUnavailable,
      favorite(id, value) {
        if (isLegacy(id)) return local.actions.favorite(id, value);
        return toggle('library_favorites', 'publication_id', id, value);
      },
      follow(id, value) { return toggle('library_follows', 'author_id', id, value); },
      async comment(id, message) {
        if (isLegacy(id)) return local.actions.comment(id, message);
        guard();
        const body = message.trim();
        if (!body || body.length > 1000) throw Error('Use 1 to 1,000 characters for your comment.');
        await request('library_comments', 'POST', {}, { publication_id: id, body });
        await reload();
      },
      async removeComment(id, commentId) {
        if (isLegacy(id)) return local.actions.removeComment(id, commentId);
        guard();
        if (!catalog?.comments[id]?.some(c => c.id === commentId && c.owned)) throw Error('Only the author can remove a comment.');
        await request('library_comments', 'DELETE', { id: 'eq.' + commentId, publication_id: 'eq.' + id });
        await reload();
      },
    },
  };
}
