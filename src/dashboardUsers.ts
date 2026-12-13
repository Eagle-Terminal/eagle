const statuses = ['pending', 'member', 'admin', 'declined', 'removed'] as const;
export type DashboardUserStatus = typeof statuses[number];
export type DashboardUser = { id: string; name: string; status: DashboardUserStatus };
export const dashboardOwner = 'owner';
export const newDashboardRequester = 'new';
export const emptyDashboardUsers: readonly DashboardUser[] = [];

export type DashboardUserChange =
  | { kind: 'request'; id: string; name: string }
  | { kind: 'request-again' }
  | { kind: 'approve' | 'decline' | 'promote' | 'remove'; id: string };

const userLimit = 200;
const validName = (name: unknown): name is string => typeof name === 'string' && name.trim() === name && name.length > 0 && name.length <= 80;
const validId = (id: unknown): id is string => typeof id === 'string' &&
  id !== dashboardOwner && id !== newDashboardRequester && /^[a-zA-Z0-9-]{1,80}$/.test(id);
const nameKey = (name: string) => name.toLowerCase();

export function validDashboardUsers(users: DashboardUser[]) {
  return Array.isArray(users) && users.length <= userLimit && users.every(user =>
    user && validId(user.id) && validName(user.name) && statuses.includes(user.status)) &&
    new Set(users.map(user => user.id)).size === users.length && new Set(users.map(user => nameKey(user.name))).size === users.length;
}

export function canManageDashboardUsers(users: readonly DashboardUser[], actor: string) {
  return actor === dashboardOwner || users.some(user => user.id === actor && user.status === 'admin');
}

export function changeDashboardUsers(users: readonly DashboardUser[], actor: string, change: DashboardUserChange): DashboardUser[] | undefined {
  if (change.kind === 'request') {
    const { id, name } = change;
    if (actor !== newDashboardRequester || !validId(id) || !validName(name) || users.length >= userLimit ||
      users.some(user => user.id === id || nameKey(user.name) === nameKey(name))) return;
    return [...users, { id, name, status: 'pending' }];
  }
  const target = users.find(user => user.id === (change.kind === 'request-again' ? actor : change.id));
  if (!target) return;
  if (change.kind === 'request-again') {
    if (target.status !== 'declined' && target.status !== 'removed') return;
    return users.map(user => user === target ? { ...user, status: 'pending' } : user);
  }
  if (!canManageDashboardUsers(users, actor) || target.id === actor) return;
  let status: DashboardUserStatus;
  if (change.kind === 'approve' && target.status === 'pending') status = 'member';
  else if (change.kind === 'decline' && target.status === 'pending') status = 'declined';
  else if (change.kind === 'promote' && target.status === 'member') status = 'admin';
  else if (change.kind === 'remove' && (target.status === 'member' || target.status === 'admin')) status = 'removed';
  else return;
  return users.map(user => user === target ? { ...user, status } : user);
}
