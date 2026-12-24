import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { accountLocal, accountStorageKey, matchesStorageChange } from '../accountStorage.ts';
import { builderStorageChanged, readWorkspace, type useWorkspace } from '../useWorkspace.ts';
import { workspaceTransport } from './client.ts';
import { openWorkspaceStore } from './workspaceStore.ts';
import { journalCodec, resolveLinkedNotes } from './journalSync.ts';
import { captureCheckpoint } from './backup.ts';
import { continuity } from './continuity.ts';
import { checkedSince, syncEnabled, syncPreference } from './syncPreferences.ts';
import { MissingNoteOwnerError } from './notesProjection.ts';
import { dashboardCodec, exchangeWorkspace, type SyncCodec, type Decision, type WorkspaceResult } from './workspaceSync.ts';

type Status = WorkspaceResult | { state: 'dependency'; message: string } |
  { state: 'paused' | 'builderMissing' | 'missing' | 'offline' | 'limited' | 'full' | 'failed' | 'busy' };
type Controls = {
  enabled: boolean; status: Status; accountId: string; toggle(): void; request(decision?: Decision): void;
};
const Context = createContext<{ workspace: Controls; journal: Controls; builder: Controls } | null>(null);

export function WorkspaceSync({ accountId, workspace, children }: {
  accountId: string; workspace: ReturnType<typeof useWorkspace>; children: ReactNode;
}) {
  // Notes and installed panels may refer to a dashboard arriving at login.
  // Let the first workspace attempt finish, even if it fails or needs a choice.
  const [checked, setChecked] = useState(false);
  const layout = useSyncControls(accountId, workspace, dashboardCodec, { onAttempt: setChecked });
  const wait = layout.enabled && !checked;
  const journal = useSyncControls(accountId, workspace, journalCodec, { wait });
  const builder = useSyncControls(accountId, workspace, 'builder', { wait });
  return <Context value={{ workspace: layout, journal, builder }}>{children}</Context>;
}

