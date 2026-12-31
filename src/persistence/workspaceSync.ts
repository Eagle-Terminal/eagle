import { initialWorkspace, type Workspace } from '../workspace.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { hydrateWorkspace, LocalDependencyError, projectWorkspace, upgradeWorkspaceDocuments } from './workspaceProjection.ts';
import { mergeNavigation } from './workspaceNavigation.ts';
import { isSyncUUID, isWorkspaceKey, stableJson } from './workspaceProtocol.ts';
import type { SyncScope, WorkspaceBase, WorkspaceDelta, WorkspaceDocuments, WorkspacePage, WorkspaceStore,
  WorkspaceTransport, WorkspaceWrite } from './workspaceProtocol.ts';

export type Replica<T> = {
  read(): { state: T; saved: string | null; lostRecords?(base: WorkspaceDocuments): boolean;
    recoverMissing?(base: WorkspaceDocuments): T | undefined; checkpoint?(): string };
  replace(expected: string | null, next: T): Promise<boolean>;
  resolveLinked?(state: T, expected: string | null, remote: WorkspaceBase): Promise<WorkspaceResult | undefined>;
};

export type Collision = {
  state: 'conflict'; keys: string[]; rev: number; generation: string; local: string; whole: boolean;
};
export type Decision = { collision: Collision; choice: 'local' | 'remote' };
export type WorkspaceResult = Collision | { state: 'protected'; collision: Collision } | { state: 'synced' | 'pending' | 'linkedConflict' };
const same = (left: unknown, right: unknown) => left === right || stableJson(left) === stableJson(right);

function difference(from: WorkspaceDocuments, to: WorkspaceDocuments): WorkspaceDelta {
  const changes: WorkspaceDelta = {};
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (!same(from[key], to[key])) changes[key] = to[key] ?? null;
  }
  return changes;
}

function patch(docs: WorkspaceDocuments, changes: WorkspaceDelta): WorkspaceDocuments {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || Object.keys(changes).length > 4096)
    throw Error('Invalid workspace changes.');
  const result = { ...docs };
  for (const [key, value] of Object.entries(changes)) {
    if (!isWorkspaceKey(key) || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid workspace document.');
    if (value === null) delete result[key];
    else result[key] = value;
  }
  return result;
}

export function receive(base: WorkspaceBase, page: WorkspacePage): WorkspaceBase {
  if (!isSyncUUID(page?.generation) || !Number.isSafeInteger(page.rev) || page.rev < 0 ||
      typeof page.reset !== 'boolean' || (!page.reset && (page.generation !== base.generation || page.rev < base.rev)) ||
      (page.reset && page.generation === base.generation && page.rev >= base.rev))
    throw Error('Invalid workspace revision.');
  const docs = patch(page.reset ? {} : base.documents, page.changes);
  const changed = Object.keys(page.changes).length > 0;
  const count = Object.keys(docs).length;
  if (count > 4096 || (changed && new Blob([JSON.stringify(docs)]).size > 3 * 1024 * 1024) ||
      changed !== (page.rev > (page.reset ? 0 : base.rev)) || (page.rev > 0 && !count))
    throw Error('Incomplete workspace.');
  return { rev: page.rev, generation: page.generation, documents: docs };
}

// Name uniqueness is scoped to a folder in the editor. Older workspaces
// can already contain duplicates, so only reject newly introduced pairs.
function addsDuplicateNames(current: Workspace, next: Workspace) {
  function names(items: { id: string; name: string }[]) {
    return new Map(items.map(item => [item.id, item.name.toLocaleLowerCase()]));
  }
  function duplicate(items: { id: string; name: string }[], previous: Map<string, string>) {
    const seen = new Map<string, string>();
    for (const [id, name] of names(items)) {
      const other = seen.get(name);
      if (other && (previous.get(other) !== name || previous.get(id) !== name)) return true;
      seen.set(name, id);
    }
    return false;
  }
  const groups = new Map(current.folders.map(folder => [folder.id, folder.dashboards]));
  return duplicate(next.folders, names(current.folders)) ||
    duplicate(next.looseDashboards, names(current.looseDashboards)) ||
    next.folders.some(folder => duplicate(folder.dashboards, names(groups.get(folder.id) ?? [])));
}

export interface SyncCodec<T = Workspace> {
  scope: SyncScope;
  project(state: T): WorkspaceDocuments;
  upgrade?(documents: WorkspaceDocuments): WorkspaceDocuments;
  empty(): T;
  invalidMerge?(current: T, next: T): boolean;
  recovery(state: T): string;
  hydrate(state: T, documents: WorkspaceDocuments): T;
  validate(state: T, documents: WorkspaceDocuments): void;
  assertInitial?(state: T, documents: WorkspaceDocuments): void;
  combine(base: WorkspaceDocuments, mine: WorkspaceDelta, theirs: WorkspaceDelta): void;
}

