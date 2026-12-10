import { ALL_MONTHS, SEASONALITY_ROW, SEASONALITY_STYLES } from './seasonality.ts';
import type { SeasonalityModel, SeasonalityStyle } from './seasonality.ts';

/** A fileira de sazonalidade da watchlist: um gráfico por ativo, no modelo escolhido aqui. */
export const WATCH_SEASONALITY_DIRECTIONS = ['Columns', 'Rows'] as const;
export const WATCH_SEASONALITY_SIZES = ['Small', 'Medium', 'Large'] as const;
/** Quantas colunas, ou quantas linhas quando a grade corre para o lado. */
export const watchSeasonalityTracks = (direction?: string) => direction === 'Rows' ? 4 : 8;

export type WatchSeasonality = {
  model?: SeasonalityModel;
  month?: number;
  style?: SeasonalityStyle;
  direction?: typeof WATCH_SEASONALITY_DIRECTIONS[number];
  size?: typeof WATCH_SEASONALITY_SIZES[number];
  count?: number;
};

const fallback: Required<WatchSeasonality> = {
  model: 'monthly-10y', month: 0, style: 'bars', direction: 'Columns', size: 'Medium', count: 4,
};

/** O que está guardado, com o resto nos valores de sempre; o mês cai no mês corrente. */
export const watchSeasonalityOf = (settings: WatchSeasonality = {}): Required<WatchSeasonality> => ({
  ...fallback, month: new Date().getUTCMonth() + 1,
  ...Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)),
});

export function validWatchSeasonality(value: WatchSeasonality) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (value.model === undefined || SEASONALITY_ROW.includes(value.model)) &&
    (value.style === undefined || SEASONALITY_STYLES.includes(value.style)) &&
    (value.direction === undefined || WATCH_SEASONALITY_DIRECTIONS.includes(value.direction)) &&
    (value.size === undefined || WATCH_SEASONALITY_SIZES.includes(value.size)) &&
    (value.month === undefined || Number.isInteger(value.month) && value.month >= ALL_MONTHS && value.month <= 12) &&
    (value.count === undefined || Number.isInteger(value.count) && value.count >= 1 && value.count <= watchSeasonalityTracks(value.direction));
}