function useSyncControls(accountId: string, workspace: ReturnType<typeof useWorkspace>, codec: SyncCodec | 'builder',
  { wait = false, onAttempt }: { wait?: boolean; onAttempt?: (checked: true) => void }): Controls {
  const scope = codec === 'builder' ? codec : codec.scope;
  const enabledKey = syncPreference(scope);
  const checkedKey = 'eagle.sync.' + scope + '.check.v1';
  const [enabled, setEnabled] = useState(() => syncEnabled(enabledKey));
  // The account stays mounted while Access revalidates the same session.
  const [started] = useState(Date.now);
  const [status, setStatus] = useState<Status>({ state: 'pending' });
  const trigger = useRef<(force: boolean, decision?: Decision) => void>(() => {});
  const { state, warning, replaceWorkspace } = workspace;
  const previous = useRef(state);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (matchesStorageChange(event, enabledKey)) setEnabled(syncEnabled(enabledKey));
    };
    setEnabled(syncEnabled(enabledKey));
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [enabledKey]);

  useEffect(() => {
    if (!enabled || warning || wait) return;
    if (!navigator.locks || !globalThis.indexedDB) {
      setStatus({ state: 'failed' });
      onAttempt?.(true);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    let busy = false;
    let again = false;
    let queuedDecision: Decision | undefined;
    let failures = 0;
    let notBefore = 0;
    function later(ms: number) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void run(false), ms);
    }
    function report(status: Status) {
      if (!signal.aborted) setStatus(status);
    }
    async function run(force: boolean) {
      if (signal.aborted || document.hidden) return;
      if (navigator.onLine === false) { report({ state: 'offline' }); onAttempt?.(true); return; }
      if (!force && Date.now() < notBefore) { later(notBefore - Date.now()); return; }
      if (busy) { again = true; return; }
      window.clearTimeout(timer);
      // A choice made during a poll must go through a fresh exchange. The
      // coordinator rechecks both versions before applying that exact choice.
      const decision = queuedDecision;
      queuedDecision = undefined;
      busy = true;
      let delay = 60_000;
      try {
        await navigator.locks.request(accountStorageKey(checkedKey), { signal }, async () => {
          if (!syncEnabled(enabledKey)) return;
          const store = await openWorkspaceStore(accountId, signal, scope);
          try {
            const recent = !force && !decision && checkedSince(checkedKey, started);
            if (!recent && !signal.aborted) {
              // Keep the prompt clickable and in place while checking for updates.
              setStatus(current => current.state === 'conflict' || current.state === 'protected'
                ? current : { state: 'busy' });
            }
            const api = workspaceTransport(signal, scope);
            const epoch = continuity(scope);
            const result = codec === 'builder'
              ? await (await import('./builderSync.ts')).exchangeBuilder(accountId, replaceWorkspace, store, api, signal, decision, recent, epoch.missing)
              : await exchangeWorkspace(accountId, {
              read() {
                signal.throwIfAborted();
                const current = readWorkspace();
                if (current.warning) throw Error('Cannot read this workspace.');
                return { ...current, lostRecords: epoch.missing,
                  checkpoint: () => JSON.stringify(captureCheckpoint(current.saved)) };
              },
              async resolveLinked(local, expected, remote) {
                const journalEnabled = () => syncEnabled(syncPreference('journal')) && syncEnabled(enabledKey);
                if (scope !== 'workspace' || !journalEnabled()) return;
                const checkpoint = JSON.stringify(captureCheckpoint(expected));
                return navigator.locks.request(accountStorageKey('eagle.sync.journal.check.v1'), { signal }, async () => {
                  if (!journalEnabled() || continuity('journal').missing()) return;
                  const journal = await openWorkspaceStore(accountId, signal, 'journal');
                  try {
                    return await resolveLinkedNotes(accountId, local, expected, remote, store, journal,
                      workspaceTransport(signal, 'journal'), (before, next) => journalEnabled() && !signal.aborted
                        ? replaceWorkspace(before, next) : Promise.resolve(false), checkpoint);
                  } finally { journal.close(); }
                });
              },
              replace(expected, next) {
                signal.throwIfAborted();
                return replaceWorkspace(expected, next);
              },
            }, store, api, decision, recent, codec);
            signal.throwIfAborted();
            if (result.state === 'synced') epoch.confirm();
            if (result.state === 'synced' && !recent) accountLocal.setItem(checkedKey, String(Date.now()));
            if (result.state === 'pending') delay = 1500;
            failures = notBefore = 0;
            if (!queuedDecision) report(result);
          } finally { store.close(); }
        });
      } catch (error) {
        if (scope === 'builder' && error instanceof Error && ['MetricDependencyError', 'DuplicateBuilderName'].includes(error.name)) {
          report({ state: 'dependency', message: error.message });
          return;
        }
        if (scope === 'builder' && error instanceof Error && error.name === 'MissingBuilderOwnerError') {
          report({ state: 'builderMissing' });
          return;
        }
        if (error instanceof MissingNoteOwnerError) {
          report({ state: 'missing' });
          return;
        }
        const code = (error as { status?: number })?.status;
        const full = code === 413 || (error instanceof DOMException && error.name === 'QuotaExceededError');
        delay = full ? 120_000 : code === 429 ? 60_000 : Math.min(120_000, 2500 * 2 ** Math.min(failures++, 6));
        notBefore = Date.now() + delay;
        report({ state: full ? 'full' : code === 429 ? 'limited' : 'failed' });
      } finally {
        busy = false;
        const nextDelay = again ? 1500 : delay;
        again = false;
        if (!signal.aborted) {
          onAttempt?.(true);
          if (queuedDecision) void run(false);
          else later(nextDelay);
        }
      }
    }
    trigger.current = (force, decision) => {
      if (decision) {
        queuedDecision = decision;
        report({ state: 'busy' });
      }
      void run(force);
    };
    const wake = () => { notBefore = 0; later(400); };
    const saved = () => { if (!busy) later(1500); else again = true; };
    const storage = (event: StorageEvent) => {
      if (matchesStorageChange(event, 'eagle.builder.v1', 'eagle.library.v1')) saved();
    };
    if (scope === 'builder') {
      window.addEventListener(builderStorageChanged, saved);
      window.addEventListener('storage', storage);
    }
    window.addEventListener('online', wake);
    window.addEventListener('offline', wake);
    document.addEventListener('visibilitychange', wake);
    later(500);
    return () => {
      controller.abort();
      trigger.current = () => {};
      window.clearTimeout(timer);
      window.removeEventListener(builderStorageChanged, saved);
      window.removeEventListener('storage', storage);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [enabled, warning, accountId, replaceWorkspace, enabledKey, checkedKey, scope, codec, wait, onAttempt, started]);

  // Read the latest durable value after a burst. Avoid serializing drawings
  // on every render, pointer movement, or chart zoom event.
  useEffect(() => {
    const changed = previous.current !== state;
    previous.current = state;
    if (!changed || !enabled || warning) return;
    const id = window.setTimeout(() => trigger.current(false), 1500);
    return () => window.clearTimeout(id);
  }, [state, enabled, warning]);

  function toggle() {
    try {
      if (!enabled && (!navigator.locks || !globalThis.indexedDB)) throw Error('Missing local storage.');
      if (!enabled) accountLocal.removeItem(checkedKey);
      accountLocal.setItem(enabledKey, enabled ? '0' : '1');
      setEnabled(!enabled);
      setStatus({ state: 'pending' });
    } catch { setStatus({ state: 'failed' }); }
  }
  return { accountId, enabled, status: warning ? { state: 'paused' } : wait ? { state: 'busy' } : status,
    toggle, request: decision => trigger.current(true, decision) };
}

