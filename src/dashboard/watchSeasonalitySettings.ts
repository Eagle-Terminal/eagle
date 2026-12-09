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

export const defaultWatchSeasonality: Required<Pick<WatchSeasonality, 'model' | 'style' | 'size' | 'count'>> = {
  model: 'monthly-10y', style: 'bars', size: 'Medium', count: 4,
};

export function validWatchSeasonality(value: WatchSeasonality) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (value.model === undefined || SEASONALITY_ROW.includes(value.model)) &&
    (value.style === undefined || SEASONALITY_STYLES.includes(value.style)) &&
    (value.direction === undefined || WATCH_SEASONALITY_DIRECTIONS.includes(value.direction)) &&
    (value.size === undefined || WATCH_SEASONALITY_SIZES.includes(value.size)) &&
    (value.month === undefined || Number.isInteger(value.month) && value.month >= ALL_MONTHS && value.month <= 12) &&
    (value.count === undefined || Number.isInteger(value.count) && value.count >= 1 && value.count <= watchSeasonalityTracks(value.direction));
}
