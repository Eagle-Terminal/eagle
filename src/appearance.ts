export const themes = ['dark', 'light', 'golden-hour'] as const;
export type Theme = typeof themes[number];
export const dashboardScales = [0.85, 1, 1.15] as const;
export const marketPalettes = {
  Green: [
    '#86edaa', '#77e29f', '#67d794', '#58cd89', '#48c27e', '#39b773',
    '#35ae6e', '#32a66a', '#2e9d65', '#2a9460', '#278c5c', '#238357',
  ],
  Red: [
    '#ff989c', '#fb8a8f', '#f77b82', '#f46d75', '#f05e68', '#ec505b',
    '#e14b57', '#d64653', '#cb414f', '#bf3c4a', '#b43746', '#a93242',
  ],
  Blue: [
    '#8bbaff', '#7db1fc', '#6ea8f9', '#609ef7', '#5195f4', '#438cf1',
    '#3e84e7', '#397cdc', '#3474d2', '#2e6cc7', '#2964bd', '#245cb2',
  ],
  Purple: [
    '#c5a5ff', '#bf9bfb', '#b891f7', '#b287f4', '#ab7df0', '#a573ec',
    '#9d6ce2', '#9664d9', '#8e5dcf', '#8655c5', '#7f4ebc', '#7746b2',
  ],
  Orange: [
    '#ffc57d', '#fbb96d', '#f8ae5d', '#f4a24e', '#f1973e', '#ed8b2e',
    '#e2832b', '#d67b27', '#cb7324', '#bf6b21', '#b4631d', '#a85b1a',
  ],
  'Golden Hour Green': [
    '#cbd98c', '#c5d385', '#becd7e', '#b8c877', '#b1c270', '#abbc69',
    '#a6b764', '#a1b25e', '#9cae59', '#96a954', '#91a44e', '#8c9f49',
  ],
  'Golden Hour Red': [
    '#f48a70', '#f28469', '#ef7e62', '#ed785b', '#ea7254', '#e86c4d',
    '#e3674a', '#de6347', '#da5e44', '#d55941', '#d0553e', '#cb503b',
  ],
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
