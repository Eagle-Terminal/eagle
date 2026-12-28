import type { Actor } from './access/actor.ts';
import { hasAccessSession } from './eagleFetch.ts';

export const settingsSections = [
  { id: 'profile', label: 'Profile', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2' },
  { id: 'subscription', label: 'Subscription', icon: 'M3 6h18v12H3zM3 10h18m-15 5h4' },
  { id: 'tell-a-friend', label: 'Tell a friend', icon: 'M3 5h18v14H3zM3 6l9 7 9-7' },
  { id: 'help-center', label: 'Help center', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-12a2.5 2.5 0 1 1 4.2 1.8c-1 .8-1.7 1.4-1.7 2.7m0 3h.01' },
  { id: 'sign-out', label: 'Sign out', icon: 'M11 5H5v14h6m3-7h7m-3-3 3 3-3 3' },
] as const;

export type SettingsSection = typeof settingsSections[number]['id'];

// Admin views are never workspace sections. Released versions of Eagle reject a whole
// saved workspace that contains a section they do not know, so App keeps this
// page in memory and isSettingsPageId must continue to refuse it.
const usersSection = { id: 'users', label: 'Users', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-7 9v-1.5A4.5 4.5 0 0 1 6.5 14h5a4.5 4.5 0 0 1 4.5 4.5V20m0-15.7a3.5 3.5 0 0 1 0 6.4m2.5 3.6a4.5 4.5 0 0 1 3.5 4.2V20' } as const;
const monitorSection = { id: 'monitor', label: 'API Monitor', icon: 'M3 4h18v14H3zM8 21h8M3 11h5l2-4 4 8 2-4h5' } as const;
export type NavigationSection = SettingsSection | typeof usersSection.id | typeof monitorSection.id;

// Presentation only. The API authorizes every listing and change again.
export function managesUsers(actor: Actor | null) {
  return actor?.role === 'owner' || actor?.role === 'admin';
}

export function navigationSections(actor: Actor | null) {
  return managesUsers(actor) && hasAccessSession()
    ? [settingsSections[0], usersSection, monitorSection, ...settingsSections.slice(1)] : settingsSections;
}

export const appPages = { builder: 'Builder', 'public-library': 'Public Library' } as const;
export type AppPage = keyof typeof appPages;
export function isAppPage(value: unknown): value is AppPage {
  return typeof value === 'string' && Object.hasOwn(appPages, value);
}

export type SettingsPageId = Exclude<SettingsSection, 'sign-out'>;

export function isSettingsPageId(value: unknown): value is SettingsPageId {
  return value !== 'sign-out' && settingsSections.some(section => section.id === value);
}
