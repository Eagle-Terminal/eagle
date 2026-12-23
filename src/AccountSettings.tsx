import { useEffect, useRef, useState } from 'react';
import { AccountDialog, currentPlan } from './AccountPages.tsx';
import { profileFields } from './appearance.ts';
import type { Profile } from './appearance.ts';
import type { ApplyAction } from './useWorkspace.ts';
import { hasAccessSession } from './eagleFetch.ts';
import { PasswordSettings } from './access/PasswordSettings.tsx';
import { readAccountProfile, saveAccountProfile, type AccountProfile } from './accountProfile.ts';

const fields = [
  ['name', 'Name', 'text', 'name'],
  ['username', 'Username', 'text', 'username'],
  ['email', 'Email', 'email', 'email'],
  ['phone', 'Phone number', 'tel', 'tel'],
  ['country', 'Country', 'text', 'country-name'],
] as const;

export function ProfileSettings({ profile, apply }: { profile?: Profile; apply: ApplyAction }) {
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
    <ProfileDetails profile={profile} apply={apply} />
    <PasswordSettings />
  </div>;
}

function ProfileDetails({ profile, apply }: { profile?: Profile; apply: ApplyAction }) {
  const [connected] = useState(hasAccessSession);
  const [remote, setRemote] = useState<AccountProfile | 'loading' | 'failed'>('loading');
  const synced = connected && typeof remote === 'object' ? remote : undefined;
  const details = connected ? { ...profile, name: synced?.name, country: synced?.country } : profile;
  const [editing, setEditing] = useState<keyof typeof profileFields>();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const commandId = useRef<string | undefined>(undefined);
  const editButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!connected || remote !== 'loading') return;
    const request = new AbortController();
    void readAccountProfile(request.signal).then(
      profile => { if (!request.signal.aborted) setRemote(profile); },
      () => { if (!request.signal.aborted) setRemote('failed'); },
    );
    return () => request.abort();
  }, [connected, remote]);

  function closeEditor() {
    setEditing(undefined);
    setFailed(false);
    setConflict(false);
    commandId.current = undefined;
    editButton.current?.focus({ preventScroll: true });
  }

  async function save(key: keyof typeof profileFields) {
    if (saving) return;
    const value = connected && key === 'country' ? draft.trim().toUpperCase() : draft.trim();
    if (value === (details?.[key] ?? '')) { closeEditor(); return; }
    setSaving(true);
    setFailed(false);
    try {
      if (connected && (key === 'name' || key === 'country')) {
        if (!synced) return;
        // A retry after a lost response must reuse the original receipt.
        const updated = await saveAccountProfile(synced, key, value, commandId.current ??= crypto.randomUUID());
        if (updated === 'conflict') {
          commandId.current = undefined;
          setConflict(true);
          setRemote('loading');
          return;
        }
        setRemote(updated);
      } else if (!await apply({ type: 'update-profile', changes: { [key]: value } })) {
        setFailed(true);
        return;
      }
      closeEditor();
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  return <fieldset className="settings-card">
    <legend>Personal details</legend>
    {connected && <p className="account-status">Name, Team username and country sync across devices. Other details stay in this browser.</p>}
    {connected && <p className="account-status">Supabase Auth manages your sign-in email. Editing the contact email here only changes this browser.</p>}
    {connected && remote === 'loading' && <p role="status">Loading profile…</p>}
    {connected && remote === 'failed' && <p role="alert">Could not load your profile.{' '}
      <button type="button" className="settings-button" onClick={() => setRemote('loading')}>Retry</button>
    </p>}
    <dl className="profile-details">
      {fields.map(([key, label, type, autoComplete]) => <div key={key}>
        <dt>{connected && key === 'email' ? 'Contact email' : label}</dt>
        <dd>
          <div className="profile-detail-value">
            <span>{details?.[key] || '—'}</span>
            <button type="button" className="settings-button" aria-label={'Edit ' + label} aria-expanded={editing === key}
              ref={editing === key ? editButton : undefined}
              disabled={saving || (connected && !synced && (key === 'name' || key === 'country')) || (conflict && editing !== key)}
              onClick={() => {
                if (editing === key) { closeEditor(); return; }
                setDraft(details?.[key] ?? '');
                commandId.current = undefined;
                setFailed(false);
                setEditing(key);
              }}>Edit</button>
          </div>
          {editing === key && <form className="profile-detail-editor" onSubmit={event => {
            event.preventDefault();
            void save(key);
          }}>
            {connected && key === 'country' && <span className="account-status">Two-letter country code such as PT or BR. Leave blank to clear.</span>}
            <input autoFocus aria-label={label} type={type} autoComplete={connected && key === 'country' ? 'country' : autoComplete}
              maxLength={connected && key === 'country' ? 2 : profileFields[key]}
              pattern={connected && key === 'country' ? '[a-zA-Z]{2}' : undefined} required={connected && key === 'name'}
              value={draft} disabled={saving} onChange={event => {
                commandId.current = undefined;
                setDraft(event.target.value);
                setFailed(false);
              }} />
            {conflict && synced && <p role="alert">Your profile changed elsewhere. Compare the latest value above with your edit before saving.</p>}
            <div className="account-actions">
              <button type="submit" className="settings-button account-primary"
                disabled={saving || (conflict && !synced) || (connected && key === 'name' && !draft.trim())}>
                {conflict ? 'Save my edit' : 'Save'}
              </button>
              <button type="button" className="settings-button" disabled={saving} onClick={closeEditor}>Cancel</button>
            </div>
            {failed && <p role="alert">The profile could not be saved.</p>}
          </form>}
        </dd>
      </div>)}
    </dl>
  </fieldset>;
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
