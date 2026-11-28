import type { ComponentType } from 'react';
import type { DashboardPanel } from '../workspace.ts';

export type CatalogApp = {
  kind: string;
  name: string;
  /** Tamanho de entrada, em colunas × linhas (valores de referência do README do motor). */
  w: number;
  h: number;
  /** Conteúdo do painel. Sem ele, o painel mostra um espaço reservado. */
  Content?: ComponentType<{ panel: DashboardPanel }>;
};

/** Catálogo de Add Apps. Para um painel novo, acrescente uma entrada aqui; `kind` é o que fica salvo. */
export const APP_CATALOG: CatalogApp[] = [
  { kind: 'chart', name: 'Chart', w: 8, h: 8 },
  { kind: 'watchlist', name: 'Watchlist', w: 6, h: 8 },
  { kind: 'alerts', name: 'Alerts', w: 6, h: 6 },
];

export function catalogApp(kind: string) {
  return APP_CATALOG.find(app => app.kind === kind);
}
