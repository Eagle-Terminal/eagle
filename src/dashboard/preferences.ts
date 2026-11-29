export const DASHBOARD_WIDGETS = [
  { key: 'clock', label: 'Clock' },
  { key: 'date', label: 'Date' },
] as const;

export type DashboardWidget = typeof DASHBOARD_WIDGETS[number]['key'];
export type DashboardPreference = 'joined' | 'verticalScroll' | DashboardWidget;
export type DashboardPreferences = Partial<Record<DashboardPreference, boolean>>;
export type PreferenceScope = 'page' | 'all';

export const DEFAULT_PREFERENCES: Record<DashboardPreference, boolean> = {
  joined: false, verticalScroll: false, clock: false, date: false,
};

export function validDashboardPreferences(value: unknown): value is DashboardPreferences {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, setting]) => Object.hasOwn(DEFAULT_PREFERENCES, key) && typeof setting === 'boolean');
}
