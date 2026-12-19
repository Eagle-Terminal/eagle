import type { Profile } from '../appearance.ts';
import { validNoteImage } from './marketNotes.ts';

export const teamRoles = ['Manager', 'Analyst', 'Trader'] as const;
export type TeamRole = typeof teamRoles[number];
export type TeamProfile = { id: string; name: string; username?: string };
type Membership = { profileId: string; role: TeamRole };
type PendingMembership = Membership & { direction: 'request' | 'invite' };
export type TeamContent = { kind: 'note' | 'watchlist' | 'metrics'; title: string; text: string };
export type TeamAudience = { everyone: boolean; roles: TeamRole[]; people: string[] };
export type TeamItem = { id: string; ownerId: string; content: TeamContent; audience: TeamAudience };
export type Team = { id: string; name: string; ownerId: string; members: Membership[]; pending: PendingMembership[]; library: TeamItem[] };
type TeamMessage = { id: string; room: string; senderId: string; sentAt: number; text: string; photo?: string; content?: TeamContent };
export type TeamWorkspace = { profiles: TeamProfile[]; teams: Team[]; messages: TeamMessage[] };
export const emptyTeams: TeamWorkspace = { profiles: [], teams: [], messages: [] };
export const privateAudience: TeamAudience = { everyone: false, roles: [], people: [] };
export const localTeamProfileId = 'local-user';

export function normalizeTeamUsername(value: string | undefined) {
  const username = typeof value === 'string' ? value.trim().replace(/^@/, '') : undefined;
  return username && /^[\p{L}\p{N}_.-]{1,40}$/u.test(username) ? username : undefined;
}

export function findTeamUsername(people: readonly TeamProfile[], input: string) {
  const key = normalizeTeamUsername(input)?.toLowerCase();
  return key ? people.find(profile => profile.username?.toLowerCase() === key) : undefined;
}

export function teamHandle(profile: TeamProfile | undefined) {
  return profile?.username ? '@' + profile.username : 'Username not set';
}

export function eagleTeamProfile(profile?: Profile): TeamProfile {
  return { id: localTeamProfileId, name: profile?.name?.trim() || 'You', username: normalizeTeamUsername(profile?.username) };
}

export function syncEagleTeamProfile(state: TeamWorkspace, profile?: Profile): TeamWorkspace {
  const next = eagleTeamProfile(profile);
  const old = state.profiles.find(item => item.id === localTeamProfileId);
  if (!old) return next.username ? { ...state, profiles: [...state.profiles, next] } : state;
  if (old.username === next.username && old.name === next.name) return state;
  return { ...state, profiles: state.profiles.map(item => item === old ? next : item) };
}

type TeamCommandData =
  | { type: 'request'; role: TeamRole }
  | { type: 'invite'; profileId: string; role: TeamRole }
  | { type: 'role'; profileId: string; role: TeamRole }
  | { type: 'resolve'; profileId: string; accept: boolean }
  | { type: 'share'; id: string; content: TeamContent }
  | { type: 'access'; id: string; audience: TeamAudience }
  | { type: 'unshare'; id: string };

export type TeamCommand =
  | { type: 'profile'; id: string; username: string }
  | { type: 'preview-username'; username: string }
  | { type: 'create'; id: string; name: string }
  | { type: 'invite'; teamId: string; username: string; role: TeamRole }
  | ({ teamId: string } & Exclude<TeamCommandData, { type: 'invite' }>)
  | ({ type: 'send' } & Omit<TeamMessage, 'senderId'>);

export const memberRole = (team: Team, profileId: string) => team.members.find(member => member.profileId === profileId)?.role;
export const directRoom = (first: string, second: string) => 'direct:' + [first, second].sort().join(':');

export function canReadTeamItem(team: Team, item: TeamItem, viewer: string) {
  const role = memberRole(team, viewer);
  return Boolean(role && (role === 'Manager' || item.ownerId === viewer || item.audience.everyone ||
    item.audience.roles.includes(role) || item.audience.people.includes(viewer)));
}

