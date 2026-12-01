import { useEffect, useRef, useState } from 'react';
import { AccountDialog, currentPlan } from './AccountPages.tsx';
import { ActionMenu } from './ActionMenu.tsx';
import { dashboardScales, defaultAppearance, marketPalettes, profileFields, themes } from './appearance.ts';
import type { Appearance, DirectionColor, Profile, Theme } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import { MARKETS_DASHBOARD_ID } from './workspace.ts';
import type { LocatedDashboard } from './workspace.ts';

const themeNames: Record<Theme, string> = { dark: 'Black', light: 'White', 'golden-hour': 'Golden Hour' };

export function ThemeSettings({ appearance = defaultAppearance, dashboard, dashboards, apply, onPreview }: {
  appearance?: Appearance; dashboard?: LocatedDashboard; dashboards: LocatedDashboard[]; apply: ApplyAction; onPreview: (id?: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState(() => {
    const current = dashboard ?? dashboards.find(item => item.id === MARKETS_DASHBOARD_ID) ?? dashboards[0];
    return current ? [current.id] : [];
  });
  const selected = dashboards.filter(item => selectedIds.includes(item.id));
  const savedTheme = selected[0]?.theme ?? '';
  const theme = selected.every(item => (item.theme ?? '') === savedTheme) ? savedTheme : 'mixed';
  const activePage = dashboard ?? selected[0];
  const update = (changes: Partial<Appearance>) => void apply({ type: 'update-appearance', changes });
  function applyPageTheme(ids: string[], theme?: Theme) {
    if (!ids.length) return;
    onPreview(dashboard && ids.includes(dashboard.id) ? dashboard.id : ids[0]);
    void apply({ type: 'set-dashboard-themes', ids, theme });
  }

  return <div className="settings-content theme-settings">
    <fieldset className="settings-card">
      <legend>Dashboard theme</legend>
      <label>Default theme<select value={appearance.theme} onChange={event => {
        onPreview();
        update({ theme: event.target.value as Theme });
      }}>
        {themes.map(option => <option key={option} value={option}>{themeNames[option]}</option>)}
      </select></label>
      {activePage?.theme && <>
        <p>{activePage.name} uses {themeNames[activePage.theme]}.</p>
        <button type="button" className="settings-button" onClick={() => applyPageTheme([activePage.id])}>
          Use default for {activePage.name}
        </button>
      </>}
    </fieldset>

    <fieldset className="settings-card">
      <legend>Size</legend>
      <label>Dashboard size<select value={appearance.scale}
        onChange={event => update({ scale: Number(event.target.value) as Appearance['scale'] })}>
        {dashboardScales.map((scale, index) => <option key={scale} value={scale}>{['Small', 'Normal', 'Large'][index]} ({scale * 100}%)</option>)}
      </select></label>
    </fieldset>

    <fieldset className="settings-card theme-pages">
      <legend>Theme by page</legend>
      <div className="theme-pages-form">
        <div className="theme-pages-list" role="group" aria-label="Pages">
          {dashboards.map(item => <label key={item.id}>
            <input type="checkbox" checked={selectedIds.includes(item.id)} onChange={event => {
              const checked = event.target.checked;
              setSelectedIds(current => checked ? [...current, item.id] : current.filter(id => id !== item.id));
            }} />
            <span>{item.name}{item.folderName && item.folderName !== item.name ? ' · ' + item.folderName : ''}</span>
            <small>{item.theme ? themeNames[item.theme] : 'Default (' + themeNames[appearance.theme] + ')'}</small>
          </label>)}
          {!dashboards.length && <p>No dashboards yet.</p>}
        </div>
        <label>Page theme<select value={theme} disabled={!selected.length}
            onChange={event => applyPageTheme(selected.map(item => item.id), (event.target.value || undefined) as Theme | undefined)}>
            <option value="mixed" disabled>Choose a theme</option>
            <option value="">Use default ({themeNames[appearance.theme]})</option>
            {themes.map(option => <option key={option} value={option}>{themeNames[option]}</option>)}
        </select></label>
      </div>
    </fieldset>

    <MarketColor title="Gains" value={appearance.positive} onChange={positive => update({ positive })} />
    <MarketColor title="Losses" value={appearance.negative} onChange={negative => update({ negative })} />
  </div>;
}

type ColorFamily = keyof typeof marketPalettes;

function MarketColor({ title, value, onChange }: { title: string; value: DirectionColor; onChange: (value: DirectionColor) => void }) {
  const families = Object.keys(marketPalettes) as ColorFamily[];
  const currentFamily = families.find(name => (marketPalettes[name] as readonly string[]).includes(value.color)) ?? 'Green';
  const [family, setFamily] = useState<ColorFamily>(currentFamily);
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  return <fieldset className="settings-card">
    <legend>{title}</legend>
    <button type="button" className="settings-button settings-color-picker" aria-label={'Choose ' + title.toLowerCase() + ' color'}
      aria-haspopup="dialog" aria-expanded={Boolean(anchor)} onClick={event => {
        setFamily(currentFamily);
        setAnchor(anchor ? undefined : event.currentTarget);
      }}>
      <span className="settings-swatch" aria-hidden="true" style={{ backgroundColor: value.color }} />
      <span>{currentFamily}</span>
    </button>
    {anchor && <ActionMenu anchor={anchor} dialog label={title + ' palette'} onClose={() => setAnchor(undefined)}>
      <div className="settings-palette">
        <label>Color<select aria-label={title + ' color family'} value={family} onChange={event => setFamily(event.target.value as ColorFamily)}>
          {families.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <div className="settings-swatches" role="group" aria-label={family}>
          {marketPalettes[family].map((color, index) => <button key={color} type="button" className="settings-swatch"
            aria-label={title + ' · ' + family + ' · shade ' + (index + 1)} title={color}
            aria-pressed={value.color === color} style={{ backgroundColor: color }} onClick={() => {
              onChange({ ...value, color });
              setAnchor(undefined);
              anchor.focus({ preventScroll: true });
            }} />)}
        </div>
        <label>Intensity<select value={value.bright ? 'bright' : 'normal'}
          onChange={event => onChange({ ...value, bright: event.target.value === 'bright' })}>
          <option value="normal">Normal</option><option value="bright">Bright</option>
        </select></label>
      </div>
    </ActionMenu>}
  </fieldset>;
}

const fields = [
  ['name', 'Name', 'text', 'name'],
  ['username', 'Username', 'text', 'username'],
  ['email', 'Email', 'email', 'email'],
  ['phone', 'Phone number', 'tel', 'tel'],
  ['country', 'Country', 'text', 'country-name'],
] as const;

export function ProfileSettings({ profile, apply }: { profile?: Profile; apply: ApplyAction }) {
  const [draft, setDraft] = useState<Profile>(profile ?? {});
  const [message, setMessage] = useState('');
  return <div className="settings-content">
    <ProfilePhoto photo={profile?.photo} apply={apply} />
    <fieldset className="settings-card">
      <legend>Subscription</legend>
      <p>Current plan <strong className="current-plan-label">{currentPlan}</strong></p>
    </fieldset>
    <fieldset className="settings-card">
      <legend>Language</legend>
      <div className="account-actions" role="group" aria-label="Profile language">
        <button type="button" className="settings-button account-primary" aria-pressed="true">English</button>
        <button type="button" className="settings-button" disabled>Spanish</button>
        <button type="button" className="settings-button" disabled>Portuguese</button>
      </div>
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

function ProfilePhoto({ photo, apply }: { photo?: string; apply: ApplyAction }) {
  const [file, setFile] = useState<File>();
  const [error, setError] = useState('');
  return <fieldset className="settings-card">
    <legend>Profile photo</legend>
    <div className="profile-photo-row">
      <div className="profile-photo-preview">
        {photo ? <img src={photo} alt="Profile photo" /> : <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor">
          <circle cx="10" cy="7" r="3" /><path d="M4.3 16a5.7 4.3 0 0 1 11.4 0" />
        </svg>}
      </div>
      <div className="profile-photo-controls">
        <label>Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const image = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!image) return;
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(image.type) || image.size > 10 * 1024 * 1024) {
            setError('Choose a JPEG, PNG or WebP image up to 10 MB.');
            return;
          }
          setError('');
          setFile(image);
        }} /></label>
        {photo && <button className="settings-button" type="button"
          onClick={() => void apply({ type: 'update-profile', changes: { photo: undefined } })}>Remove photo</button>}
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {file && <PhotoCrop file={file} onClose={() => setFile(undefined)}
      save={photo => apply({ type: 'update-profile', changes: { photo } })} />}
  </fieldset>;
}

