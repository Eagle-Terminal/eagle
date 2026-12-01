import { useState } from 'react';
import { dashboardScales, defaultAppearance, marketPalettes, profileFields, themes } from './appearance.ts';
import type { Appearance, DirectionColor, Profile, Theme } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import { MARKETS_DASHBOARD_ID } from './workspace.ts';
import type { LocatedDashboard } from './workspace.ts';

const themeNames: Record<Theme, string> = { dark: 'Black', light: 'White', 'golden-hour': 'Golden Hour' };

export function ThemeSettings({ appearance = defaultAppearance, dashboard, dashboards, apply, onPreview }: {
  appearance?: Appearance; dashboard?: LocatedDashboard; dashboards: LocatedDashboard[]; apply: ApplyAction; onPreview: (id?: string) => void;
}) {
  const [selected, setSelected] = useState(dashboard?.id ?? dashboards.find(item => item.id === MARKETS_DASHBOARD_ID)?.id ?? dashboards[0]?.id ?? '');
  const target = dashboards.find(item => item.id === selected);
  const update = (changes: Partial<Appearance>) => void apply({ type: 'update-appearance', changes });

  return <div className="settings-content">
    <fieldset className="settings-card">
      <legend>Dashboard theme</legend>
      <label>Default theme<select value={appearance.theme} onChange={event => {
        onPreview();
        update({ theme: event.target.value as Theme });
      }}>
        {themes.map(theme => <option key={theme} value={theme}>{themeNames[theme]}</option>)}
      </select></label>
      <label>Dashboard<select value={selected} onChange={event => {
        setSelected(event.target.value);
        onPreview(event.target.value);
      }} disabled={!dashboards.length}>
        {dashboards.map(item => <option key={item.id} value={item.id}>{item.folderName ? item.folderName + ' · ' : ''}{item.name}</option>)}
      </select></label>
      <label>{target ? 'Theme for ' + target.name : 'Dashboard theme'}<select value={target?.theme ?? ''} disabled={!target}
        onChange={event => {
          if (!target) return;
          const theme = (event.target.value || undefined) as Theme | undefined;
          onPreview(target.id);
          void apply({ type: 'set-dashboard-theme', id: target.id, folderId: target.folderId, theme });
        }}>
        <option value="">Use default ({themeNames[appearance.theme]})</option>
        {themes.map(theme => <option key={theme} value={theme}>{themeNames[theme]}</option>)}
      </select></label>
      <label>Dashboard size<select value={appearance.scale}
        onChange={event => update({ scale: Number(event.target.value) as Appearance['scale'] })}>
        {dashboardScales.map((scale, index) => <option key={scale} value={scale}>{['Small', 'Normal', 'Large'][index]} ({scale * 100}%)</option>)}
      </select></label>
    </fieldset>
    <div className="market-color-settings">
      <MarketColor title="Gains" value={appearance.positive} onChange={positive => update({ positive })} />
      <MarketColor title="Losses" value={appearance.negative} onChange={negative => update({ negative })} />
    </div>
  </div>;
}

function MarketColor({ title, value, onChange }: { title: string; value: DirectionColor; onChange: (value: DirectionColor) => void }) {
  return <fieldset className="settings-card">
    <legend>{title}</legend>
    {Object.entries(marketPalettes).map(([name, shades]) => <div className="settings-swatches" role="group" aria-label={name} key={name}>
      <span>{name}</span>
      {shades.map((color, index) => <button key={color} type="button" className="settings-swatch"
        aria-label={title + ' · ' + name + ' · shade ' + (index + 1)} title={color}
        aria-pressed={value.color === color} style={{ backgroundColor: color }}
        onClick={() => onChange({ ...value, color })} />)}
    </div>)}
    <label>Intensity<select value={value.bright ? 'bright' : 'normal'}
      onChange={event => onChange({ ...value, bright: event.target.value === 'bright' })}>
      <option value="normal">Normal</option><option value="bright">Bright</option>
    </select></label>
  </fieldset>;
}

const fields = [
  ['name', 'Name', 'text', 'name'],
  ['username', 'Username', 'text', 'username'],
  ['email', 'Email', 'email', 'email'],
  ['phone', 'Phone number', 'tel', 'tel'],
] as const;

export function ProfileSettings({ profile, apply }: { profile?: Profile; apply: ApplyAction }) {
  const [draft, setDraft] = useState<Profile>(profile ?? {});
  const [message, setMessage] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);

  async function upload(file: File) {
    setUploading(true);
    setPhotoError('');
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) throw Error();
      const image = await createImageBitmap(file);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 192;
        const context = canvas.getContext('2d');
        if (!context) throw Error();
        const size = Math.min(image.width, image.height);
        context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 192, 192);
        const photo = canvas.toDataURL('image/jpeg', 0.85);
        if (await apply({ type: 'update-profile', changes: { photo } })) setDraft(current => ({ ...current, photo }));
        else throw Error();
      } finally { image.close(); }
    } catch { setPhotoError('Choose a JPEG, PNG or WebP image up to 10 MB.'); }
    finally { setUploading(false); }
  }

  return <div className="settings-content">
    <fieldset className="settings-card">
      <legend>Profile photo</legend>
      <div className="profile-photo-row">
        {profile?.photo && <img className="profile-photo-preview" src={profile.photo} alt="Profile photo" />}
        <label>Upload photo<input disabled={uploading} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (file) void upload(file);
          event.currentTarget.value = '';
        }} /></label>
        {profile?.photo && <button className="settings-button" type="button" disabled={uploading}
          onClick={() => void apply({ type: 'update-profile', changes: { photo: undefined } })}>Remove photo</button>}
      </div>
      {photoError && <p role="alert">{photoError}</p>}
    </fieldset>
    <form onSubmit={async event => {
      event.preventDefault();
      const changes = Object.fromEntries(fields.map(([key]) => [key, draft[key]?.trim() ?? '']));
      setMessage(await apply({ type: 'update-profile', changes }) ? 'Profile saved.' : 'The profile could not be saved.');
    }}>
      <fieldset className="settings-card">
        <legend>Personal details</legend>
        {fields.map(([key, label, type, autoComplete]) => <label key={key}>{label}<input
          type={type} autoComplete={autoComplete} maxLength={profileFields[key]} value={draft[key] ?? ''}
          onChange={event => {
            const value = event.target.value;
            setDraft(current => ({ ...current, [key]: value }));
            setMessage('');
          }} /></label>)}
        <button type="submit" className="settings-button">Save profile</button>
        {message && <p role="status">{message}</p>}
      </fieldset>
    </form>
    <fieldset className="settings-card">
      <legend>Password</legend>
      <button type="button" className="settings-button" disabled>Change password</button>
      <p>Available when account sign-in is connected.</p>
    </fieldset>
  </div>;
}
