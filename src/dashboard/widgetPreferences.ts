import { CLOCK_ZONES, MARKETS } from './marketSessions.ts';
import type { ClockZone, MarketId } from './marketSessions.ts';

export const ZOOM_LEVELS = [1.1, 1.25, 1.5, 1.75, 2] as const;
export type ZoomLevel = typeof ZOOM_LEVELS[number];
export type WidgetPreferences = {
  magnifier: boolean;
  fullScreen: boolean;
  marketStatus: boolean;
  market: MarketId;
  timeZone: ClockZone;
  zoom: ZoomLevel;
  clock24: boolean;
  dateDayFirst: boolean;
};
export const DEFAULT_WIDGETS: WidgetPreferences = {
  magnifier: false, fullScreen: false, marketStatus: false, market: 'us', timeZone: 'local', zoom: 1.5, clock24: true, dateDayFirst: true,
};
export function validWidgetPreferences(prefs: unknown): prefs is WidgetPreferences {
  if (!prefs || typeof prefs !== 'object') return false;
  const value = prefs as WidgetPreferences;
  return typeof value.magnifier === 'boolean' && typeof value.fullScreen === 'boolean' && typeof value.marketStatus === 'boolean' && typeof value.clock24 === 'boolean' &&
    typeof value.dateDayFirst === 'boolean' && Object.hasOwn(MARKETS, value.market) && Object.hasOwn(CLOCK_ZONES, value.timeZone) &&
    ZOOM_LEVELS.includes(value.zoom);
}
