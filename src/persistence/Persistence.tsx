import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { accountLocal, accountStorageKey, matchesStorageChange } from '../accountStorage.ts';
import { readWorkspace, type useWorkspace } from '../useWorkspace.ts';
import { browserEngine } from './client.ts';
import { checkedSince, syncEnabled, syncPreference } from './syncPreferences.ts';
import { WorkspaceSync, WorkspaceSyncSettings } from './WorkspaceSyncSettings.tsx';
import { exchangeAppearance, signature, type AppearanceResult, type Resolution } from './appearanceSync.ts';

const LocalBackup = lazy(async () => ({ default: (await import('./LocalBackup.tsx')).LocalBackup }));
const enabledKey = syncPreference('appearance');
const baseKey = 'eagle.sync.appearance.base.v1';
const checkKey = 'eagle.sync.appearance.checked.v1';
type Status = AppearanceResult | { state: 'paused' | 'error' | 'busy' | 'offline' | 'limited' };
type Controls = { enabled: boolean; toggle(): void; status: Status; sync(choice?: Resolution): void };
const Context = createContext<Controls | null>(null);

function enabledHere() {
  return syncEnabled(enabledKey);
}

export function Persistence({ accountId, workspace, children }: {
  accountId: string; workspace: ReturnType<typeof useWorkspace>; children: ReactNode;
}) {
  const [enabled, setEnabled] = useState(enabledHere);
  // Activity reconnects effects on tab revalidation without a new login.
  const [started] = useState(Date.now);
  const [status, setStatus] = useState<Status>({ state: 'pending' });
  const trigger = useRef<(choice?: Resolution, force?: boolean) => void>(() => {});
  const current = signature(workspace.state.appearance);
  const { replaceAppearance, warning } = workspace;

  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (matchesStorageChange(event, enabledKey)) setEnabled(enabledHere());
    };
    setEnabled(enabledHere());
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);

  useEffect(() => {
    if (!enabled || warning) return;
    if (!navigator.locks) { setStatus({ state: 'error' }); return; }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    let failures = 0;
    let running = false;
    let again = false;
    function schedule(delay: number) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void run(), delay);
    }
    function report(value: Status) {
      if (!signal.aborted) setStatus(value);
    }
    async function run(force = false, choice?: Resolution) {
      if (running) { again = true; return; }
      if (signal.aborted || document.hidden) return;
      if (navigator.onLine === false) { report({ state: 'offline' }); return; }
      running = true;
      let delay = 60_000;
      try {
        // Only one tab polls this account. The separate workspace lock is
        // acquired only for the final compare-and-set, never across fetch.
        await navigator.locks.request(accountStorageKey(checkKey), { signal }, async () => {
          if (!enabledHere()) return;
          const engine = browserEngine(accountId, signal);
          const read = () => {
            const snapshot = readWorkspace();
            if (snapshot.warning) throw Error('Workspace unavailable.');
            return snapshot.state.appearance;
          };
          if (!force && checkedSince(checkKey, started) && signature(read()) === accountLocal.getItem(baseKey)
              && !engine.status().pending && !engine.status().conflicts.length) {
            report({ state: 'synced' });
            return;
          }
          report({ state: 'busy' });
          const result = await exchangeAppearance(engine, {
            current: read, replace: (expected, value) => {
              signal.throwIfAborted();
              return replaceAppearance(expected, value);
            },
            baseline: () => accountLocal.getItem(baseKey),
            remember: value => {
              signal.throwIfAborted();
              if (value !== accountLocal.getItem(baseKey)) accountLocal.setItem(baseKey, value);
            },
          }, choice);
          signal.throwIfAborted();
          failures = 0;
          if (result.state === 'synced') accountLocal.setItem(checkKey, String(Date.now()));
          if (result.state === 'pending') delay = 1000;
          report(result);
        });
      } catch (error) {
        const code = (error as { status?: number })?.status;
        delay = code === 429 ? 60_000 : Math.min(120_000, 2500 * 2 ** Math.min(failures++, 6));
        report({ state: code === 429 ? 'limited' : 'error' });
      } finally {
        running = false;
        if (!signal.aborted) schedule(again ? 1000 : delay);
        again = false;
      }
    }
    const wake = () => schedule(500);
    trigger.current = (choice, force = false) => void run(force, choice);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', wake);
    return () => {
      controller.abort();
      trigger.current = () => {};
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
    };
  }, [enabled, warning, accountId, replaceAppearance, started]);

  useEffect(() => {
    if (!enabled || warning) return;
    setStatus({ state: 'pending' });
    const timer = window.setTimeout(() => trigger.current(), 1200);
    return () => window.clearTimeout(timer);
  }, [current, enabled, warning]);

  function toggle() {
    try {
      if (!navigator.locks) throw Error('Locks unavailable.');
      if (!enabled) accountLocal.removeItem(checkKey);
      accountLocal.setItem(enabledKey, enabled ? '0' : '1');
      setEnabled(!enabled);
      setStatus({ state: 'pending' });
    } catch { setStatus({ state: 'error' }); }
  }
  return <Context value={{ enabled, toggle, status: warning ? { state: 'paused' } : status,
    sync: choice => trigger.current(choice, true) }}>
    <WorkspaceSync accountId={accountId} workspace={workspace}>{children}</WorkspaceSync>
  </Context>;
}

function describe(data: string) {
  const value = JSON.parse(data);
  return value ? value.theme + ' · ' + Math.round(100 * value.scale) + '% · sounds ' +
    (value.appSounds === false ? 'off' : 'on') : 'Default';
}

export function PersistenceSettings() {
  const api = useContext(Context);
  if (!api) return null;
  const { status, enabled, toggle, sync } = api;
  const messages = {
    pending: 'Changes pending', synced: 'Appearance synced', busy: 'Syncing…',
    limited: 'Rate limit reached. Retrying shortly.', error: 'Could not sync. Check your connection and browser storage.',
    offline: 'Offline. Will retry when connected.', paused: 'Paused until local storage is available.',
  };
  return <div className="settings-content">
    <fieldset className="settings-card">
      <legend>Appearance sync</legend>
      <p>Global theme, scale and sounds sync automatically when you sign in.</p>
      <div className="account-actions">
        <button type="button" className="settings-button" onClick={toggle}>{enabled ? 'Pause on this browser' : 'Enable on this browser'}</button>
        {enabled && status.state !== 'conflict' && <button type="button" className="settings-button"
          disabled={status.state === 'busy' || status.state === 'paused'} onClick={() => sync()}>Sync now</button>}
      </div>
      {enabled && status.state === 'conflict' ? <div role="alert">
        <p>Appearance changed on another device. Choose which settings to keep.</p>
        <div className="account-actions">{(['local', 'remote'] as const).map(choice =>
          <button type="button" key={choice} className="settings-button"
            onClick={() => sync({ version: status.version, local: status.local, choice })}>
            {choice === 'local' ? 'This browser' : 'Account'} · {describe(status[choice])}
          </button>)}</div>
      </div> : status.state !== 'conflict' && (enabled || status.state === 'error') && <p role="status">{messages[status.state]}</p>}
    </fieldset>
    <WorkspaceSyncSettings />
    <Suspense fallback={null}><LocalBackup /></Suspense>
  </div>;
}
