import { accountLocal, accountStorageKey, storageGeneration } from '../accountStorage.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { createSyncEngine } from './engine.ts';
import type { PullRequest, WriteRequest, SyncTransport } from './protocol.ts';

export const cacheKey = 'eagle.sync.v1';

export function apiTransport(signal: AbortSignal): SyncTransport {
  async function send(command: PullRequest | WriteRequest) {
    const response = await eagleFetch('/api/access', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eagle-Sync': '1' },
      body: JSON.stringify(command), signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!response.ok) throw Object.assign(new Error('Synchronization failed.'), { status: response.status });
    return response.json();
  }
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