export const dashboardCodec: SyncCodec = {
  scope: 'workspace',
  empty: initialWorkspace,
  recovery: serializeWorkspace,
  invalidMerge: addsDuplicateNames,
  project: projectWorkspace,
  upgrade: upgradeWorkspaceDocuments,
  hydrate: hydrateWorkspace,
  validate: (_state, documents) => { hydrateWorkspace(initialWorkspace(), documents); },
  combine(base, mine, theirs) {
    if (mine.navigation && theirs.navigation && !same(mine.navigation, theirs.navigation)) {
      const navigation = mergeNavigation(base.navigation, mine.navigation, theirs.navigation);
      if (navigation) {
        mine.navigation = navigation;
        delete theirs.navigation;
      }
    }
  },
};

type MergePlan = { target: WorkspaceDocuments } | { whole: true } |
  { keys: string[]; local: WorkspaceDocuments; remote: WorkspaceDocuments };

export function mergePlan<T>(base: WorkspaceDocuments, local: WorkspaceDocuments, remote: WorkspaceDocuments,
  state: T, codec: SyncCodec<T>): MergePlan {
  const mine = difference(base, local);
  const theirs = difference(base, remote);
  if (!Object.keys(mine).length) return { target: remote };
  if (!Object.keys(theirs).length) return { target: local };
  codec.combine(base, mine, theirs);
  const keys = Object.keys(mine).filter(key => Object.hasOwn(theirs, key) && !same(mine[key], theirs[key])).sort();
  const keepLocal = patch(remote, mine);
  for (const key of keys) delete mine[key];
  const keepRemote = keys.length ? patch(remote, mine) : keepLocal;

  // A dashboard and its position, charts and lists span several documents.
  // Validate both choices before asking so one click cannot lead to a
  // second, broader request to overwrite the account.
  for (const docs of new Set([keepLocal, keepRemote])) {
    if (same(docs, local)) continue;
    try {
      const result = codec.hydrate(state, docs);
      if (codec.invalidMerge?.(state, result)) return { whole: true };
    } catch { return { whole: true }; }
  }
  return keys.length ? { keys, local: keepLocal, remote: keepRemote } : { target: keepLocal };
}

// Local edits continue in the existing workspace while requests are in flight.
// Keep the exact transmitted delta until its receipt is safely committed.
async function deliver(base: WorkspaceBase, body: WorkspaceWrite, store: WorkspaceStore, api: WorkspaceTransport) {
  let rev: number;
  try {
    ({ rev } = await api.write(body));
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 409 || status === 400 || status === 413 || status === 422) await store.commit(base);
    if (status === 409) return false;
    throw error;
  }
  if (rev !== base.rev + 1) throw Error('Invalid workspace receipt.');
  await store.commit({ generation: base.generation, rev, documents: patch(base.documents, body.changes) });
  return true;
}

export function exchangeWorkspace(accountId: string, replica: Replica<Workspace>, store: WorkspaceStore,
  api: WorkspaceTransport, decision?: Decision, recentlyChecked = false,
  codec: SyncCodec = dashboardCodec): Promise<WorkspaceResult> {
  return exchangeResources(accountId, replica, store, api, decision, recentlyChecked, codec);
}

