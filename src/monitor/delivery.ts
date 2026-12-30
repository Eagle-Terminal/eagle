import { useEffect } from 'react';
import { validPair, MAX_DELIVERY_AGE_MS, type Delivery, type Health, type SourceId } from './catalog.ts';

type Timing = {ageMs:number; failureAgeMs?:number};
type Sender = (events: Delivery[], timing: Timing[], closing:boolean) => Promise<boolean|'discard'>;
type Pending = {event:Delivery; at:number; failedAt?:number; retried:boolean};

// Fixed-size map of links, never panel instances, raw requests, identities or market values.
export function createQueue(send: Sender, clock = Date.now) {
  const pending = new Map<string, Pending>();
  let busy = false, disposed = false;
  function record(source: SourceId, panel: string, state?: Health) {
    if (disposed || !state || !validPair(source,panel)) return;
    const key = source + ':' + panel;
    const at = clock();
    // Keep recovery and the preceding incident together. An earlier error
    // must not replace the latest outcome for the entire next validity window.
    const failedAt = state==='error' ? at : pending.get(key)?.failedAt;
    pending.set(key, {event:{source,panel,state},at,failedAt,retried:false});
  }
  async function flush(closing = false) {
    if (disposed || busy || !pending.size) return;
    const now = clock();
    const batch = [...pending].filter(([,p])=>p.at<=now && now-p.at<=MAX_DELIVERY_AGE_MS);
    pending.clear();
    if (!batch.length) return;
    const times = batch.map(([,p])=>({
      ageMs:now-p.at,
      failureAgeMs:p.failedAt!==undefined && p.failedAt<=p.at && now-p.failedAt<=MAX_DELIVERY_AGE_MS
        ? now-p.failedAt : undefined,
    }));
    busy = true;
    let result:boolean|'discard' = false;
    try {
      result = await send(batch.map(([,p])=>p.event),times,closing);
    } catch { /* Retry a transient failure at the next flush, in this session only. */ }
    finally {
      busy = false;
      if (!disposed && !result) for (const [key,p] of batch) {
        const newer = pending.get(key);
        if (newer) newer.failedAt ??= p.failedAt;
        else if (!p.retried) pending.set(key,{...p,retried:true});
      }
    }
  }
  return {record,flush,close() { disposed = true; pending.clear(); }};
}

let queue: ReturnType<typeof createQueue> | undefined;
let timer: number | undefined;
function onVisibility() {
  if (document.visibilityState==='hidden') void queue?.flush(true);
}
function onPageHide() { void queue?.flush(true); }
export function observeDeliveries(send?: Sender) {
  if (send && queue) return;
  if (timer !== undefined) {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange',onVisibility);
    window.removeEventListener('pagehide',onPageHide);
  }
  queue?.close();
  queue = undefined;
  timer = undefined;
  if (!send) return;
  queue = createQueue(send);
  timer = window.setInterval(queue.flush,30_000);
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('pagehide',onPageHide);
}
export const observing = () => queue !== undefined;
export function delivered(source: SourceId, panel: string, state?: Health) {
  queue?.record(source,panel,state);
}

// Several instruments in one operation are not successive recoveries.
// Combine them within that operation before replacing the previous result.
export function deliveryGroup(panel:string) {
  const states = new Map<SourceId,Health>();
  return (source:SourceId,state:Health) => {
    const prior = states.get(source);
    const next = !prior || prior===state ? state : prior==='stale' || state==='stale' ? 'stale' : 'partial';
    if (prior===next) return;
    states.set(source,next);
    delivered(source,panel,next);
  };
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
