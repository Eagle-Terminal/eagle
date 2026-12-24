import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { accountLocal, accountStorageKey, matchesStorageChange } from '../accountStorage.ts';
import { readWorkspace, type useWorkspace } from '../useWorkspace.ts';
import { workspaceTransport } from './client.ts';
import { openWorkspaceStore } from './workspaceStore.ts';
import { exchangeWorkspace, type Decision, type WorkspaceResult } from './workspaceSync.ts';

const enabledKey = 'eagle.sync.workspace.enabled.v1';
const checkedKey = 'eagle.sync.workspace.check.v1';
type Status = WorkspaceResult | { state: 'paused' | 'offline' | 'limited' | 'full' | 'failed' | 'busy' };
type Controls = {
  enabled: boolean; status: Status; accountId: string; toggle(): void; request(decision?: Decision): void;
};
const Context = createContext<Controls | null>(null);
function enabledHere() {
  try { return accountLocal.getItem(enabledKey) === '1'; } catch { return false; }
}

export function WorkspaceSync({ accountId, workspace, children }: {
  accountId: string; workspace: ReturnType<typeof useWorkspace>; children: ReactNode;
}) {
  const [enabled, setEnabled] = useState(enabledHere);
  const [status, setStatus] = useState<Status>({ state: 'pending' });
  const trigger = useRef<(force: boolean, decision?: Decision) => void>(() => {});
  const { state, warning, replaceWorkspace } = workspace;
  const previous = useRef(state);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (matchesStorageChange(event, enabledKey)) setEnabled(enabledHere());
    };
    setEnabled(enabledHere());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!enabled || warning) return;
    if (!navigator.locks || !globalThis.indexedDB) { setStatus({ state: 'failed' }); return; }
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
      if (navigator.onLine === false) { report({ state: 'offline' }); return; }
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
          if (!enabledHere()) return;
          const store = await openWorkspaceStore(accountId, signal);
          try {
            const elapsed = Date.now() - Number(accountLocal.getItem(checkedKey));
            const recent = !force && !decision && elapsed >= 0 && elapsed < 55_000;
            if (!recent && !signal.aborted) {
              // Keep the prompt clickable and in place while checking for updates.
              setStatus(current => current.state === 'conflict' || current.state === 'protected'
                ? current : { state: 'busy' });
            }
            const result = await exchangeWorkspace(accountId, {
              read() {
                signal.throwIfAborted();
                const current = readWorkspace();
                if (current.warning) throw Error('Cannot read this workspace.');
                return current;
              },
              replace(expected, next) {
                signal.throwIfAborted();
                return replaceWorkspace(expected, next);
              },
            }, store, workspaceTransport(signal), decision, recent);
            signal.throwIfAborted();
            if (result.state === 'synced' && !recent) accountLocal.setItem(checkedKey, String(Date.now()));
            if (result.state === 'pending') delay = 1500;
            failures = notBefore = 0;
            if (!queuedDecision) report(result);
          } finally { store.close(); }
        });
      } catch (error) {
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
    window.addEventListener('online', wake);
    window.addEventListener('offline', wake);
    document.addEventListener('visibilitychange', wake);
    later(500);
    return () => {
      controller.abort();
      trigger.current = () => {};
      window.clearTimeout(timer);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [enabled, warning, accountId, replaceWorkspace]);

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
      accountLocal.setItem(enabledKey, enabled ? '0' : '1');
      setEnabled(!enabled);
      setStatus({ state: 'pending' });
    } catch { setStatus({ state: 'failed' }); }
  }
  return <Context value={{ accountId, enabled, status: warning ? { state: 'paused' } : status,
    toggle, request: decision => trigger.current(true, decision) }}>{children}</Context>;
}

const messages = {
  synced: 'Workspace synced', pending: 'Changes pending', offline: 'Offline. Will retry when connected.',
  busy: 'Syncing…', limited: 'Rate limit reached. Retrying shortly.',
  paused: 'Paused until local storage is available.', full: 'Storage limit reached. Your changes remain local.',
  failed: 'Sync failed. Check your connection and browser storage. Your local workspace is still available.',
  protected: 'Sync blocked to protect local-only items. Move them first, or replace the entire account workspace with this browser’s version. Download a backup first.',
};

export function WorkspaceSyncSettings() {
  const controls = useContext(Context);
  if (!controls) return null;
  const { enabled, status, toggle, request } = controls;
  return <fieldset className="settings-card">
    <legend>Workspace sync</legend>
    <p>Sync dashboards, charts, drawings, watchlists, screeners and alert settings.
      Journal entries, strategies and Builder scripts stay local. Download a backup before enabling.</p>
    <div className="account-actions">
      <button type="button" className="settings-button" onClick={toggle}>
        {enabled ? 'Pause workspace sync' : 'Enable workspace sync'}
      </button>
      {enabled && <button type="button" className="settings-button"
        disabled={status.state === 'busy' || status.state === 'paused'} onClick={() => request()}>Sync workspace now</button>}
    </div>
    {enabled && status.state === 'conflict' ? <div role="alert">
      <p>{status.whole ? 'Two different workspaces. Choose which version to use across devices.' :
        'Both devices edited the same resources. Choose which edits to keep. Other changes will be combined.'}</p>
      {!status.whole && <p>{status.keys.length} conflicting item(s) · {status.keys.slice(0, 3).map(key => key.split('.')[0]).join(', ')}</p>}
      <p>Download a local backup first. Choosing this browser can replace saved changes on the account.</p>
      <div className="account-actions">{(['local', 'remote'] as const).map(choice =>
        <button type="button" key={choice} className="settings-button"
          onClick={() => request({ collision: status, choice })}>
          {choice === 'local' ? 'Keep this browser' : 'Use account version'}
        </button>)}</div>
    </div> : status.state !== 'conflict' && (enabled || status.state === 'failed') && <p role="status">{messages[status.state]}</p>}
    {enabled && status.state === 'protected' && <button type="button" className="settings-button"
      onClick={() => request({ collision: status.collision, choice: 'local' })}>Replace account workspace with this browser</button>}
  </fieldset>;
}
