import { lazy, Suspense, useContext, useState } from 'react';
import { navigationSections } from './settingsNavigation.ts';
import type { NavigationSection, SettingsPageId } from './settingsNavigation.ts';
import { HelpCenter, ReferralSettings, SubscriptionSettings } from './AccountPages.tsx';
import { ProfileSettings } from './AccountSettings.tsx';
import { AccessActor } from './access/actor.ts';
import { UsersPage } from './access/UsersPage.tsx';
import { PersistenceSettings } from './persistence/Persistence.tsx';
import type { Profile } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import type { SupportHistory } from './supportHistory.ts';
import { normalizeSearch, SearchField } from './dashboard/SearchField.tsx';

const Monitor = lazy(async () => ({ default: (await import('./monitor/Monitor.tsx')).Monitor }));

export function SettingsPage({ section, select, profile, supportHistory, apply, onStartTour }: {
  section: SettingsPageId | 'users' | 'monitor';
  select: (section: NavigationSection) => void;
  profile?: Profile; supportHistory?: SupportHistory; apply: ApplyAction; onStartTour: () => void;
}) {
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const sections = navigationSections(useContext(AccessActor));
  const matches = sections.filter(({ label }) => normalizeSearch(label).includes(search));
  return <div className="settings-page">
    <nav aria-label="Settings" className="settings-sidebar">
      <SearchField label="Search settings" placeholder="Search" value={query} onChange={setQuery} />
      {matches.map(({ id, label, icon }) => <button className="dashboard-link" key={id} type="button"
        aria-current={section === id ? 'page' : undefined} onClick={() => select(id)}>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d={icon} /></svg>{label}
      </button>)}
    </nav>
    <section aria-label={sections.find(({ id }) => id === section)?.label}>
      {section === 'profile' && <ProfileSettings profile={profile} apply={apply} />}
      {section === 'profile' && <PersistenceSettings />}
      {section === 'users' && <UsersPage />}
      {section === 'monitor' && <Suspense fallback={<div role="status">Carregando Monitor…</div>}>
        <Monitor />
      </Suspense>}
      {section === 'subscription' && <SubscriptionSettings />}
      {section === 'tell-a-friend' && <ReferralSettings />}
      {section === 'help-center' && <HelpCenter startTour={onStartTour} history={supportHistory} apply={apply} />}
    </section>
  </div>;
}