export async function exchangeResources<T>(accountId: string, replica: Replica<T>, store: WorkspaceStore,
  api: WorkspaceTransport, decision: Decision | undefined, recentlyChecked: boolean,
  codec: SyncCodec<T>): Promise<WorkspaceResult> {
  const { scope, project, hydrate, validate } = codec;
  const { flight, ...saved } = await store.load();
  let base = saved;
  const confirmedEmpty = !!base.generation && !base.rev;
  if (recentlyChecked && !decision && !flight && (base.rev || confirmedEmpty)) {
    const snapshot = replica.read();
    if (snapshot.saved !== null && !snapshot.lostRecords?.(base.documents) &&
        same(project(snapshot.state), confirmedEmpty ? project(codec.empty()) : base.documents))
      return { state: 'synced' };
  }
  if (flight) {
    if (flight.action !== scope + 'Write' || flight.accountId !== accountId || flight.expectedRev !== base.rev || flight.generation !== base.generation)
      throw Error('Invalid queued request.');
    // Check an interrupted payload against the same schema as a fresh download.
    validate(replica.read().state, patch(base.documents, flight.changes));
    await deliver(base, flight, store, api);
    const { generation, rev, documents } = await store.load();
    base = { generation, rev, documents };
  }
  const page = await api.pull({ action: `${scope}Pull`, accountId, generation: base.generation, afterRev: base.rev });
  const remote = receive(base, page);
  const { state: current, saved: expected, lostRecords, recoverMissing, checkpoint } = replica.read();
  const confirmed = page.reset ? remote.documents : base.documents;
  const lost = !!lostRecords?.(confirmed);
  // Reconstruct missing files in memory before projecting dependent apps.
  // Only install the final validated version, under the usual compare-and-swap.
  if (lost && recoverMissing && page.reset && page.rev) validate(current, confirmed);
  const recovered = lost ? recoverMissing?.(confirmed) : undefined;
  const state = recovered ?? current;
  const local = project(state);
  const generation = page.generation;
  const rev = page.rev;
  // localStorage can be cleared independently of IndexedDB. A missing
  // workspace is never a request to delete the account's dashboards.
  const initial = page.reset || (!base.rev && scope === 'workspace') || expected === null || lost;
  // Reconstructed files are not local edits. On a fresh browser they must
  // not trigger a choice between a partial reconstruction and the account.
  let empty = (initial || !rev) && same(local, project(codec.empty()));
  if (recovered && !empty) {
    try { empty = same(project(current), project(codec.empty())); }
    catch { /* An active app may need the recovered files to project at all. */ }
  }
  if (rev && (page.reset || rev !== base.rev || scope !== 'workspace' && !same(remote.documents, local)))
    validate(state, remote.documents);
  if (initial && rev) codec.assertInitial?.(state, remote.documents);
  // Signing in on a new browser must not make its default dashboards the
  // account's first revision before a device with saved work connects.
  if (empty && !rev) {
    if (page.reset) await store.commit(remote);
    return { state: 'synced' };
  }

  const localSignature = () => stableJson(local);
  const collision = (keys: string[], whole: boolean): Collision =>
    ({ state: 'conflict', keys, rev, generation, local: localSignature(), whole });
  const choose = (prompt: Collision) => {
    const seen = decision?.collision;
    return seen && seen.generation === generation && seen.rev === rev && seen.local === prompt.local &&
      seen.whole === prompt.whole && same(seen.keys, prompt.keys) ? decision.choice : undefined;
  };

  // Compare catalogs in the same schema; send the delta against the actual
  // remote revision so old per-page copies are removed in the same write.
  const incoming = codec.upgrade?.(remote.documents) ?? remote.documents;
  let target = local;
  let whole: Collision | undefined;
  if (rev && !same(local, incoming)) {
    const plan: MergePlan = initial
      ? (empty ? { target: incoming } : { whole: true })
      : mergePlan(codec.upgrade?.(base.documents) ?? base.documents, local, incoming, state, codec);
    if ('target' in plan) target = plan.target;
    else if ('whole' in plan) {
      whole = collision([scope], true);
      target = choose(whole) === 'local' ? local : incoming;
    } else {
      const prompt = collision(plan.keys, false);
      const choice = choose(prompt);
      if (!choice) return prompt;
      target = plan[choice];
    }
  }

  let raw = expected;
  let next: T | undefined = recovered;
  if (!same(local, target)) {
    // Check device-only dependencies before offering a full replacement.
    try { next = hydrate(state, target); }
    catch (error) {
      if (!(error instanceof LocalDependencyError)) throw error;
      if (!initial && !decision && same(target, incoming)) {
        const linked = await replica.resolveLinked?.(state, expected, remote);
        if (linked) return linked;
      }
      const prompt = whole ?? collision([scope], true);
      if (choose(prompt) !== 'local') return { state: 'protected', collision: prompt };
      target = local;
    }
  }
  if (whole && !choose(whole)) return whole;
  if (next) {
    // A snapshot missing its scripts is not a usable recovery point. Keep
    // the previous checkpoint if only the missing storage keys are repaired.
    if (!recovered || next !== recovered)
      await store.checkpoint(checkpoint?.() ?? (recovered ? codec.recovery(state) : expected ?? codec.recovery(state)));
    if (!await replica.replace(expected, next)) return { state: 'pending' };
    const updated = replica.read();
    if (!same(project(updated.state), target)) return { state: 'pending' };
    raw = updated.saved;
  }

  if (page.reset || base.rev !== rev) await store.commit(remote);
  const changes = difference(remote.documents, target);
  if (!Object.keys(changes).length) return { state: 'synced' };
  if (replica.read().saved !== raw) return { state: 'pending' };
  validate(state, target);
  const write: WorkspaceWrite = { action: `${scope}Write`, accountId, generation, expectedRev: rev,
    commandId: crypto.randomUUID(), changes };
  await store.reserve(write);
  if (!await deliver(remote, write, store, api)) return { state: 'pending' };
  return { state: replica.read().saved === raw ? 'synced' : 'pending' };
}
