import { sectionLabel } from '../../dashboard/catalog.ts';
import { normalizeSearch } from '../../dashboard/SearchField.tsx';
import type { PublishDraft } from '../publishDraft.ts';
import type { Project } from '../scripts.ts';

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
  query: string;
};
export const initialFilters: Filters = { view: 'Explore', query: '' };

export function searchSaved(filters: Filters, projects: Project[], catalog: readonly Publication[]) {
  if (filters.view !== 'Saved' && filters.view !== 'Explore') return [];
  const published = new Set(catalog.map(item => item.projectId));
  const terms = normalizeSearch(filters.query).split(/\s+/);
  return projects.filter(item => {
    if (filters.view === 'Explore' && published.has(item.id)) return false;
    if (filters.type && item.type !== filters.type) return false;
    const text = normalizeSearch([item.name, item.type, sectionLabel(item.section), 'Saved Private'].join(' '));
    return terms.every(term => text.includes(term));
  });
}

export function searchPublications(filters: Filters, favorites: readonly string[], installed: readonly string[],
  catalog: readonly Publication[]) {
  const { view, type, query } = filters;
  if (view === 'Saved') return [];
  const terms = normalizeSearch(query).replaceAll('#', '').split(/\s+/);
  return catalog.filter(item => {
    if (view === 'Favorites' && !favorites.includes(item.id)) return false;
    if (view === 'Installed' && !installed.includes(item.id)) return false;
    if (view === 'My publications' && !item.owned) return false;
    if (type && item.type !== type) return false;
    const text = normalizeSearch([item.name, item.author, item.type, sectionLabel(item.section), ...item.tags].join(' '));
    return terms.every(term => text.includes(term));
  });
}
