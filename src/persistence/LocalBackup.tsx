import { useRef, useState } from 'react';
import { storageGeneration } from '../accountStorage.ts';
import { openWorkspaceStore } from './workspaceStore.ts';
import { currentBackupIdentity, exportLocalBackup, inspectLocalBackup, maxBackupBytes, restoreLocalBackup,
  type BackupPlan } from './backup.ts';

type Preview = { json: string; plan: BackupPlan; generation: number };

export function LocalBackup() {
  const identity = currentBackupIdentity();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [restored, setRestored] = useState(false);
  if (!identity) return null;

  async function download(previous?: 'workspace' | 'journal' | 'builder') {
    if (!identity || busy) return;
    setError('');
    setBusy(true);
    try {
      const generation = storageGeneration();
      let earlier: string | null = null;
      if (previous) {
        const store = await openWorkspaceStore(identity.actorId, new AbortController().signal, previous);
        try { earlier = await store.recovery(); } finally { store.close(); }
        if (!earlier) { setError('No previous workspace available in this browser.'); return; }
      }
      const snapshot = earlier && JSON.parse(earlier);
      const json = snapshot && Object.hasOwn(snapshot, 'workspace')
        ? await exportLocalBackup(identity, undefined, snapshot)
        : await exportLocalBackup(identity, earlier ?? undefined);
      if (generation !== storageGeneration()) throw Error();
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = (previous ? 'eagle-before-' + previous + '-sync-' : 'eagle-backup-') + new Date().toISOString().slice(0, 10) + '.json';
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch { setError('Could not export a complete backup. Check that you are signed in and local data is readable.'); }
    finally { setBusy(false); }
  }

  async function review(file: File) {
    if (!identity || busy) return;
    setPreview(undefined);
    setError('');
    if (file.size > maxBackupBytes) {
      setError('Choose an Eagle backup of 24 MB or less.');
      return;
    }
    const generation = storageGeneration();
    setBusy(true);
    try {
      const json = await file.text();
      if (generation !== storageGeneration()) throw Error();
      const plan = inspectLocalBackup(identity, json);
      setPreview({ json, plan, generation });
    } catch { setError('Choose a valid Eagle backup for this account and project.'); }
    finally { setBusy(false); }
  }

  async function restore() {
    if (!identity || busy || !preview?.plan.canRestore) return;
    setBusy(true);
    setError('');
    setPreview(undefined);
    try {
      if (preview.generation !== storageGeneration()) throw Error('Your session changed. Choose the backup again.');
      await restoreLocalBackup(identity, preview.json);
      setRestored(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Restore failed. Check local data before trying again.');
    } finally { setBusy(false); }
  }

  const plan = preview?.plan;
  return <fieldset className="settings-card" disabled={busy}>
    <legend>Local backup</legend>
    {restored ? <>
      <p role="status">Backup restored. Reload Eagle before making changes.</p>
      <button type="button" className="settings-button account-primary" onClick={() => window.location.reload()}>Reload Eagle</button>
    </> : !navigator.locks ? <p role="alert">Use a browser with Web Locks to export or restore a backup.</p> : <>
      <p>Save drafts first. Only saved data and failed saves from this browser are included.
        Keep the file private. It can contain your journal, profile and script source code.</p>
      <p>Restore only a trusted file from this account. Close other Eagle tabs before restoring.</p>
      <input hidden ref={input} type="file" accept=".json,application/json" aria-label="Backup file" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void review(file);
      }} />
      {!plan ? <div className="account-actions">
        <button type="button" className="settings-button" onClick={() => void download()}>Download backup</button>
        {globalThis.indexedDB && <button type="button" className="settings-button"
          title="Workspace before the last incoming change, plus current local scripts and preferences"
          onClick={() => void download('workspace')}>Download previous workspace</button>}
        {globalThis.indexedDB && <button type="button" className="settings-button"
          title="Full workspace before the last incoming Journal change, plus current local scripts and preferences"
          onClick={() => void download('journal')}>Download before Journal sync</button>}
        {globalThis.indexedDB && <button type="button" className="settings-button"
          title="Workspace, saved scripts and local library before the last incoming Builder change"
          onClick={() => void download('builder')}>Download before Builder sync</button>}
        <button type="button" className="settings-button" onClick={() => input.current?.click()}>Choose backup</button>
      </div> : <>
        <p role="status">Backup from {new Date(plan.createdAt).toLocaleString()} · {plan.entries} records<br />
          Workspace {plan.workspace ? 'included' : 'absent'} · Local library {plan.library ? 'included' : 'absent'} ·
          {' '}{plan.scripts} scripts · {plan.preferences} preferences · {plan.recovery} failed saves</p>
        {plan.canRestore ? <p>Restore these records in this browser? Reload Eagle afterwards.</p>
          : <p role="alert">{plan.conflicts ? 'Local data already exists. Use a fresh browser profile to avoid overwriting it.'
            : 'This backup has no data to restore.'}</p>}
        <div className="account-actions">
          <button type="button" className="settings-button" onClick={() => setPreview(undefined)}>Cancel</button>
          {plan.canRestore && <button type="button" className="settings-button account-primary" onClick={restore}>Confirm restore</button>}
        </div>
      </>}
      {busy && <p role="status">Working on local backup…</p>}
      {error && <p role="alert">{error}</p>}
    </>}
  </fieldset>;
}
