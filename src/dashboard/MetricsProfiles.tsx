import { useState } from 'react';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { canCreateMetricsProfile, METRICS_PROFILE_LIMIT, METRICS_PROFILE_NAME_LIMIT, metricsPreferences } from './metricsProfilePreferences.ts';

export function MetricsProfiles({ data, update }: { data: MarketData; update: UpdateMarket }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const profiles = data.metricsProfiles ?? [];
  const selected = data.activeMetricsProfile;

  function choose(profileId: string | undefined) {
    void update(current => profileId === current.activeMetricsProfile ||
      (profileId !== undefined && !current.metricsProfiles?.some(profile => profile.id === profileId))
      ? current : { ...current, activeMetricsProfile: profileId });
  }

  async function createProfile() {
    const profileName = name.trim();
    const profileId = crypto.randomUUID();
    const saved = await update(current => {
      const profiles = current.metricsProfiles ?? [];
      if (!canCreateMetricsProfile(profileName, profiles)) return current;
      const { hiddenFundamentals, metricsAnnual, closedMetricGroups } = metricsPreferences(current, selected);
      const profile = { id: profileId, name: profileName, hiddenFundamentals, metricsAnnual, closedMetricGroups };
      return { ...current, metricsProfiles: [...profiles, profile], activeMetricsProfile: profileId };
    });
    if (saved) {
      setCreating(false);
      setName('');
    }
  }

  return <div className="metrics-profile-settings" role="group" aria-label="Metrics templates">
    <div className="section-heading">Templates</div>
    {creating ? <form className="metrics-profile-form" onSubmit={event => { event.preventDefault(); void createProfile(); }}>
      <input autoFocus aria-label="Profile name" placeholder="Profile name" value={name} maxLength={METRICS_PROFILE_NAME_LIMIT}
        onChange={event => setName(event.target.value)} />
      <button type="submit" disabled={!canCreateMetricsProfile(name, profiles)}>Save</button>
    </form> : <button type="button" role="menuitem" tabIndex={-1} disabled={profiles.length >= METRICS_PROFILE_LIMIT}
      onClick={() => setCreating(true)}>New profile</button>}
    <button type="button" role="menuitemradio" tabIndex={-1} aria-checked={selected === undefined} onClick={() => choose(undefined)}>Default</button>
    {profiles.map(profile => <button key={profile.id} type="button" title={profile.name} role="menuitemradio" tabIndex={-1}
      aria-checked={selected === profile.id} onClick={() => choose(profile.id)}>{profile.name}</button>)}
  </div>;
}