const cropSize = 256;

function PhotoCrop({ file, onClose, save }: { file: File; onClose: () => void; save: (photo: string) => Promise<boolean> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<ImageBitmap>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [crop, setCrop] = useState({ zoom: 1, horizontal: 50, vertical: 50 });
  useEffect(() => {
    let closed = false;
    let bitmap: ImageBitmap | undefined;
    void (async () => {
      try {
        bitmap = await createImageBitmap(file);
        if (closed) bitmap.close();
        else setImage(bitmap);
      } catch {
        if (!closed) setError('The selected photo could not be opened.');
      }
    })();
    return () => { closed = true; bitmap?.close(); };
  }, [file]);
  useEffect(() => {
    if (!image) return;
    const context = canvas.current?.getContext('2d');
    if (!context) { setError('The photo could not be prepared.'); return; }
    const size = Math.min(image.width, image.height) / crop.zoom;
    context.clearRect(0, 0, cropSize, cropSize);
    context.drawImage(image, (image.width - size) * crop.horizontal / 100, (image.height - size) * crop.vertical / 100,
      size, size, 0, 0, cropSize, cropSize);
  }, [crop, image]);

  return <AccountDialog title="Frame your photo" onCancel={() => { if (!saving) onClose(); }}>
    <canvas ref={canvas} className="profile-photo-preview" width={cropSize} height={cropSize} aria-label="Cropped photo preview" />
    {image && <div className="photo-crop-controls">
      {([['zoom', 'Zoom', 1, 3, 0.05], ['horizontal', 'Horizontal position', 0, 100, 1],
        ['vertical', 'Vertical position', 0, 100, 1]] as const).map(([field, label, min, max, step]) =>
        <label key={field}>{label}<input type="range" min={min} max={max} step={step} disabled={saving} value={crop[field]}
          onChange={event => setCrop({ ...crop, [field]: event.currentTarget.valueAsNumber })} /></label>)}
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="account-actions">
      <button type="button" className="settings-button" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="settings-button account-primary" disabled={!image || Boolean(error) || saving} onClick={async () => {
        if (!canvas.current) return;
        setSaving(true);
        try {
          if (await save(canvas.current.toDataURL('image/jpeg', 0.85))) { onClose(); return; }
          setError('The profile photo could not be saved.');
        } catch { setError('The profile photo could not be saved.'); }
        setSaving(false);
      }}>Save photo</button>
    </div>
  </AccountDialog>;
}
