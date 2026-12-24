import assert from 'node:assert/strict';
import { initialWorkspace, type Workspace } from '../src/workspace.ts';
import { exchangeWorkspace, type Decision, type SyncCodec } from '../src/persistence/workspaceSync.ts';
import type { ReplicaState, WorkspaceDelta, WorkspaceStore, WorkspaceTransport, WorkspaceWrite } from '../src/persistence/workspaceProtocol.ts';

export function pair(codec?: SyncCodec) {
  const account = crypto.randomUUID();
  const generation = crypto.randomUUID();
  const history: WorkspaceWrite[] = [];
  let lose = false;
  const api: WorkspaceTransport = {
    async pull({ afterRev, generation: from }) {
      const changes: WorkspaceDelta = {};
      for (const item of history.slice(from === generation ? afterRev : 0)) Object.assign(changes, item.changes);
      return { generation, rev: history.length, changes, reset: generation !== from };
    },
    async write(body) {
      const i = history.findIndex(w => w.commandId === body.commandId);
      if (i >= 0) { assert.deepEqual(body, history[i]); return { rev: i + 1 }; }
      assert.equal(body.expectedRev, history.length);
      history.push(structuredClone(body));
      if (lose) { lose = false; throw Error('Disconnected'); }
      return { rev: history.length };
    },
  };
  function device() {
    let record: ReplicaState = { rev: 0, documents: {} };
    let backup: string | null = null;
    const store: WorkspaceStore = {
      async load() { return structuredClone(record); },
      async reserve(body) { record.flight = structuredClone(body); },
      async commit(base) { record = structuredClone(base); },
      async checkpoint(raw) { backup = raw; },
      async recovery() { return backup; }, close() {},
    };
    const replica = {
      state: initialWorkspace(), cleared: false,
      read() { return { state: this.state, saved: this.cleared ? null : JSON.stringify(this.state) }; },
      async replace(expected: string | null, next: Workspace) {
        if (expected !== this.read().saved) return false;
        this.state = next;
        this.cleared = false;
        return true;
      },
      run(decision?: Decision) { return exchangeWorkspace(account, replica, store, api, decision, false, codec); },
      store,
    };
    return replica;
  }
  const a = device();
  a.state.looseDashboards.push({ id: 'one', name: 'Desk', bookmarked: true });
  return { a, b: device(), history, api, disconnect() { lose = true; } };
}