function canOpenRoom(state: TeamWorkspace, room: string, viewer: string) {
  if (!state.profiles.some(profile => profile.id === viewer)) return false;
  if (room === 'global') return true;
  if (room.startsWith('team:')) {
    const team = state.teams.find(item => item.id === room.slice(5));
    return Boolean(team && memberRole(team, viewer));
  }
  const [scope, first, second] = room.split(':');
  return scope === 'direct' && first !== second && room === directRoom(first, second) &&
    (first === viewer || second === viewer) &&
    state.profiles.some(profile => profile.id === (first === viewer ? second : first));
}

export function messagesFor(state: TeamWorkspace, room: string, viewer: string) {
  return canOpenRoom(state, room, viewer) ? state.messages.filter(message => message.room === room) : [];
}

function changeTeam(team: Team, actor: string, command: TeamCommandData): Team {
  const role = memberRole(team, actor);
  const isManager = role === 'Manager';
  switch (command.type) {
    case 'request':
    case 'invite': {
      const profileId = command.type === 'invite' ? command.profileId : actor;
      if ((command.type === 'invite' && !isManager) || memberRole(team, profileId) ||
        team.pending.some(item => item.profileId === profileId)) return team;
      return { ...team, pending: [...team.pending, { profileId, role: command.role, direction: command.type }] };
    }
    case 'resolve': {
      const pending = team.pending.find(item => item.profileId === command.profileId);
      if (!pending || (pending.direction === 'request' ? !isManager : pending.profileId !== actor)) return team;
      return { ...team, pending: team.pending.filter(item => item !== pending),
        members: command.accept ? [...team.members, { profileId: pending.profileId, role: pending.role }] : team.members };
    }
    case 'role':
      if (!isManager || command.profileId === team.ownerId || !memberRole(team, command.profileId)) return team;
      return { ...team, members: team.members.map(item => item.profileId === command.profileId ? { ...item, role: command.role } : item) };
    case 'share':
      if (!role || team.library.some(item => item.id === command.id)) return team;
      return { ...team, library: [...team.library, { id: command.id, ownerId: actor, content: command.content, audience: privateAudience }] };
    case 'access':
      if (!isManager || !team.library.some(item => item.id === command.id)) return team;
      return { ...team, library: team.library.map(item => item.id === command.id ? { ...item, audience: command.audience } : item) };
    case 'unshare': {
      const shared = team.library.find(item => item.id === command.id);
      if (!role || !shared || (!isManager && shared.ownerId !== actor)) return team;
      return { ...team, library: team.library.filter(item => item !== shared) };
    }
  }
}

export function applyTeamCommand(state: TeamWorkspace, actor: string, command: TeamCommand): TeamWorkspace {
  if (command.type === 'profile' || command.type === 'preview-username') {
    const username = normalizeTeamUsername(command.username);
    const id = command.type === 'profile' ? command.id : actor;
    if (!username || id === localTeamProfileId || state.profiles.some(profile =>
      profile.id !== id && profile.username?.toLowerCase() === username.toLowerCase())) return state;
    const existing = state.profiles.find(profile => profile.id === id);
    if (command.type === 'profile') return existing ? state
      : { ...state, profiles: [...state.profiles, { id, name: username, username }] };
    return existing ? { ...state, profiles: state.profiles.map(profile => profile === existing ? { ...profile, username } : profile) } : state;
  }
  const sender = state.profiles.find(profile => profile.id === actor);
  if (!sender?.username) return state;
  if (command.type === 'create') {
    const name = command.name.trim();
    if (!name || state.teams.some(team => team.id === command.id)) return state;
    return { ...state, teams: [...state.teams, { id: command.id, name, ownerId: actor,
      members: [{ profileId: actor, role: 'Manager' }], pending: [], library: [] }] };
  }
  if (command.type === 'send') {
    const { type: _, ...message } = command;
    if (!canOpenRoom(state, message.room, actor) || state.messages.some(item => item.id === message.id)) return state;
    if (message.room.startsWith('direct:')) {
      const recipient = message.room.split(':').slice(1).find(id => id !== actor);
      if (!state.profiles.some(profile => profile.id === recipient && profile.username)) return state;
    }
    return { ...state, messages: [...state.messages, { ...message, senderId: actor, text: message.text.trim() }] };
  }
  if (!('teamId' in command)) return state;
  const team = state.teams.find(item => item.id === command.teamId);
  if (!team) return state;
  const recipient = command.type === 'invite' ? findTeamUsername(state.profiles, command.username) : undefined;
  if (command.type === 'invite' && !recipient) return state;
  const next = changeTeam(team, actor, command.type === 'invite' ? { ...command, profileId: recipient!.id } : command);
  return next === team ? state : { ...state, teams: state.teams.map(item => item === team ? next : item) };
}

