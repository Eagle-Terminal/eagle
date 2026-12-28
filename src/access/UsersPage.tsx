import { useContext, useEffect, useRef, useState } from 'react';
import { AccountDialog } from '../AccountPages.tsx';
import { normalizeSearch, SearchField } from '../dashboard/SearchField.tsx';
import { eagleFetch, hasAccessSession } from '../eagleFetch.ts';
import { AccessActor } from './actor.ts';
import type { Actor } from './actor.ts';
import './users.css';

type User = Actor & {
  status: 'pending' | 'active' | 'suspended' | 'revoked';
  expiresAt: string | null; rev: number; createdAt: string;
  email: string | null; invitedEmail: string | null; username: string | null;
};
type TeamRecovery = { id: string; name: string; previousOwnerId: string; candidates: string[] };
type UserChange = { action: 'approve' | 'suspend' | 'revoke' | 'setRole'; targetId: string; expectedRev: number; role?: Actor['role'] };
type Change = UserChange | { action: 'recoverTeam'; teamId: string; previousOwnerId: string; targetId: string; expectedRev: number };
type Confirmation = { title: string; person: string; detail: string; change: Change };

const statuses = { pending: 'Pending', active: 'Active', suspended: 'Suspended', expired: 'Expired', revoked: 'Revoked' };
const roles = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const registrationDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

async function request(command: Change | { action: 'listAccounts'; includeRecovery?: boolean }, signal: AbortSignal) {
  if (!hasAccessSession()) throw new Error('Session ended');
  const response = await eagleFetch('/api/access', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    body: JSON.stringify(command.action === 'listAccounts' ? command : { ...command, commandId: crypto.randomUUID() }),
  });
  if (!response.ok) throw response.status;
  return response.json();
}

function statusOf(user: User): keyof typeof statuses {
  return user.status !== 'revoked' && user.expiresAt && Date.parse(user.expiresAt) <= Date.now() ? 'expired' : user.status;
}

function addressOf(user: User) {
  return user.email ?? user.invitedEmail ?? user.id;
}

function dateOf(value: string) {
  return Number.isFinite(Date.parse(value)) ? registrationDate.format(new Date(value)) : '—';
}

export function UsersPage() {
  const actor = useContext(AccessActor);
  if (!hasAccessSession() || !actor || (actor.role !== 'owner' && actor.role !== 'admin')) return null;
  return <Users key={actor.id + actor.role} actor={actor} />;
}

