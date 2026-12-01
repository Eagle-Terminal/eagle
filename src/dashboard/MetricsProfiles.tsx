import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { PinIcon } from './MarketFlags.tsx';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { canCreateMetricsProfile, METRICS_PROFILE_LIMIT, METRICS_PROFILE_NAME_LIMIT } from './metricsProfilePreferences.ts';

export function MetricsProfiles({ data, update, metricLabels, selected, onChoose }: {
  data: MarketData; update: UpdateMarket; metricLabels: string[]; selected?: string; onChoose: (id?: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement; confirm?: true }>();
  const profiles = data.metricsProfiles ?? [];
  const ordered = [...profiles.filter(profile => profile.pinned), undefined, ...profiles.filter(profile => !profile.pinned)];
  const menuProfile = profiles.find(profile => profile.id === menu?.id);

  function choose(profileId: string | undefined) {
    onChoose(profileId);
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
      const profile = { id: profileId, name: profileName, hiddenFundamentals: [...metricLabels] };
      return { ...current, metricsProfiles: [...profiles, profile], activeMetricsProfile: profileId };
    });
    if (saved) {
      onChoose(profileId);
      setCreating(false);
      setName('');
    }
  }

  function togglePin(profileId: string) {
    void update(current => ({ ...current, metricsProfiles: current.metricsProfiles?.map(profile =>
      profile.id === profileId ? { ...profile, pinned: !profile.pinned } : profile) }));
  }

  function removeProfile(profileId: string) {
    void update(current => ({ ...current, metricsProfiles: current.metricsProfiles?.filter(profile => profile.id !== profileId),
      activeMetricsProfile: current.activeMetricsProfile === profileId ? undefined : current.activeMetricsProfile,
      metricsClassTemplates: current.metricsClassTemplates && Object.fromEntries(Object.entries(current.metricsClassTemplates).filter(([, id]) => id !== profileId)),
    }));
    setMenu(undefined);
  }

  return <div className="metrics-profile-settings" role="group" aria-label="Metrics templates">
    <div className="section-heading">Templates</div>
    {creating ? <form className="market-template-form" onSubmit={event => { event.preventDefault(); void createProfile(); }}>
      <input autoFocus aria-label="Profile name" placeholder="Profile name" value={name} maxLength={METRICS_PROFILE_NAME_LIMIT}
        onChange={event => setName(event.target.value)} />
      <button type="submit" disabled={!canCreateMetricsProfile(name, profiles)}>Save</button>
    </form> : <button type="button" role="menuitem" tabIndex={-1} disabled={profiles.length >= METRICS_PROFILE_LIMIT}
      onClick={() => setCreating(true)}>New profile</button>}
    {ordered.map(profile => {
      const label = profile?.name ?? 'Default';
      return <div key={profile?.id ?? 'default'} className="market-template-row">
        <button type="button" className="market-template-name" title={label} role="menuitemradio" tabIndex={-1}
          aria-checked={selected === profile?.id} onClick={() => choose(profile?.id)}>{label}</button>
        {profile && <>
          <button type="button" className="pin-button" tabIndex={-1} aria-pressed={Boolean(profile.pinned)}
            aria-label={(profile.pinned ? 'Unpin ' : 'Pin ') + label} onClick={() => togglePin(profile.id)}><PinIcon /></button>
          <MoreActionsButton label={'Options for ' + label} expanded={menu?.id === profile.id} onClick={event => {
            setMenu(menu?.id === profile.id ? undefined : { id: profile.id, anchor: event.currentTarget });
          }} />
        </>}
      </div>;
    })}
    {menu && menuProfile && <ActionMenu anchor={menu.anchor} alignEnd dialog={menu.confirm}
      label={menu.confirm ? 'Delete Metrics template' : 'Metrics template options'} onClose={() => setMenu(undefined)}>
      {menu.confirm ? <DeleteForm label={'Confirm deletion of ' + menuProfile.name} confirmLabel="Delete"
        onCancel={() => { setMenu(undefined); menu.anchor.focus({ preventScroll: true }); }} onConfirm={() => removeProfile(menuProfile.id)}>
        <p>Delete “{menuProfile.name}”?</p>
      </DeleteForm> : <button type="button" role="menuitem" tabIndex={-1} className="menu-delete"
        onClick={() => setMenu({ ...menu, confirm: true })}>Delete template</button>}
    </ActionMenu>}
  </div>;
}
