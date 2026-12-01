export const themes = ['dark', 'light', 'golden-hour'] as const;
export type Theme = typeof themes[number];
export const dashboardScales = [0.85, 1, 1.15] as const;
export const marketPalettes = {
  Green: ['#86edaa', '#39b773', '#238357'],
  Red: ['#ff989c', '#ec505b', '#a93242'],
  Blue: ['#8bbaff', '#438cf1', '#245cb2'],
  Purple: ['#c5a5ff', '#a573ec', '#7746b2'],
  Orange: ['#ffc57d', '#ed8b2e', '#a85b1a'],
  'Golden Hour Green': ['#cbd98c', '#abbc69', '#8c9f49'],
  'Golden Hour Red': ['#f48a70', '#e86c4d', '#cb503b'],
} as const;
export type DirectionColor = { color: string; bright: boolean };
export type Appearance = {
  theme: Theme; scale: typeof dashboardScales[number]; positive: DirectionColor; negative: DirectionColor;
};
export const defaultAppearance: Appearance = {
  theme: 'dark', scale: 1, positive: { color: marketPalettes.Green[0], bright: false },
  negative: { color: marketPalettes.Red[0], bright: false },
};
const paletteColors = new Set<string>(Object.values(marketPalettes).flat());
export const isTheme = (value: Theme) => themes.includes(value);
export const dashboardScale = (document: Document) => Number(document.documentElement.style.getPropertyValue('--dashboard-scale')) || 1;
export function validAppearance(value: Appearance) {
  return !!value && isTheme(value.theme) && dashboardScales.includes(value.scale) &&
    [value.positive, value.negative].every(entry => entry && paletteColors.has(entry.color) && typeof entry.bright === 'boolean');
}

export const profileFields = { name: 80, username: 40, email: 254, phone: 40 } as const;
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
