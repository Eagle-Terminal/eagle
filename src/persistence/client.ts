import { delivered, storageState } from '../monitor/delivery.ts';
import { accountLocal, accountStorageKey, storageGeneration } from '../accountStorage.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { createSyncEngine } from './engine.ts';
import type { PullRequest, WriteRequest, SyncTransport } from './protocol.ts';
import type { SyncScope, WorkspacePull, WorkspaceTransport, WorkspaceWrite } from './workspaceProtocol.ts';

export const cacheKey = 'eagle.sync.v1';

function sender(signal: AbortSignal, channel: '1' | SyncScope) {
  return async (command: PullRequest | WriteRequest | WorkspacePull | WorkspaceWrite) => {
    const response = await eagleFetch('/api/access', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eagle-Sync': channel },
      body: JSON.stringify(command), signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    const panel = channel === '1' ? 'workspace' : channel;
    if (!response.ok) {
      if (!signal.aborted) delivered('storage', panel, storageState(response.status, false));
      throw Object.assign(new Error('Synchronization failed.'), { status: response.status });
    }
    const result = await response.json();
    if (!signal.aborted) delivered('storage', panel, storageState(response.status, !!result && typeof result === 'object'));
    return result;
  };
}

export function workspaceTransport(signal: AbortSignal, scope: SyncScope = 'workspace'): WorkspaceTransport {
  const send = sender(signal, scope);
  return { pull: send, write: send };
}

export function apiTransport(signal: AbortSignal): SyncTransport {
  const send = sender(signal, '1');
  return { pull: send, write: send };
}

export function browserEngine(accountId: string, signal: AbortSignal) {
  const generation = storageGeneration();
  const guard = () => {
    signal.throwIfAborted();
    if (storageGeneration() !== generation || !accountStorageKey('').endsWith(':' + accountId + ':'))
      throw Error('Account changed.');
  };
  guard();
  return createSyncEngine({
    accountId, transport: apiTransport(signal),
    storage: {
      read() { guard(); return accountLocal.getItem(cacheKey); },
      write(data) { guard(); accountLocal.setItem(cacheKey, data); },
    },
    lock: fn => navigator.locks.request(accountStorageKey(cacheKey), { signal }, fn),
  });
}
