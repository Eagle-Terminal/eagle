import { defaultAppearance, validAppearance } from '../appearance.ts';
import type { Appearance } from '../appearance.ts';
import type { SyncEngine } from './engine.ts';
import type { DocumentValue } from './protocol.ts';

const key = 'preferences.appearance';
export type Resolution = { version: string; local: string; choice: 'local' | 'remote' };
export type AppearanceResult =
  | { state: 'synced' | 'pending' }
  | { state: 'conflict'; version: string; local: string; remote: string };
export type Replica = {
  current(): Appearance | undefined;
  replace(expected: string, appearance: Appearance): Promise<boolean>;
  baseline(): string | null;
  remember(signature: string): void;
};

// This adapter deliberately accepts only these three fields, even if a future
// version adds private data to the workspace or to the appearance settings.
function pick(value: DocumentValue): Appearance {
  if (value === null) return defaultAppearance;
  const { theme, scale, appSounds } = value as Appearance;
  if (!validAppearance({ theme, scale, appSounds })) throw Error('Invalid appearance.');
  return { theme, scale, ...(appSounds === undefined ? {} : { appSounds }) };
}

export function signature(value: Appearance | undefined) {
  return JSON.stringify(value ? pick(value) : null);
}

// One coordinator per account at a time. The workspace itself stays editable
// throughout a network request. A concurrent edit wins over a late download.
export async function exchangeAppearance(engine: SyncEngine, replica: Replica, resolution?: Resolution): Promise<AppearanceResult> {
  const local = replica.current();
  let before = signature(local);
  const base = replica.baseline();
  let doc = engine.read(key);
  if (resolution) {
    if (!doc?.conflict || doc.version !== resolution.version || before !== resolution.local)
      throw Error('Conflict changed.');
    if (resolution.choice === 'remote') {
      pick(doc.conflict.value);
      replica.remember(before);
    }
    await engine.resolve(key, resolution.choice, doc.version);
  } else if (local && (before !== base || doc?.pending)) {
    // Missing workspace data is not a reset. An explicit reset supplies
    // defaultAppearance, so it still participates in conflict detection.
    const next = pick(local);
    const stored = doc && signature(pick(doc.value));
    if (!doc || stored !== before) {
      await engine.stage(key, next, doc?.version, !!doc && stored !== base);
      // Remember the queued local value, not just the last acknowledgement.
      // Reverting it during an in-flight write is a new edit too.
      replica.remember(before);
    }
  }
  await engine.flush();
  if (signature(replica.current()) !== before) return { state: 'pending' };
  doc = engine.read(key);
  if (doc?.conflict) {
    const remote = signature(pick(doc.conflict.value));
    if (!local) {
      // The durable queue may be the only copy of the user's pending edit.
      // Restore it before asking them to choose between the two versions.
      const queued = pick(doc.value);
      if (!await replica.replace(before, queued)) return { state: 'pending' };
      before = signature(queued);
    }
    if (remote !== before) return { state: 'conflict', version: doc.version, local: before, remote };
    await engine.resolve(key, 'remote', doc.version);
  }
  if ((doc && !doc.conflict) || (!doc && resolution?.choice === 'remote')) {
    const target = pick(doc?.value ?? null);
    if (signature(target) !== before && !await replica.replace(before, target)) return { state: 'pending' };
    replica.remember(signature(target));
  } else replica.remember(before);
  return { state: 'synced' };
}
