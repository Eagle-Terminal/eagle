import { sectionLabel } from '../../dashboard/catalog.ts';
import { normalizeSearch } from '../../dashboard/SearchField.tsx';
import type { PublishDraft } from '../publishDraft.ts';
import type { Project } from '../scripts.ts';

export const librarySorts = ['Trending', 'Most installed', 'Most favorited', 'Newest', 'Recently updated'] as const;
export type LibrarySort = typeof librarySorts[number];
export type Publication = Project & {
  author: string;
  authorId?: string;
  draft?: PublishDraft;
  thumbnail?: string;
  owned?: boolean;
  projectId?: string;
  localOnly?: boolean;
  installs: number;
  stars: number;
  protected: boolean;
  version: string;
  description: string;
  tags: readonly string[];
  updates: readonly { version: string; date: string; description: string }[];
};

export type Filters = {
  view: 'Explore' | 'Saved' | 'Favorites' | 'Installed' | 'My publications';
  type?: Project['type'];
  section?: Project['section'];
  source?: 'open' | 'protected';
  query: string;
  sort: LibrarySort;
};
export const initialFilters: Filters = { view: 'Explore', query: '', sort: 'Trending' };

export function searchSaved(filters: Filters, projects: Project[], catalog: readonly Publication[]) {
  if (filters.source || (filters.view !== 'Saved' && filters.view !== 'Explore')) return [];
  const published = new Set(catalog.map(item => item.projectId));
  const terms = normalizeSearch(filters.query).split(/\s+/);
  return projects.filter(item => {
    if (filters.view === 'Explore' && published.has(item.id)) return false;
    if (filters.type && item.type !== filters.type || filters.section && item.section !== filters.section) return false;
    const text = normalizeSearch([item.name, item.type, sectionLabel(item.section), 'Saved Private'].join(' '));
    return terms.every(term => text.includes(term));
  });
}

export function searchPublications(filters: Filters, favorites: readonly string[], installed: readonly string[],
  catalog: readonly Publication[]) {
  const { view, type, section, source, query, sort } = filters;
  if (view === 'Saved') return [];
  const terms = normalizeSearch(query).replaceAll('#', '').split(/\s+/);
  const items = catalog.filter(item => {
    if (view === 'Favorites' && !favorites.includes(item.id)) return false;
    if (view === 'Installed' && !installed.includes(item.id)) return false;
    if (view === 'My publications' && !item.owned) return false;
    if (type && item.type !== type || section && item.section !== section) return false;
    if (source && item.protected !== (source === 'protected')) return false;
    const text = normalizeSearch([item.name, item.author, item.type, sectionLabel(item.section), ...item.tags].join(' '));
    return terms.every(term => text.includes(term));
  });
  switch (sort) {
    case 'Most installed': return items.sort((a, b) => b.installs - a.installs);
    case 'Most favorited': return items.sort((a, b) => b.stars - a.stars);
    case 'Newest': return items.sort((a, b) => b.updates.at(-1)!.date.localeCompare(a.updates.at(-1)!.date));
    case 'Recently updated': return items.sort((a, b) => b.updates[0].date.localeCompare(a.updates[0].date));
    default: return items;
  }
}
