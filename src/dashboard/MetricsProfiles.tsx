import { useEffect, useId, useRef, useState } from 'react';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { canCreateMetricsProfile, changeMetricsPreferences, METRICS_PROFILE_LIMIT, METRICS_PROFILE_NAME_LIMIT, METRICS_TEXT_STYLES, metricsPreferences } from './metricsProfilePreferences.ts';
import type { MetricsTextStyle } from './metricsProfilePreferences.ts';

export function MetricsProfiles({ data, update }: { data: MarketData; update: UpdateMarket }) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const profiles = data.metricsProfiles ?? [];
  const selected = data.activeMetricsProfile;
  const preferences = metricsPreferences(data, selected);
  const style = preferences.metricsTextStyle ?? 'standard';

  useEffect(() => {
    if (!open) return;
    const owner = wrapper.current?.ownerDocument;
    if (!owner) return;
    function closeOutside(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    owner.addEventListener('pointerdown', closeOutside);
    return () => owner.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function close(returnFocus = false) {
    if (returnFocus) trigger.current?.focus({ preventScroll: true });
    setOpen(false);
    setCreating(false);
    setName('');
  }

  function choose(profileId: string | undefined) {
    void update(current => profileId === current.activeMetricsProfile ||
      (profileId !== undefined && !current.metricsProfiles?.some(profile => profile.id === profileId))
      ? current : { ...current, activeMetricsProfile: profileId });
    close(true);
  }

  async function createProfile() {
    const profileName = name.trim();
    const profileId = crypto.randomUUID();
    const saved = await update(current => {
      const profiles = current.metricsProfiles ?? [];
      if (!canCreateMetricsProfile(profileName, profiles)) return current;
      const { hiddenFundamentals, metricsAnnual, closedMetricGroups, metricsTextStyle } = metricsPreferences(current, selected);
      const profile = { id: profileId, name: profileName, hiddenFundamentals, metricsAnnual, closedMetricGroups, metricsTextStyle };
      return { ...current, metricsProfiles: [...profiles, profile], activeMetricsProfile: profileId };
    });
    if (saved) {
      setCreating(false);
      setName('');
      trigger.current?.focus({ preventScroll: true });
    }
  }

  return <div className="metrics-profile-selector" ref={wrapper} onMouseEnter={() => setOpen(true)}
    onMouseLeave={event => { if (!event.currentTarget.matches(':focus-within')) close(); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(true); } }}>
    <button ref={trigger} type="button" className="metrics-profile-trigger" aria-label="Metrics profiles" title="Metrics profiles"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(true)}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 5h10M3 8h10M3 11h10M5 3.5v3M10.5 6.5v3M7 9.5v3" /></svg>
    </button>
    {open && <div id={id} className="metrics-profile-popover" role="dialog" aria-label="Saved Metrics profiles">
      <div className="metrics-profile-list" role="group" aria-label="Select a Metrics profile">
        <button type="button" aria-pressed={selected === undefined} onClick={() => choose(undefined)}>Default</button>
        {profiles.map(profile => <button key={profile.id} type="button" title={profile.name} aria-pressed={selected === profile.id}
          onClick={() => choose(profile.id)}>{profile.name}</button>)}
      </div>
      <label className="metrics-profile-style">Text style
        <select value={style} onChange={event => {
          const metricsTextStyle = event.target.value as MetricsTextStyle;
          void update(current => changeMetricsPreferences(current, selected, () => ({ metricsTextStyle })));
        }}>
          {Object.entries(METRICS_TEXT_STYLES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {creating ? <form className="metrics-profile-form" onSubmit={event => { event.preventDefault(); void createProfile(); }}>
        <input autoFocus aria-label="Profile name" placeholder="Profile name" value={name} maxLength={METRICS_PROFILE_NAME_LIMIT}
          onChange={event => setName(event.target.value)} />
        <button type="submit" disabled={!canCreateMetricsProfile(name, profiles)}>Save</button>
      </form> : <button type="button" className="metrics-profile-create" disabled={profiles.length >= METRICS_PROFILE_LIMIT}
        onClick={() => setCreating(true)}>New profile</button>}
    </div>}
  </div>;
}
