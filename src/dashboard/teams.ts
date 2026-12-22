export const teamRoles = ['Manager', 'Analyst', 'Trader'] as const;
export type TeamRole = typeof teamRoles[number];
export type TeamProfile = { id: string; username: string };
type Membership = { profileId: string; role: TeamRole };
type PendingMembership = Membership & { direction: 'request' | 'invite' };
export type TeamContent = { kind: 'note' | 'watchlist' | 'metrics' | 'thesis'; title: string; text: string };
export type TeamAudience = { everyone: boolean; roles: TeamRole[]; people: string[] };
export type TeamItem = { id: string; ownerId: string; content: TeamContent; audience: TeamAudience };
export type Team = { id: string; name: string; ownerId: string; members: Membership[]; pending: PendingMembership[]; library: TeamItem[] };
export type TeamMessage = {
  id: string; senderId: string; senderUsername: string; sentAt: number; text: string; photo?: string; content?: TeamContent;
};

export type TeamCommand =
  | { type: 'create'; id: string; name: string }
  | { type: 'send'; room: string; id: string; text: string; photo?: string; content?: TeamContent }
  | ({ teamId: string } & (
    | { type: 'request'; role: TeamRole }
    | { type: 'invite'; username: string; role: TeamRole }
    | { type: 'role'; profileId: string; role: TeamRole }
    | { type: 'resolve'; profileId: string; accept: boolean }
    | { type: 'share'; id: string; content: TeamContent }
    | { type: 'access'; id: string; audience: TeamAudience }
    | { type: 'unshare'; id: string }
  ));

export function normalizeTeamUsername(value: string) {
  const username = value.trim().replace(/^@/, '');
  return /^[\p{L}\p{N}_.-]{1,40}$/u.test(username) ? username : undefined;
}

export function teamHandle(profile: TeamProfile | undefined) {
  return profile ? '@' + profile.username : 'Unknown member';
}

export const memberRole = (team: Team, profileId: string) => team.members.find(member => member.profileId === profileId)?.role;
export const directRoom = (first: string, second: string) => 'direct:' + [first, second].sort().join(':');
