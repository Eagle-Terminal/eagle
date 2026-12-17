import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { useWorkspace, RemoteEvent } from './useWorkspace.ts';
import { useLocalAlerts } from './dashboard/useLocalAlerts.ts';
import { parseWorkspace } from './workspace.ts';
import type { Workspace } from './workspace.ts';

type Local = Pick<ReturnType<typeof useWorkspace>, 'state' | 'saved' | 'restore' | 'receive' | 'warning'>;
type Remote = { rev: number; saved?: number; workspace?: Workspace; monitoring?: number; unsupported?: number };
type Session = { secret: string; remote: Remote; active: boolean };
const Context = createContext<ReactNode>(null);
export function PrivateSettings() { return useContext(Context); }

async function request(secret: string, body?: object, after?: number) {
  if (window.location.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname))
    throw new Error('Private sync requires HTTPS.');
  const response = await fetch('/api/private-workspace' + (after === undefined ? '' : '?after=' + after), {
    method: body ? 'POST' : 'GET', headers: { 'X-Eagle-Private': secret, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error(response.status === 409 ? 'Server copy changed. Reconnect and review it before saving.'
    : response.status === 413 ? 'Workspace exceeds the server limit.' : response.status === 401 ? 'Check your private key.'
    : response.status === 429 ? 'Alert monitor capacity reached.' : 'Private workspace unavailable.');
  return await response.json();
}

export function PrivateWorkspace({ local, children }: { local: Local; children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [message, show] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const receive = local.receive;
  const secret = session?.active ? session.secret : undefined;
  // A connected private workspace already has a server-side worker.
  useLocalAlerts(secret ? undefined : local.state.assetAlerts, receive);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!secret) return;
    let active = true, cursor = 0, timer: ReturnType<typeof setTimeout>;
    async function poll(key: string) {
      try {
        let more = true;
        while (active && more) {
          const { events }: { events: RemoteEvent[] } = await request(key, undefined, cursor);
          if (!active) return;
          if (!Array.isArray(events) || events.some(e => !Number.isSafeInteger(e.seq) || e.seq <= cursor)) throw Error();
          if (events.length) { await receive(events); cursor = events.at(-1)!.seq; }
          more = events.length === 200;
        }
      } catch { if (active) show('Alert updates interrupted. Retrying in 30 seconds.'); }
      finally { if (active) timer = setTimeout(() => void poll(key), 30000); }
    }
    void poll(secret);
    return () => { active = false; clearTimeout(timer); };
  }, [secret, receive]);

  async function run(action: () => Promise<void>) {
    setBusy(true); show('');
    try { await action(); } catch (e) { show(e instanceof Error ? e.message : 'Sync failed.'); }
    finally { setBusy(false); }
  }
  function connect() {
    const key = input.current?.value.trim() ?? '';
    if (!key) return;
    void run(async () => {
      const remote: Remote = await request(key);
      if (!Number.isSafeInteger(remote.rev) || (remote.rev && !parseWorkspace(JSON.stringify(remote.workspace)))) throw Error('Invalid server copy.');
      setSession({ secret: key, remote, active: false });
      setEditing(false);
    });
  }
  function save() {
    if (!session || local.warning || (session.remote.rev && !window.confirm('Replace the server copy and its monitored alerts with this workspace?'))) return;
    void run(async () => {
      const remote: Remote = await request(session.secret, { rev: session.remote.rev, workspace: local.state });
      setSession({ ...session, remote: { ...remote, workspace: local.state }, active: true });
      show('Saved. Monitoring ' + remote.monitoring + ' alerts. Unsupported rules: ' + remote.unsupported + '.');
    });
  }
  function restore(data?: Workspace, recovery = false) {
    if (!data || !window.confirm('Replace this browser workspace? A recovery copy will be kept in this tab.')) return;
    void run(async () => {
      if (!mounted.current || !await local.restore(data, local.saved)) throw Error('Restore stopped. Check local changes and browser storage.');
      if (recovery) setSession(undefined);
      else if (session) setSession({ ...session, active: true });
      show('Workspace restored.');
    });
  }
  const controls = <fieldset className="settings-card" disabled={busy}>
    <legend>Private workspace</legend>
    <p>Save your workspace, including Journal and notes, to your server. Only saved alerts run while Eagle is closed.
      US minute prices are delayed. Save again after editing alerts.</p>
    {!session && !editing ? <button type="button" className="settings-button" onClick={() => setEditing(true)}>Set up private access</button>
    : !session ? <div className="account-actions">
      <input type="password" autoComplete="off" placeholder="Private key" aria-label="Private key" ref={input} />
      <button type="button" className="settings-button" onClick={connect}>Connect</button>
      <button type="button" className="settings-button" onClick={() => { setEditing(false); show(''); }}>Cancel</button>
    </div> : <>
      <p>{session.remote.saved ? 'Server copy from ' + new Date(session.remote.saved).toLocaleString() : 'No server copy yet.'}</p>
      <div className="account-actions">
        <button type="button" className="settings-button" disabled={!!local.warning} onClick={save}>Save to server</button>
        <button type="button" className="settings-button" disabled={!session.remote.workspace} onClick={() => restore(session.remote.workspace)}>Restore</button>
        <button type="button" className="settings-button" onClick={() => { setSession(undefined); show('Disconnected. Server monitoring continues.'); }}>Disconnect</button>
      </div>
    </>}
    <button type="button" className="settings-button" onClick={() => {
      try {
        const previous = parseWorkspace(window.sessionStorage.getItem('eagle.before-restore.v1') ?? '');
        if (previous) restore(previous, true); else show('No recovery copy in this tab.');
      } catch { show('Recovery copy unavailable.'); }
    }}>Recover previous local copy</button>
    {message && <p role="status">{message}</p>}
  </fieldset>;
  return <Context.Provider value={controls}>{children}</Context.Provider>;
}
