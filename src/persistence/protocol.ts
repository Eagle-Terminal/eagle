// The server derives ownership from the verified session. accountId is an
// additional guard against sending a late request as another signed-in user.
export type DocumentValue = Record<string, unknown> | null;
export type SyncDocument = { key: string; rev: number; value: DocumentValue };
export type PullRequest = { action: 'syncPull'; accountId: string; generation?: string; cursor?: number };
export type PullResult = {
  generation: string; cursor: number; reset: boolean; more: boolean; documents: SyncDocument[];
};
export type WriteRequest = {
  action: 'syncWrite'; accountId: string; generation: string; commandId: string;
  key: string; expectedRev: number; value: DocumentValue;
};
export type WriteResult = { rev: number };
export interface SyncTransport {
  pull(body: PullRequest): Promise<PullResult>;
  write(body: WriteRequest): Promise<WriteResult>;
}
