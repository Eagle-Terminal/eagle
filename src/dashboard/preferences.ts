export type DashboardPreference = 'joined' | 'verticalScroll';
export type DashboardPreferences = Partial<Record<DashboardPreference, boolean>>;
export type PreferenceScope = 'page' | 'all';

export const DEFAULT_PREFERENCES: Record<DashboardPreference, boolean> = {
  joined: false, verticalScroll: false,
};

export function validDashboardPreferences(value: unknown): value is DashboardPreferences {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, setting]) => (Object.hasOwn(DEFAULT_PREFERENCES, key) || key === 'clock' || key === 'date') && typeof setting === 'boolean');
}
