import { APP_SECTIONS, MAX_PANEL_SOURCE } from '../../dashboard/catalog.ts';
import { accountLocal } from '../../accountStorage.ts';
import { MAX_WATCH_FORMULA_LENGTH } from '../../dashboard/watchFormula.ts';
import type { PublishDraft } from '../publishDraft.ts';
import type { Project } from '../scripts.ts';
import type { Publication } from './publications.ts';

// UI contract. Neither a workspace nor a storage key is part of the remote API.
export type PublishedDraft = { draft: PublishDraft; thumbnail?: string; version: string };
export type PublishRequest = {
  file: Project; draft: PublishDraft; thumbnail?: string; expectedVersion?: string; note?: string;
};
export type LibraryInstallation = Project & { publicationId: string; version: string };
export type UnavailableInstallation = Omit<LibraryInstallation, 'id' | 'source'>;
export type LibraryComment = { id: string; text: string; created: number; author: string; owned: boolean; byAuthor?: boolean };
export type LibraryView = {
  loadCover?: (item: Publication) => Promise<string | undefined>;
  loadDetails?: (item: Publication, signal: AbortSignal) => Promise<{ comments: LibraryComment[]; updates: Publication['updates'] }>;
  items: readonly Publication[];
  favorites: readonly string[];
  following: readonly string[];
  installed: Readonly<Record<string, { section: Project['section']; version: string; name?: string; onDashboard?: boolean }>>;
  unavailable?: readonly UnavailableInstallation[];
  comments: Readonly<Record<string, readonly LibraryComment[]>>;
};
export type LibraryActions = {
  loadSource?: (item: Publication, signal: AbortSignal) => Promise<string>;
  favorite: (id: string, value: boolean) => Promise<void>;
  follow: (authorId: string, value: boolean) => Promise<void>;
  install: (item: Publication, section?: Project['section']) => Promise<void>;
  removeUnavailable?: (publicationId: string) => Promise<void>;
  comment: (id: string, text: string) => Promise<void>;
  removeComment: (id: string, commentId: string) => Promise<void>;
};
export type LibraryRepository = {
  publishBlocked?: string;
  view: LibraryView;
  actions: LibraryActions;
  published: ReadonlyMap<string, PublishedDraft>;
  publish: (request: PublishRequest) => Promise<string>;
  copySource: (item: Publication) => Project;
  originalSource: (item: Publication) => Project;
  error?: string;
};

// Single local profile. Keep the actor ID separate from its editable display name.
// A release never shares a mutable draft with the editor or the installed version.
export type LocalRelease = PublishedDraft & { source: string; date: string; note: string };
export type LocalPublication = {
  id: string; projectId: string; type: Project['type']; author: string; releases: LocalRelease[];
};
export type LocalLibrary = {
  schema: 1;
  actor: string;
  publications: LocalPublication[];
  installations: LibraryInstallation[];
  favorites: string[];
  following: string[];
  comments: (Omit<LibraryComment, 'owned'> & { publicationId: string })[];
};
export const libraryKey = 'eagle.library.v1';
export function emptyLibrary(): LocalLibrary {
  return { schema: 1, actor: crypto.randomUUID(), publications: [], installations: [], favorites: [], following: [], comments: [] };
}

const string = (s: unknown): s is string => typeof s === 'string';
const text = (s: unknown) => string(s) && !!s.trim();
const unique = (ids: string[]) => ids.every(text) && new Set(ids).size === ids.length;
const kind = (t: unknown) => t === 'Panel' || t === 'Indicator' || t === 'Metric';
const version = (s: string) => text(s) && /^\d+\.\d+\.\d+$/.test(s);
const section = (s: string) => APP_SECTIONS.some(value => value === s);

export const maxThumbnailLength = 500_000;
export function validCover(url?: string) {
  return url === undefined || string(url) && url.length <= maxThumbnailLength &&
    /^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(url);
}

export function validDraft(d: PublishDraft) {
  return d && text(d.name) && d.name.length <= 80 && text(d.description) && typeof d.protected === 'boolean' &&
    section(d.section) && [d.notes, d.legendTitle, d.instructions].every(string) &&
    Array.isArray(d.tags) && d.tags.every(text) &&
    Array.isArray(d.legend) && d.legend.every(row => row && text(row.id) && string(row.name) &&
      string(row.description) && string(row.color) && /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(row.color) &&
      (!row.shape || row.shape === 'bar' || row.shape === 'line')) &&
    Array.isArray(d.sections) && d.sections.every(row => row && text(row.id) && string(row.title) && string(row.body));
}

