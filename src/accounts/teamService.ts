import { delivered, storageState } from '../monitor/delivery.ts';
import { eagleTeamFetch } from '../eagleFetch.ts';
import type { Team, TeamCommand, TeamMessage, TeamProfile } from '../dashboard/teams.ts';
import type { ThesisAudit, ThesisDecision } from '../dashboard/theses.ts';
import type { JournalShare, JournalShareSummary } from '../dashboard/journalShare.ts';

export type TeamDirectory = { teams: Team[]; profiles: TeamProfile[]; contacts: string[] };

export class TeamServiceError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

async function rpc<T>(name: string, args?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await eagleTeamFetch(name, args, signal);
  const data = await response.json();
  if (!signal?.aborted && ['eagle_team_state', 'eagle_team_messages'].includes(name)) {
    delivered('storage', 'team', storageState(response.status, !!data && typeof data === 'object'));
  }
  if (!response.ok) throw new TeamServiceError('The Eagle Team request failed.', data?.code ?? '');
  return data as T;
}

export const getAccountProfile = (signal?: AbortSignal) => rpc<TeamProfile | null>('eagle_team_profile', undefined, signal);
export const setAccountUsername = (value: string) => rpc<TeamProfile>('eagle_team_set_username', { value });
export const findAccountUsername = (value: string, signal?: AbortSignal) => rpc<TeamProfile | null>('eagle_team_find_username', { value }, signal);
export const getTeamDirectory = (signal?: AbortSignal) => rpc<TeamDirectory>('eagle_team_state', undefined, signal);
export const getTeamMessages = (room: string, signal?: AbortSignal) => rpc<TeamMessage[]>('eagle_team_messages', { room_name: room }, signal);
export const sendTeamCommand = (command: TeamCommand) => rpc<boolean>('eagle_team_command', { command });
export const getThesisReviews = (id: string, signal?: AbortSignal) => rpc<ThesisAudit[]>('eagle_team_thesis_reviews', { item_id: id }, signal);
export const saveThesisReview = (id: string, decision: ThesisDecision, comment: string) =>
  rpc<ThesisAudit[]>('eagle_team_thesis_reviews', { item_id: id, decision, comment });
export const getJournalShares = (team: string, signal?: AbortSignal) =>
  rpc<JournalShareSummary[]>('eagle_team_journal_shares', { action: 'list', team, share: null, snapshot: null, source: null }, signal);
export const publishJournalShare = (team: string, share: string | null, source: string, snapshot: JournalShare) =>
  rpc<string | null>('eagle_team_journal_shares', { action: 'publish', team, share, snapshot, source });
export const revokeJournalShare = (team: string, share: string) =>
  rpc<boolean>('eagle_team_journal_shares', { action: 'revoke', team, share, snapshot: null, source: null });
