import { useContext, useEffect, useRef, useState } from 'react';
import { AccessActor } from '../access/actor.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { managesUsers } from '../settingsNavigation.ts';
import { ApiMonitor } from './ApiMonitor.tsx';
import { WarehouseMonitor } from './WarehouseMonitor.tsx';
import type { Sample } from './catalog.ts';
import './monitor.css';

type Snapshot = { now: number; samples: Sample[] };

export function Monitor({onSignOut}: {onSignOut?: () => void} = {}) {
  const actor = useContext(AccessActor);
  const admin = managesUsers(actor);
  const [warehouse, selectWarehouse] = useState(false);
  const [snapshot, set] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [denied,setDenied] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = useRef(() => {});
  useEffect(() => {
    if (!admin) return;
    let active = true;
    let current: AbortController | undefined;
    async function read() {
      if (!active || current || document.visibilityState === 'hidden') return;
      current = new AbortController();
      setBusy(true);
      try {
        const response = await eagleFetch('/api/monitor', {
          signal: AbortSignal.any([current.signal,AbortSignal.timeout(10_000)]),
        });
        if (!active) return;
        if ([401,403].includes(response.status)) {
          set(undefined);
          setDenied(true);
          return;
        }
        if (!response.ok) throw Error();
        const result = await response.json();
        if (!Array.isArray(result.samples) || !Number.isSafeInteger(result.now)) throw Error();
        if (active) {
          set(result);
          setFailed(false);
          setDenied(false);
        }
      } catch {
        if (active) {
          setFailed(true);
          set(undefined);
        }
      } finally {
        current = undefined;
        if (active) setBusy(false);
      }
    }
    refresh.current = read;
    void read();
    const timer = window.setInterval(read,15_000);
    document.addEventListener('visibilitychange',read);
    return () => {
      active = false;
      current?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',read);
    };
  },[admin,actor?.id]);
  return <main className="eagleMonitor">
    <header><a href="/"><img src="/assets/eagle.png" alt=""/><img src="/assets/eagle-wordmark.svg" alt="Eagle"/></a>
      <span>Admin</span><a href="/">Voltar ao Eagle</a>
      {onSignOut && <button onClick={onSignOut}>Sair</button>}
    </header>
    {admin && !denied && <nav className="monitorSections" aria-label="Seções do Monitor">
      <button aria-pressed={!warehouse} onClick={() => selectWarehouse(false)}>APIs</button>
      <button aria-pressed={warehouse} onClick={() => selectWarehouse(true)}>Armazém de dados</button>
    </nav>}
    {!admin || denied ? <p role="alert">Acesso restrito a administradores.</p> :
      warehouse ? <WarehouseMonitor key={actor?.id}/> :
      <ApiMonitor samples={snapshot?.samples ?? []} now={snapshot?.now ?? 0}
        refreshing={busy} reload={() => refresh.current()} failed={failed}/>}
  </main>;
}
