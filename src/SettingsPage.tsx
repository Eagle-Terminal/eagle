import { useState } from 'react';
import { settingsSections } from './settingsNavigation.ts';
import type { SettingsPageId, SettingsSection } from './settingsNavigation.ts';
import { HelpCenter, ReferralSettings, SubscriptionSettings } from './AccountPages.tsx';
import { ProfileSettings, ThemeSettings } from './AccountSettings.tsx';
import type { Appearance, Profile } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import type { LocatedDashboard } from './workspace.ts';
import { normalizeSearch, SearchField } from './dashboard/SearchField.tsx';

export function SettingsPage({ section, select, appearance, dashboard, dashboards, profile, apply, onThemePreview, onStartTour }: {
  section: SettingsPageId;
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
