import { useEffect } from 'react';
import { validPair, worse, type Delivery, type Health, type SourceId } from './catalog.ts';

type Sender = (events: Delivery[]) => Promise<boolean>;

// Fixed-size map of links, never panel instances, raw requests, identities or market values.
export function createQueue(send: Sender) {
  let pending = new Map<string, Delivery>();
  let busy = false, disposed = false;
  function record(source: SourceId, panel: string, state?: Health) {
    if (disposed || !state || !validPair(source,panel)) return;
    const key = source + ':' + panel;
    pending.set(key, {source,panel,state:worse(pending.get(key)?.state ?? 'ok',state)});
  }
  async function flush() {
    if (disposed || busy || !pending.size) return;
    const batch = pending;
    pending = new Map();
    busy = true;
    try {
      await send([...batch.values()]);
    } catch { /* Drop lost samples. Never replay a stale success in another session. */ }
    finally { busy = false; }
  }
  return {record,flush,close() { disposed = true; pending.clear(); }};
}

let queue: ReturnType<typeof createQueue> | undefined;
let timer: number | undefined;
export function observeDeliveries(send?: Sender) {
  if (send && queue) return;
  if (timer !== undefined) window.clearInterval(timer);
  queue?.close();
  queue = undefined;
  timer = undefined;
  if (!send) return;
  queue = createQueue(send);
  timer = window.setInterval(queue.flush,30_000);
}
export const observing = () => queue !== undefined;
export function delivered(source: SourceId, panel: string, state?: Health) {
  queue?.record(source,panel,state);
}
export function useDelivery(source: SourceId, panel: string, state?: Health, revision?: unknown) {
  useEffect(() => delivered(source,panel,state), [source,panel,state,revision]);
}

// A denied request or a conflicting edit says nothing about database availability.
export function storageState(status: number, valid: boolean): Health | undefined {
  if (status >= 500) return 'error';
  if (status >= 200 && status < 300) return valid ? 'ok' : 'partial';
}

export function feedState(status: string, usable: boolean): Health | undefined {
  if (status === 'failed') return usable ? 'stale' : 'error';
  if (status === 'stale') return 'stale';
  if (status === 'ready') return usable ? 'ok' : 'partial';
}
