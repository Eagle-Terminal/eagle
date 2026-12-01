import { useState } from 'react';
import { HelpCenter, ReferralSettings, SubscriptionSettings } from './AccountPages.tsx';
import { ProfileSettings, ThemeSettings } from './AccountSettings.tsx';
import type { Appearance, Profile } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import type { LocatedDashboard } from './workspace.ts';
import { normalizeSearch, SearchField } from './dashboard/SearchField.tsx';

export const settingsSections = [
  { id: 'profile', label: 'Profile', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2' },
  { id: 'subscription', label: 'Subscription', icon: 'M3 6h18v12H3zM3 10h18m-15 5h4' },
  { id: 'tell-a-friend', label: 'Tell a friend', icon: 'M3 5h18v14H3zM3 6l9 7 9-7' },
  { id: 'themes', label: 'Themes', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18' },
  { id: 'help-center', label: 'Help center', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-12a2.5 2.5 0 1 1 4.2 1.8c-1 .8-1.7 1.4-1.7 2.7m0 3h.01' },
  { id: 'sign-out', label: 'Sign out', icon: 'M11 5H5v14h6m3-7h7m-3-3 3 3-3 3' },
] as const;

export type SettingsSection = typeof settingsSections[number]['id'];

export function SettingsPage({ section, select, appearance, dashboard, dashboards, profile, apply, onThemePreview, onStartTour }: {
  section: SettingsSection;
  select: (section: SettingsSection) => void;
  appearance: Appearance; dashboard?: LocatedDashboard; dashboards: LocatedDashboard[]; profile?: Profile; apply: ApplyAction;
  onThemePreview: (id?: string) => void; onStartTour: () => void;
}) {
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const matches = settingsSections.filter(({ label }) => normalizeSearch(label).includes(search));
  return <div className="settings-page">
    <nav aria-label="Settings" className="settings-sidebar">
      <SearchField label="Search settings" placeholder="Search" value={query} onChange={setQuery} />
      {matches.map(({ id, label, icon }) => <button className="dashboard-link" key={id} type="button"
        aria-current={section === id ? 'page' : undefined} onClick={() => select(id)}>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d={icon} /></svg>{label}
      </button>)}
    </nav>
    <section aria-label={settingsSections.find(({ id }) => id === section)?.label}>
      {section === 'themes' && <ThemeSettings appearance={appearance} dashboard={dashboard} dashboards={dashboards} apply={apply} onPreview={onThemePreview} />}
      {section === 'profile' && <ProfileSettings profile={profile} apply={apply} />}
      {section === 'subscription' && <SubscriptionSettings />}
      {section === 'tell-a-friend' && <ReferralSettings />}
      {section === 'help-center' && <HelpCenter startTour={onStartTour} />}
    </section>
  </div>;
}
