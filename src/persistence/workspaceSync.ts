import { initialWorkspace, type Workspace } from '../workspace.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { hydrateWorkspace, LocalDependencyError, projectWorkspace } from './workspaceProjection.ts';
import { isSyncUUID, isWorkspaceKey, stableJson } from './workspaceProtocol.ts';
import type { WorkspaceBase, WorkspaceDelta, WorkspaceDocuments, WorkspacePage, WorkspaceStore,
  WorkspaceTransport, WorkspaceWrite } from './workspaceProtocol.ts';

type Replica = {
  read(): { state: Workspace; saved: string | null };
  replace(expected: string | null, next: Workspace): Promise<boolean>;
};

export type Collision = {
  state: 'conflict'; keys: string[]; rev: number; generation: string; local: string; whole: boolean;
};
export type Decision = { collision: Collision; choice: 'local' | 'remote' };
export type WorkspaceResult = Collision | { state: 'protected'; collision: Collision } | { state: 'synced' | 'pending' };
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

function receive(base: WorkspaceBase, page: WorkspacePage): WorkspaceBase {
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

export async function exchangeWorkspace(accountId: string, replica: Replica, store: WorkspaceStore,
  api: WorkspaceTransport, decision?: Decision, recentlyChecked = false): Promise<WorkspaceResult> {
  const { flight, ...saved } = await store.load();
  let base = saved;
  if (recentlyChecked && !decision && !flight && base.rev && same(projectWorkspace(replica.read().state), base.documents))
    return { state: 'synced' };
  if (flight) {
    if (flight.accountId !== accountId || flight.expectedRev !== base.rev || flight.generation !== base.generation)
      throw Error('Invalid queued request.');
    // Check an interrupted payload against the same schema as a fresh download.
    hydrateWorkspace(initialWorkspace(), patch(base.documents, flight.changes));
    await deliver(base, flight, store, api);
    const { generation, rev, documents } = await store.load();
    base = { generation, rev, documents };
  }
  const page = await api.pull({ action: 'workspacePull', accountId, generation: base.generation, afterRev: base.rev });
  const remote = receive(base, page);
  const { state, saved: expected } = replica.read();
  const local = projectWorkspace(state);
  const generation = page.generation;
  const rev = page.rev;
  // localStorage can be cleared independently of IndexedDB. A missing
  // workspace is never a request to delete the account's dashboards.
  const initial = page.reset || !base.rev || expected === null;
  const empty = initial && same(local, projectWorkspace(initialWorkspace()));
  if (rev && (page.reset || rev !== base.rev)) hydrateWorkspace(initialWorkspace(), remote.documents);

  const localSignature = () => stableJson(local);
  const collision = (keys: string[], whole: boolean): Collision =>
    ({ state: 'conflict', keys, rev, generation, local: localSignature(), whole });
  const choice = decision && decision.collision.generation === generation && decision.collision.rev === rev &&
    decision.collision.local === localSignature() ? decision.choice : undefined;

  let target = local;
  if (rev && !same(local, remote.documents)) {
    if (initial) {
      if (!empty && !choice) return collision(['workspace'], true);
      target = empty || choice === 'remote' ? remote.documents : local;
    } else {
      const mine = difference(base.documents, local);
      const theirs = difference(base.documents, remote.documents);
      const overlap = Object.keys(mine).filter(key => Object.hasOwn(theirs, key) && !same(mine[key], theirs[key]));
      if (overlap.length && !choice) return collision(overlap, false);
      if (decision?.collision.whole && choice) target = choice === 'remote' ? remote.documents : local;
      else {
        if (choice === 'remote') for (const key of overlap) delete mine[key];
        target = patch(remote.documents, mine);
        // Disjoint documents can still be dependent (deleted parent and edited
        // child). Refuse a partial merge and request an explicit whole choice.
        if (!same(target, remote.documents) && !same(target, local)) {
          try { hydrateWorkspace(initialWorkspace(), target); }
          catch { return collision(['workspace'], true); }
        }
      }
    }
  }

  let raw = expected;
  if (!same(local, target)) {
    let next: Workspace;
    try { next = hydrateWorkspace(state, target); }
    catch (error) {
      if (error instanceof LocalDependencyError) return { state: 'protected', collision: collision(['workspace'], true) };
      throw error;
    }
    await store.checkpoint(expected ?? serializeWorkspace(state));
    if (!await replica.replace(expected, next)) return { state: 'pending' };
    const updated = replica.read();
    if (!same(projectWorkspace(updated.state), target)) return { state: 'pending' };
    raw = updated.saved;
  }

  if (page.reset || base.rev !== rev) await store.commit(remote);
  const changes = difference(remote.documents, target);
  if (!Object.keys(changes).length) return { state: 'synced' };
  if (replica.read().saved !== raw) return { state: 'pending' };
  hydrateWorkspace(initialWorkspace(), target);
  const write: WorkspaceWrite = { action: 'workspaceWrite', accountId, generation, expectedRev: rev,
    commandId: crypto.randomUUID(), changes };
  await store.reserve(write);
  if (!await deliver(remote, write, store, api)) return { state: 'pending' };
  return { state: replica.read().saved === raw ? 'synced' : 'pending' };
}