const validId = (id: string) => typeof id === 'string' && /^[a-z0-9-]{1,60}$/i.test(id);
const validName = (name: string) => typeof name === 'string' && name.trim().length > 0 && name.length <= 80;
const validRole = (role: TeamRole) => teamRoles.includes(role);
const validContent = (content: TeamContent) => Boolean(content) && ['note', 'watchlist', 'metrics'].includes(content.kind) &&
  typeof content.title === 'string' && content.title.length > 0 && content.title.length <= 160 &&
  typeof content.text === 'string' && content.text.length <= 365_000;

export function validTeamWorkspace(state: TeamWorkspace) {
  if (!state || !Array.isArray(state.profiles) || !Array.isArray(state.teams) || !Array.isArray(state.messages)) return false;
  if (!state.profiles.every(profile => profile && validId(profile.id) && validName(profile.name) &&
    (profile.username === undefined || normalizeTeamUsername(profile.username) === profile.username))) return false;
  const usernames = state.profiles.flatMap(profile => profile.username ? [profile.username.toLowerCase()] : []);
  if (new Set(usernames).size !== usernames.length) return false;
  const profiles = new Set(state.profiles.map(profile => profile.id));
  const membership = (member: Membership) => member && profiles.has(member.profileId) && validRole(member.role);
  if (profiles.size !== state.profiles.length || !state.teams.every(team => team && validId(team.id) && validName(team.name) &&
    profiles.has(team.ownerId) && Array.isArray(team.members) && team.members.every(membership) &&
    team.members.some(member => member.profileId === team.ownerId && member.role === 'Manager') &&
    new Set(team.members.map(member => member.profileId)).size === team.members.length &&
    Array.isArray(team.pending) && team.pending.every(item => membership(item) && ['request', 'invite'].includes(item.direction)) &&
    Array.isArray(team.library) && team.library.every(item => item && validId(item.id) && profiles.has(item.ownerId) && validContent(item.content) &&
      item.audience && typeof item.audience.everyone === 'boolean' &&
      Array.isArray(item.audience.roles) && item.audience.roles.every(validRole) &&
      Array.isArray(item.audience.people) && item.audience.people.every(id => Boolean(memberRole(team, id)))))) return false;
  if (new Set(state.teams.map(team => team.id)).size !== state.teams.length) return false;
  return state.messages.every(message => message && validId(message.id) && profiles.has(message.senderId) &&
    Number.isFinite(message.sentAt) && Math.abs(message.sentAt) <= 8.64e15 && typeof message.text === 'string' && message.text.length <= 4000 &&
    typeof message.room === 'string' && canOpenRoom(state, message.room, message.senderId) &&
    (message.photo === undefined || validNoteImage(message.photo)) && (message.content === undefined || validContent(message.content)) &&
    Boolean(message.text || message.photo || message.content));
}