function Users({ actor }: { actor: Actor }) {
  const [users, setUsers] = useState<User[]>();
  const [unmanaged, setUnmanaged] = useState<TeamRecovery[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [confirm, setConfirm] = useState<Confirmation>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const operation = useRef<AbortController | null>(null);

  async function refresh(change?: Change) {
    if (operation.current) return;
    const controller = operation.current = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setFailure('');
    setNotice('');
    setConfirm(undefined);
    try {
      let conflict = false;
      if (change) {
        try {
          await request(change, signal);
        } catch (error) {
          if (error !== 409) throw error;
          conflict = true;
        }
        if (signal.aborted) return;
      }
      const directory = await request({ action: 'listAccounts', includeRecovery: actor.role === 'owner' || undefined }, signal);
      // Older API deployments return only the directory.
      const list = Array.isArray(directory) ? directory : directory.users;
      const teams = actor.role === 'owner' && !Array.isArray(directory) ? directory.teams : [];
      if (!Array.isArray(list) || !Array.isArray(teams)) throw new Error('Invalid user list');
      if (signal.aborted) return;
      setUsers(list);
      setUnmanaged(teams);
      if (change?.action === 'recoverTeam') {
        if (conflict) setFailure('Team access changed. Review the updated list.');
        else setNotice('Team manager assigned.');
      } else if (conflict) setFailure('This user changed before your action was applied. Review the updated list and try again.');
      else if (change) setNotice('User updated.');
    } catch (error) {
      if (signal.aborted) return;
      // The change may have been applied. Never offer actions on a stale list.
      setUsers(undefined);
      setFailure(error === 403 || error === 401 ? 'Access denied. Check your permissions.'
        : 'Could not verify the current user list. Refresh before trying again.');
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

  // Revalidation hides the terminal and runs this again when it reopens.
  useEffect(() => {
    void refresh();
    return () => { operation.current?.abort(); operation.current = null; };
  }, []);

  function actions(user: User) {
    if (user.id === actor.id || user.status === 'revoked' || (actor.role !== 'owner' && user.role !== 'member')) return null;
    const shown = statusOf(user);
    const button = (action: UserChange['action'], label: string, detail: string, role?: Actor['role']) =>
      <button key={label} type="button" className="settings-button" aria-label={label + ' ' + addressOf(user)}
        onClick={() => setConfirm({
          title: label, person: addressOf(user), detail,
          change: { action, targetId: user.id, expectedRev: user.rev, role },
        })}>{label}</button>;
    return <div className="account-actions">
      {user.role !== 'owner' && <>
        {shown === 'pending' && button('approve', 'Approve', 'This user will gain access to Eagle.')}
        {shown === 'suspended' && button('approve', 'Reinstate', 'This user will regain access to Eagle and must sign in again.')}
        {shown === 'active' && button('suspend', 'Suspend', 'Access is blocked immediately, including open sessions. Suspension is reversible. They must sign in again after reinstatement. Their Journal links will stop working permanently.')}
        {user.status === 'pending'
          ? button('revoke', 'Reject', 'This request will be permanently rejected. The same account cannot be approved later.')
          : button('revoke', 'Revoke', 'Access is blocked immediately and permanently. This cannot be undone. This account cannot be approved again. Their Journal links will stop working. If all managers are revoked, an Eagle owner can assign another eligible team member.')}
      </>}
      {actor.role === 'owner' && shown === 'active' && <>
        {user.role === 'member' && button('setRole', 'Make admin', 'Administrators can approve, suspend, reinstate and revoke members.', 'admin')}
        {user.role === 'admin' && button('setRole', 'Remove admin', 'This user will become a member and lose administrative permissions. Their access to Eagle continues.', 'member')}
        {user.role === 'owner' && button('setRole', 'Make member', 'This owner will become a member and lose all administrative permissions.', 'member')}
        {user.role === 'owner' && button('setRole', 'Make admin', 'This owner will become an administrator, able to manage members only.', 'admin')}
        {user.role !== 'owner' && !user.expiresAt && button('setRole', 'Make owner', 'Owners can manage all administrators, appoint other owners and change your role.', 'owner')}
      </>}
    </div>;
  }

  const search = normalizeSearch(query);
  const matches = users?.filter(user => (!status || statusOf(user) === status) && (!role || user.role === role)
    && normalizeSearch(addressOf(user) + ' @' + (user.username ?? '')).includes(search));
  const pending = users?.filter(user => statusOf(user) === 'pending').length ?? 0;

  return <div className="settings-content users-page">
    <h1>Users</h1>
    <fieldset className="settings-card" disabled={busy}>
      <legend>User access</legend>
      <div className="account-actions">
        {users && <p role="status">{users.length} {users.length === 1 ? 'user' : 'users'} · {pending} pending</p>}
        <button type="button" className="settings-button" onClick={() => refresh()}>Refresh</button>
      </div>
      {busy && <p role="status">{users ? 'Updating…' : 'Loading users…'}</p>}
      {failure && <p role="alert">{failure}</p>}
      {notice && <p role="status">{notice}</p>}
      {users && matches && <>
        <div className="users-filters">
          <SearchField label="Search users" placeholder="Search email or username" value={query} onChange={setQuery} />
          <select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="Filter by role" value={role} onChange={event => setRole(event.target.value)}>
            <option value="">All roles</option>
            {Object.entries(roles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        {!users.length ? <p>No users yet.</p> : !matches.length ? <p>No users match these filters.</p>
          // The narrow layout changes display, which drops native table roles.
          : <table role="table" aria-label="Users">
            <thead role="rowgroup"><tr role="row">
              {['Email', 'Username', 'Registered', 'Status', 'Role', 'Actions'].map(label =>
                <th key={label} role="columnheader" scope="col">{label}</th>)}
            </tr></thead>
            <tbody role="rowgroup">{matches.map(user => {
              const shown = statusOf(user);
              return <tr key={user.id} role="row" data-user={user.id}>
                <th role="rowheader" scope="row">{addressOf(user)}{user.id === actor.id && ' (you)'}</th>
                <td role="cell" data-label="Username">{user.username ? '@' + user.username : '—'}</td>
                <td role="cell" data-label="Registered">{dateOf(user.createdAt)}</td>
                <td role="cell" data-label="Status"><span className="user-status" data-status={shown}>{statuses[shown]}</span>
                  {user.expiresAt && shown !== 'revoked' && <small>{shown === 'expired' ? 'Since ' : 'Until '}{dateOf(user.expiresAt)}</small>}</td>
                <td role="cell" data-label="Role">{roles[user.role]}</td>
                <td role="cell">{actions(user)}</td>
              </tr>;
            })}</tbody>
          </table>}
        <p>Suspension is reversible. Revocation and rejection are permanent.</p>
        {unmanaged.map(team => <div key={team.id} className="account-actions">
          <p>Team without a manager · {team.name}</p>
          {team.candidates.length === 0 && <small>No other active member is eligible. Team data is preserved.</small>}
          {team.candidates.map(id => {
            const user = users.find(item => item.id === id);
            if (!user || user.id === actor.id || statusOf(user) !== 'active') return null;
            return <button key={id} type="button" className="settings-button" onClick={() => setConfirm({
              title: 'Assign team manager', person: addressOf(user),
              detail: 'Transfer ownership of ' + team.name + ' to this member? They will manage this team and its shared content. Their Eagle role will stay the same.',
              change: { action: 'recoverTeam', teamId: team.id, previousOwnerId: team.previousOwnerId, targetId: id, expectedRev: user.rev },
            })}>Assign @{user.username}</button>;
          })}
        </div>)}
      </>}
    </fieldset>
    {confirm && <AccountDialog title={confirm.title} onCancel={() => setConfirm(undefined)}>
      <strong>{confirm.person}</strong>
      <p>{confirm.detail}</p>
      <div className="account-actions">
        <button type="button" className="settings-button" onClick={() => setConfirm(undefined)}>Cancel</button>
        <button type="button" className="settings-button account-primary" onClick={() => refresh(confirm.change)}>Confirm</button>
      </div>
    </AccountDialog>}
  </div>;
}