// Only outer whitespace can be discarded. Older builds persisted it on metrics
// even when it exceeded the raw script limit and made the whole store unreadable.
export function validSource(type: Project['type'], source: string) {
  return text(source) && (type === 'Metric' ? source.trim().length <= MAX_WATCH_FORMULA_LENGTH
    : source.length <= MAX_PANEL_SOURCE);
}

function validPublication(p: LocalPublication) {
  return p && text(p.id) && text(p.author) && text(p.projectId) && kind(p.type) &&
    Array.isArray(p.releases) && p.releases.length > 0 &&
    p.releases.every((r, i) => r && r.version === '1.0.' + (p.releases.length - 1 - i) &&
      validSource(p.type, r.source) && validDraft(r.draft) &&
      r.draft.protected === p.releases[0].draft.protected && validCover(r.thumbnail) &&
      text(r.date) && Number.isFinite(Date.parse(r.date)) && string(r.note));
}

// Keep the newest cover inline for older v1 clients. An identical image in the
// same history can point to its immutable version, never to a shifting index.
type StoredRelease = LocalRelease & { thumbnailFrom?: string };

function compactReleases(releases: LocalRelease[]): StoredRelease[] {
  const versions = new Map<string, string>();
  return releases.map(release => {
    const { thumbnail, ...rest } = release;
    if (!thumbnail) return release;
    const version = versions.get(thumbnail);
    if (version) return { ...rest, thumbnailFrom: version };
    versions.set(thumbnail, release.version);
    return release;
  });
}

function restoreLibrary(data: LocalLibrary) {
  for (const publication of data.publications) {
    const covers = new Map<string, string>();
    for (const release of publication.releases as StoredRelease[]) {
      if (publication.type === 'Metric') release.source = release.source.trim();
      if (release.thumbnailFrom !== undefined) {
        const cover = covers.get(release.thumbnailFrom);
        if (!cover || release.thumbnail !== undefined) throw Error('Invalid thumbnail reference.');
        release.thumbnail = cover;
        delete release.thumbnailFrom;
      } else if (release.thumbnail) covers.set(release.version, release.thumbnail);
    }
  }
  for (const item of data.installations) if (item.type === 'Metric') item.source = item.source.trim();
  return data;
}

export function serializeLibrary(data: LocalLibrary) {
  const raw = JSON.stringify({ ...data, publications: data.publications.map(p =>
    ({ ...p, releases: compactReleases(p.releases) })) });
  // Validate exactly what would be committed, including omitted JSON fields
  // and thumbnail references, before replacing the last readable snapshot.
  readLibrary(raw);
  return raw;
}

export function readLibrary(raw: string | null = accountLocal.getItem(libraryKey)): LocalLibrary {
  if (raw === null) return emptyLibrary();
  try {
    const data: LocalLibrary = JSON.parse(raw);
    if (data.schema === 1 && text(data.actor) &&
      Array.isArray(data.publications) && data.publications.every(validPublication) &&
      unique(data.publications.map(p => p.id)) && unique(data.publications.map(p => p.projectId)) &&
      Array.isArray(data.installations) && data.installations.every(i => i && text(i.publicationId) &&
        i.id === 'library-' + i.publicationId && kind(i.type) && version(i.version) &&
        text(i.name) && validSource(i.type, i.source) && section(i.section)) && unique(data.installations.map(i => i.id)) &&
      Array.isArray(data.favorites) && unique(data.favorites) && Array.isArray(data.following) && unique(data.following) &&
      Array.isArray(data.comments) && data.comments.every(c => c && text(c.publicationId) && text(c.author) &&
        text(c.id) && text(c.text) && Number.isFinite(c.created) && Number.isFinite(new Date(c.created).getTime())) &&
      unique(data.comments.map(c => c.id))) return restoreLibrary(data);
  } catch { /* Older or damaged records must never be overwritten by an empty library. */ }
  throw Error('Cannot read this browser’s library. The saved data has not been changed.');
}

export function readLibraryInstallations(raw: string | null = accountLocal.getItem(libraryKey)): readonly LibraryInstallation[] {
  return raw === null ? [] : readLibrary(raw).installations;
}
