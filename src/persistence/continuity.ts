import { accountLocal } from '../accountStorage.ts';
import type { SyncScope } from './workspaceProtocol.ts';

// Navigation and appearance can recreate the workspace before sync runs.
// Only a successful comparison can establish continuity for a given channel.
const epochKey = 'eagle.sync.localEpoch.v1';

// A Save or Install can recreate a missing collection between two polls.
// Keep a separate marker per collection until its next confirmed comparison.
const recreation = (key: string) => 'eagle.sync.builder.recreated.' + key;
export function markBuilderCreation(key: string) {
  if (accountLocal.getItem('eagle.sync.builder.epoch.v1'))
    accountLocal.setItem(recreation(key), crypto.randomUUID());
}

export function builderCreation(key: string) {
  const marker = recreation(key);
  const value = accountLocal.getItem(marker);
  return {
    pending: () => accountLocal.getItem(marker) !== null,
    confirm() {
      if (value && accountLocal.getItem(marker) === value) accountLocal.removeItem(marker);
    },
  };
}

export function newWorkspaceEpoch() {
  const previous = accountLocal.getItem(epochKey);
  if (previous && ['workspace', 'journal', 'builder'].some(scope =>
    accountLocal.getItem('eagle.sync.' + scope + '.epoch.v1') === previous)) {
    accountLocal.setItem(epochKey, crypto.randomUUID());
  }
}

export function continuity(scope: SyncScope) {
  const key = 'eagle.sync.' + scope + '.epoch.v1';
  if (!accountLocal.getItem(epochKey)) accountLocal.setItem(epochKey, crypto.randomUUID());
  const epoch = accountLocal.getItem(epochKey);
  return {
    missing: () => !epoch || accountLocal.getItem(epochKey) !== epoch || accountLocal.getItem(key) !== epoch,
    confirm() {
      if (epoch && accountLocal.getItem(epochKey) === epoch) accountLocal.setItem(key, epoch);
    },
  };
}
