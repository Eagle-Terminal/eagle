import { accountLocal, accountStorageKey } from '../accountStorage.ts';
import type { SyncScope } from './workspaceProtocol.ts';

export function syncPreference(scope: SyncScope | 'appearance') {
  return 'eagle.sync.' + scope + '.enabled.v1';
}

// Missing means automatic on an authenticated account only. Keep explicit
// pauses from older releases and fail closed on unreadable or invalid data.
export function syncEnabled(key: string) {
  try {
    if (accountStorageKey(key) === key) return false;
    const saved = accountLocal.getItem(key);
    return saved === null || saved === '1';
  } catch { return false; }
}

// Another tab can satisfy this login's check while we wait for its lock.
// A timestamp from before this mount must not hide a change on another device.
export function checkedSince(key: string, started: number) {
  const checked = Number(accountLocal.getItem(key));
  const elapsed = Date.now() - checked;
  return checked >= started && elapsed >= 0 && elapsed < 55_000;
}
