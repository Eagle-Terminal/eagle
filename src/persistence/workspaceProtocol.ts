export type WorkspaceDocuments = Record<string, Record<string, unknown>>;
export type WorkspaceDelta = Record<string, Record<string, unknown> | null>;
export type WorkspaceBase = { generation?: string; rev: number; documents: WorkspaceDocuments };
export type SyncScope = 'workspace' | 'journal' | 'builder';
export type WorkspacePull = { action: `${SyncScope}Pull`; accountId: string; generation?: string; afterRev?: number };
export type WorkspacePage = { generation: string; rev: number; reset: boolean; changes: WorkspaceDelta };
export type WorkspaceWrite = {
  action: `${SyncScope}Write`; accountId: string; generation: string; commandId: string;
  expectedRev: number; changes: WorkspaceDelta;
};
export type ReplicaState = WorkspaceBase & { flight?: WorkspaceWrite };
export interface WorkspaceStore {
  load(): Promise<ReplicaState>;
  reserve(write: WorkspaceWrite): Promise<void>;
  commit(base: WorkspaceBase): Promise<void>;
  checkpoint(raw: string): Promise<void>;
  recovery(): Promise<string | null>;
  close(): void;
}
export interface WorkspaceTransport {
  pull(command: WorkspacePull): Promise<WorkspacePage>;
  write(command: WorkspaceWrite): Promise<{ rev: number }>;
}

export function isSyncUUID(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export function isWorkspaceKey(key: string) {
  return typeof key === 'string' && /^[a-z][A-Za-z0-9._:-]{0,199}$/.test(key);
}

// PostgreSQL JSONB may reorder object fields. Arrays retain user ordering.
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}
