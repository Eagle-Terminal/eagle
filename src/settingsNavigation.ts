export const settingsSections = [
  { id: 'profile', label: 'Profile', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2' },
  { id: 'users', label: 'Users', icon: 'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m6-9a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm12 9v-2a4 4 0 0 0-3-3.9m-3-10a4 4 0 0 1 0 7.8' },
  { id: 'subscription', label: 'Subscription', icon: 'M3 6h18v12H3zM3 10h18m-15 5h4' },
  { id: 'tell-a-friend', label: 'Tell a friend', icon: 'M3 5h18v14H3zM3 6l9 7 9-7' },
  { id: 'help-center', label: 'Help center', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-12a2.5 2.5 0 1 1 4.2 1.8c-1 .8-1.7 1.4-1.7 2.7m0 3h.01' },
  { id: 'sign-out', label: 'Sign out', icon: 'M11 5H5v14h6m3-7h7m-3-3 3 3-3 3' },
] as const;

export type SettingsSection = typeof settingsSections[number]['id'];

export const appPages = { builder: 'Builder', 'public-library': 'Public Library' } as const;
export type AppPage = keyof typeof appPages;
export function isAppPage(value: unknown): value is AppPage {
  return typeof value === 'string' && Object.hasOwn(appPages, value);
}

export type SettingsPageId = Exclude<SettingsSection, 'sign-out'>;

export function isSettingsPageId(value: unknown): value is SettingsPageId {
  return value !== 'sign-out' && settingsSections.some(section => section.id === value);
}
