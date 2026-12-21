// The standalone build keeps the original unprefixed keys. Once authentication
// starts, signing out must never switch a late callback back to those keys.
let prefix: string | null = '';
let paused = false;
let documentOwner: string | undefined;
let generation = 0;

// Keep the same workspace generation for a temporary outage. No reads or
// writes are possible until the same document owner is verified again.
export function pauseAccountStorageScope() {
  paused = true;
}

export function isAccountStorageLocked() {
  return paused || prefix === null;
}

export function clearAccountStorageScope() {
  if (prefix !== null) generation++;
  prefix = null;
}

export function setAccountStorageScope(project: string, accountId: string) {
  if (!project?.trim() || !accountId?.trim()) {
    clearAccountStorageScope();
    throw new Error('Missing storage identity.');
  }
  const next = 'eagle.account.v1:' + encodeURIComponent(project) + ':' + encodeURIComponent(accountId) + ':';
  // A different account requires a fresh document, including its workers,
  // in-memory stores and any promises still pending from the previous account.
  if (documentOwner && next !== documentOwner) {
    clearAccountStorageScope();
    throw new Error('Reload Eagle to change accounts.');
  }
  if (prefix !== next) generation++;
  documentOwner = prefix = next;
  paused = false;
}

export function storageGeneration() {
  return generation;
}

export function accountStorageKey(key: string) {
  if (isAccountStorageLocked()) throw new Error('Account storage is locked.');
  return prefix + key;
}

export function matchesStorageChange(event: StorageEvent, ...keys: string[]) {
  return !isAccountStorageLocked() && (event.key === null || keys.some(key => event.key === accountStorageKey(key)));
}

// Scope Eagle's own data only. The authentication client manages its session
// independently. Never probe the old keys as a fallback for an empty account.
export const accountLocal = {
  getItem(key: string) { return localStorage.getItem(accountStorageKey(key)); },
  setItem(key: string, value: string) { localStorage.setItem(accountStorageKey(key), value); },
  removeItem(key: string) { localStorage.removeItem(accountStorageKey(key)); },
  keysStartingWith(start: string) {
    const physical = accountStorageKey(start);
    const result: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(physical)) result.push(start + key.slice(physical.length));
    }
    return result;
  },
};

export const accountSession = {
  getItem(key: string) { return window.sessionStorage.getItem(accountStorageKey(key)); },
  setItem(key: string, value: string) { window.sessionStorage.setItem(accountStorageKey(key), value); },
};
