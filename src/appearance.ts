export const MARKET_POSITIVE = '#43a047';
export const MARKET_NEGATIVE = '#c62828';

export const themes = ['dark', 'light', 'golden-hour'] as const;
export type Theme = typeof themes[number];
export const dashboardScales = [0.85, 1, 1.15] as const;
export type Appearance = { theme: Theme; scale: typeof dashboardScales[number]; appSounds?: boolean };
export const defaultAppearance: Appearance = { theme: 'dark', scale: 1 };
export const isTheme = (value: Theme) => themes.includes(value);
export const dashboardScale = (document: Document) => Number(document.documentElement.style.getPropertyValue('--dashboard-scale')) || 1;
export function validAppearance(value: Appearance) {
  return !!value && isTheme(value.theme) && dashboardScales.includes(value.scale) &&
    (value.appSounds === undefined || typeof value.appSounds === 'boolean');
}

export const profileFields = { name: 80, username: 40, email: 254, phone: 40, country: 80 } as const;
export type Profile = Partial<Record<keyof typeof profileFields, string>> & { photo?: string };
export function validProfile(profile: Profile) {
  return !!profile && typeof profile === 'object' && !Array.isArray(profile) &&
    Object.entries(profile).every(([key, value]) => typeof value === 'string' && (key === 'photo'
      ? value.length <= 160_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value)
      : Object.hasOwn(profileFields, key) && value.length <= profileFields[key as keyof typeof profileFields]));
}

export const tickerSpeeds = { slow: 22, normal: 40, fast: 70 } as const;
export type TickerSettings = { enabled: boolean; paused?: boolean; speed?: keyof typeof tickerSpeeds;
  source?: { dashboardId: string; listId: string }; };
export function validTickerSettings(value: TickerSettings) {
  return !!value && typeof value.enabled === 'boolean' && (value.paused === undefined || typeof value.paused === 'boolean') &&
    (value.speed === undefined || Object.hasOwn(tickerSpeeds, value.speed)) && (value.source === undefined ||
      !!value.source && typeof value.source.dashboardId === 'string' && !!value.source.dashboardId &&
      typeof value.source.listId === 'string' && !!value.source.listId);
}
