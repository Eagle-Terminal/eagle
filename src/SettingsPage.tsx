import { useState } from 'react';
import { settingsSections } from './settingsNavigation.ts';
import type { SettingsPageId, SettingsSection } from './settingsNavigation.ts';
import { HelpCenter, ReferralSettings, SubscriptionSettings } from './AccountPages.tsx';
import { ProfileSettings } from './AccountSettings.tsx';
import { MemberAccess } from './access/MemberAccess.tsx';
import { PersistenceSettings } from './persistence/Persistence.tsx';
import type { Profile } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import type { SupportHistory } from './supportHistory.ts';
import { normalizeSearch, SearchField } from './dashboard/SearchField.tsx';

export function SettingsPage({ section, select, profile, supportHistory, apply, onStartTour }: {
  section: SettingsPageId;
  select: (section: SettingsSection) => void;
  profile?: Profile; supportHistory?: SupportHistory; apply: ApplyAction; onStartTour: () => void;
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
      {section === 'profile' && <ProfileSettings profile={profile} apply={apply} />}
      {section === 'profile' && <MemberAccess />}
      {section === 'profile' && <PersistenceSettings />}
      {section === 'subscription' && <SubscriptionSettings />}
      {section === 'tell-a-friend' && <ReferralSettings />}
      {section === 'help-center' && <HelpCenter startTour={onStartTour} history={supportHistory} apply={apply} />}
    </section>
  </div>;
}