const messages = {
  linkedConflict: 'A linked note changed on both devices. Keep a backup and reconcile the note before syncing its dashboard or alert.',
  synced: 'Workspace synced', pending: 'Changes pending', offline: 'Offline. Will retry when connected.',
  busy: 'Syncing…', limited: 'Rate limit reached. Retrying shortly.',
  builderMissing: 'Some scripts need dashboards or charts missing here. Sync or restore the workspace before retrying.',
  missing: 'Some notes belong to dashboards or alerts missing here. Sync or restore the workspace before retrying.',
  paused: 'Paused until local storage is available.', full: 'Storage limit reached. Your changes remain local.',
  failed: 'Sync failed. Check your connection and browser storage. Your local workspace is still available.',
  protected: 'Sync blocked to protect local-only items. Move them first, or replace the entire account workspace with this browser’s version. Download a backup first.',
};

export function WorkspaceSyncSettings() {
  const controls = useContext(Context);
  if (!controls) return null;
  return <>
    <SyncSettings controls={controls.workspace} />
    <SyncSettings controls={controls.journal} journal />
    <SyncSettings controls={controls.builder} builder />
  </>;
}

function SyncSettings({ controls, journal = false, builder = false }: { controls: Controls; journal?: boolean; builder?: boolean }) {
  const { enabled, status, toggle, request } = controls;
  const name = builder ? 'Builder' : journal ? 'journal' : 'workspace';
  return <fieldset className="settings-card">
    <legend>{builder ? 'Builder sync' : journal ? 'Journal sync' : 'Workspace sync'}</legend>
    {builder ? <p>Saved scripts, Add Apps and library installations sync privately. Drafts stay on this browser.
      Only Publish shares a script with the community.</p>
      : journal ? <p>Trades, reviews, theses, model books, strategies including code, open positions and notes sync privately.</p>
      : <p>Dashboards, charts, drawings, watchlists, screeners and alert settings sync automatically when you sign in.</p>}
    <div className="account-actions">
      <button type="button" className="settings-button" onClick={toggle}>
        {(enabled ? 'Pause ' : 'Enable ') + name + ' sync'}
      </button>
      {enabled && <button type="button" className="settings-button"
        disabled={status.state === 'busy' || status.state === 'paused'} onClick={() => request()}>Sync {name} now</button>}
    </div>
    {enabled && status.state === 'conflict' ? <div role="alert">
      <p>{status.whole ? (builder ? 'Builder data differs. Choose which full set of private scripts, apps and installations to keep.' :
        journal ? 'Journal data differs. Choose which entire private journal to keep, including positions and notes.' :
        'Two different workspaces. Choose which version to use across devices.') :
        'Both devices edited the same resources. Choose which edits to keep. Other changes will be combined.'}</p>
      {!status.whole && <p>{status.keys.length} conflicting item(s) · {status.keys.slice(0, 3).map(key =>
        (builder || journal) && key.includes('.') ? key.split('.')[1] : key.split('.')[0]).join(', ')}</p>}
      <p>Download a local backup first. Choosing this browser can replace saved changes on the account.</p>
      <div className="account-actions">{(['local', 'remote'] as const).map(choice =>
        <button type="button" key={choice} className="settings-button"
          onClick={() => request({ collision: status, choice })}>
          {choice === 'local' ? 'Keep this browser' : 'Use account version'}
        </button>)}</div>
    </div> : status.state !== 'conflict' && (enabled || status.state === 'failed') && <p role="status">{status.state === 'synced' && builder ? 'Builder synced' :
      journal && status.state === 'synced' ? 'Journal synced' : status.state === 'dependency' ? status.message : messages[status.state]}</p>}
    {enabled && status.state === 'protected' && <button type="button" className="settings-button"
      onClick={() => request({ collision: status.collision, choice: 'local' })}>Replace account workspace with this browser</button>}
  </fieldset>;
}
