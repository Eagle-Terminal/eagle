import { CLOCK_ZONES, MARKETS } from './marketSessions.ts';
import type { ClockZone, MarketId } from './marketSessions.ts';

export const ZOOM_LEVELS = [1.1, 1.25, 1.5, 1.75, 2] as const;
export type ZoomLevel = typeof ZOOM_LEVELS[number];
export type WidgetPreferences = {
  magnifier: boolean;
  fullScreen: boolean;
  marketStatus: boolean;
  marketSound?: boolean;
  market: MarketId;
  timeZone: ClockZone;
  zoom: ZoomLevel;
  lensSize?: 156 | 200 | 240;
};
export const DEFAULT_WIDGETS: WidgetPreferences = {
  magnifier: false, fullScreen: false, marketStatus: false, marketSound: true, market: 'us', timeZone: 'local', zoom: 1.5,
};
export function validWidgetPreferences(prefs: unknown): prefs is WidgetPreferences {
  if (!prefs || typeof prefs !== 'object') return false;
  const value = prefs as WidgetPreferences;
  return typeof value.magnifier === 'boolean' && typeof value.fullScreen === 'boolean' && typeof value.marketStatus === 'boolean' &&
    (value.marketSound === undefined || typeof value.marketSound === 'boolean') &&
    Object.hasOwn(MARKETS, value.market) && Object.hasOwn(CLOCK_ZONES, value.timeZone) &&
    ZOOM_LEVELS.includes(value.zoom) && (value.lensSize === undefined || [156, 200, 240].includes(value.lensSize));
}
