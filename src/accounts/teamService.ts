import { createClient } from '@supabase/supabase-js';
import type { TeamCommand, TeamProfile, TeamWorkspace } from '../dashboard/teams.ts';

const url = import.meta.env?.VITE_SUPABASE_URL;
const key = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY;
export const accountServiceExpected = Boolean(url || key);
export const supabase = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : undefined;

export type TeamDirectory = Pick<TeamWorkspace, 'teams' | 'profiles'> & { contacts: string[] };
export type ConnectedMessage = TeamWorkspace['messages'][number] & { senderUsername: string };

export class TeamServiceError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

async function rpc<T>(name: string, args?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (!supabase) throw new Error('The Eagle account service is unavailable.');
  let query = supabase.rpc(name, args);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw new TeamServiceError(error.message, error.code);
  return data as T;
}

export const getAccountProfile = (signal?: AbortSignal) => rpc<TeamProfile | null>('eagle_team_profile', undefined, signal);
export const setAccountUsername = (value: string) => rpc<TeamProfile>('eagle_team_set_username', { value });
export const findAccountUsername = (value: string, signal?: AbortSignal) => rpc<TeamProfile | null>('eagle_team_find_username', { value }, signal);
export const getTeamDirectory = (signal?: AbortSignal) => rpc<TeamDirectory>('eagle_team_state', undefined, signal);
export const getTeamMessages = (room_name: string, signal?: AbortSignal) => rpc<ConnectedMessage[]>('eagle_team_messages', { room_name }, signal);
export const sendTeamCommand = (command: TeamCommand) => rpc<boolean>('eagle_team_command', { command });
