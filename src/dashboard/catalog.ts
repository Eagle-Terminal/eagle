import type { ComponentType } from 'react';
import type { DashboardPanel } from '../workspace.ts';

export const APP_SECTIONS = ['CORE', 'VISUALIZATIONS', 'RESEARCH', 'JOURNAL', 'TOOLS'] as const;
export type AppSection = typeof APP_SECTIONS[number];
export const CATALOG_SECTIONS = ['FAVORITES', ...APP_SECTIONS] as const;
export type CatalogSection = typeof CATALOG_SECTIONS[number];
export type CatalogPreferences = {
  closed?: CatalogSection[];
  favorites?: string[];
  sections?: Partial<Record<string, AppSection>>;
};
export type CatalogEntry = { kind: string; name: string; section: AppSection };

export type CatalogApp = CatalogEntry & {
  /** Tamanho de entrada em colunas × linhas. */
  w: number;
  h: number;
  Content?: ComponentType<{ panel: DashboardPanel }>;
};

export const APP_CATALOG: CatalogApp[] = [
  { kind: 'chart', name: 'Chart', section: 'VISUALIZATIONS', w: 8, h: 8 },
  { kind: 'watchlist', name: 'Watchlist', section: 'CORE', w: 6, h: 8 },
  { kind: 'alerts', name: 'Alerts', section: 'TOOLS', w: 6, h: 6 },
];

export function appsWithCustomEntries(custom: CatalogEntry[] = []): CatalogApp[] {
  return [...APP_CATALOG, ...custom.map(app => ({ ...app, w: 8, h: 8 }))];
}
