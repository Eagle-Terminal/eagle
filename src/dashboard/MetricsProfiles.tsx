import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { PinIcon } from './MarketFlags.tsx';
import type { MarketData, UpdateMarket } from './marketData.ts';
import type { AssetClass } from './metricsProfilePreferences.ts';
import { assetClasses, metricsAssetClass, canCreateMetricsProfile, METRICS_PROFILE_LIMIT, METRICS_PROFILE_NAME_LIMIT } from './metricsProfilePreferences.ts';

export function MetricsProfiles({ data, update, metricLabels, selected, symbol, onChoose, onClassChange }: {
  data: MarketData; update: UpdateMarket; metricLabels: string[]; selected?: string; symbol: string | null;
  onChoose: (id?: string) => void; onClassChange: () => void;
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
    {profiles.some(profile => profile.pinned) && <div className="folder-list market-template-favorites" aria-label="Favorite Metrics templates">
      {profiles.filter(profile => profile.pinned).map(profile => <button key={profile.id} type="button" className="folder-link"
        aria-pressed={selected === profile.id} onClick={() => choose(profile.id)}>{profile.name}</button>)}
    </div>}
    <div className="section-heading">Templates</div>
    <AssetClassTemplates key={symbol ?? ''} symbol={symbol} data={data} update={update} onChange={onClassChange} />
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

function AssetClassTemplates({ data, symbol, update, onChange }: {
  data: MarketData; symbol: string | null; update: UpdateMarket; onChange: () => void;
}) {
  const category = metricsAssetClass(data, symbol);
  const [expanded, setExpanded] = useState(false);
  const [editingAsset, setEditingAsset] = useState(false);
  const [selectedClass, setSelectedClass] = useState<AssetClass>();
  const assetClass = selectedClass ?? category ?? 'Stocks';
  const assigned = data.metricsClassTemplates?.[assetClass];

  return <>
    <button type="button" className="metrics-class-toggle" role="menuitem" tabIndex={-1}
      aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>
      By asset class <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
    </button>
    {expanded && <div className="metrics-class-settings" role="group" aria-label="Templates by asset class">
      <label>Asset class<select aria-label="Template asset class" value={assetClass}
        onChange={event => setSelectedClass(event.target.value as AssetClass)}>
        {assetClasses.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label>Template<select aria-label="Default template for asset class"
        value={assigned === null ? 'default' : assigned === undefined ? '' : 'profile:' + assigned}
        onChange={event => {
          const value = event.target.value;
          onChange();
          void update(current => {
            const metricsClassTemplates = { ...current.metricsClassTemplates };
            if (value) metricsClassTemplates[assetClass] = value === 'default' ? null : value.slice('profile:'.length);
            else delete metricsClassTemplates[assetClass];
            return { ...current, metricsClassTemplates };
          });
        }}>
        <option value="">Use active template</option>
        <option value="default">Default</option>
        {data.metricsProfiles?.map(item => <option key={item.id} value={'profile:' + item.id}>{item.name}</option>)}
      </select></label>
      {symbol && <>
        <button type="button" className="metrics-class-asset" role="menuitem" tabIndex={-1}
          aria-expanded={editingAsset} onClick={() => setEditingAsset(current => !current)}>
          <span>{symbol} · {category ?? 'Unclassified'}</span><span>Edit class</span>
        </button>
        {editingAsset && <label>Class for {symbol}<select aria-label="Current asset class" value={data.assetClasses?.[symbol] ?? ''}
          onChange={event => {
            const value = event.target.value as AssetClass | '';
            onChange();
            setSelectedClass(value || undefined);
            void update(current => {
              const overrides = { ...current.assetClasses };
              if (value) overrides[symbol] = value;
              else delete overrides[symbol];
              return { ...current, assetClasses: overrides };
            });
          }}>
          <option value="">Automatic</option>
          {assetClasses.map(item => <option key={item}>{item}</option>)}
        </select></label>}
      </>}
    </div>}
  </>;
}
