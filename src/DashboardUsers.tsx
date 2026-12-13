import { useState } from 'react';
import { canManageDashboardUsers, dashboardOwner, emptyDashboardUsers, newDashboardRequester } from './dashboardUsers.ts';
import type { DashboardUserChange, DashboardUserStatus } from './dashboardUsers.ts';
import type { ApplyAction } from './useWorkspace.ts';
import type { LocatedDashboard } from './workspace.ts';

const statusLabels: Record<DashboardUserStatus, string> = {
  pending: 'Pending approval', member: 'Member', admin: 'Admin', declined: 'Request declined', removed: 'Access removed',
};

export function DashboardUsers({ dashboard, ownerName, apply }: {
  dashboard: LocatedDashboard; ownerName?: string; apply: ApplyAction;
}) {
  const users = dashboard.users ?? emptyDashboardUsers;
  const [actor, setActor] = useState(dashboardOwner);
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const currentUser = users.find(user => user.id === actor);
  const selectedActor = actor === dashboardOwner || currentUser ? actor : newDashboardRequester;
  const isAdmin = canManageDashboardUsers(users, selectedActor);
  const members = users.filter(user => user.status === 'member' || user.status === 'admin');
  const requests = users.filter(user => user.status === 'pending');

  async function save(change: DashboardUserChange) {
    setSaving(true);
    setNotice('');
    try {
      const saved = await apply({ type: 'change-dashboard-users', id: dashboard.id, folderId: dashboard.folderId, actor: selectedActor, change });
      if (!saved) setNotice(change.kind === 'request' ? 'Could not submit the request. Use a unique display name.' : 'This action is no longer available.');
      return saved;
    } finally {
      setSaving(false);
    }
  }

  return <div className="settings-card dashboard-users">
    <h2>{dashboard.name}</h2>
    <p className="account-status">Access preview. Users and permissions are saved in this browser.</p>
    <label className="dashboard-users-actor">Preview as
      <select value={selectedActor} disabled={saving} onChange={event => {
        setActor(event.currentTarget.value);
        setRemoving(undefined);
        setNotice('');
      }}>
        <option value={dashboardOwner}>Dashboard owner</option>
        <option value={newDashboardRequester}>New requester</option>
        {users.map(user => <option key={user.id} value={user.id}>{user.name} · {statusLabels[user.status]}</option>)}
      </select>
    </label>
    {selectedActor === newDashboardRequester && <form className="dashboard-users-actions" onSubmit={async event => {
      event.preventDefault();
      if (saving || !name.trim()) return;
      const id = crypto.randomUUID();
      if (await save({ kind: 'request', id, name: name.trim() })) { setName(''); setActor(id); }
    }}>
      <input aria-label="Display name" placeholder="Display name" maxLength={80} value={name} onChange={event => setName(event.currentTarget.value)} required />
      <button className="settings-button" type="submit" disabled={saving || !name.trim()}>Request access</button>
    </form>}
    {currentUser && !isAdmin && currentUser.status !== 'member' && <div className="dashboard-users-actions">
      <p className="account-status" role="status">{statusLabels[currentUser.status]}</p>
      {(currentUser.status === 'declined' || currentUser.status === 'removed') &&
        <button className="settings-button" type="button" disabled={saving} onClick={() => void save({ kind: 'request-again' })}>Request again</button>}
    </div>}
    {isAdmin && <section aria-label="Access requests">
      <h3>Access requests</h3>
      {requests.length ? <ul>{requests.map(user => <li key={user.id} className="dashboard-users-row">
        <span>{user.name}</span>
        <div className="dashboard-users-actions">
          <button type="button" className="settings-button" disabled={saving} aria-label={'Accept ' + user.name}
            onClick={() => void save({ kind: 'approve', id: user.id })}>Accept</button>
          <button type="button" className="settings-button" disabled={saving} aria-label={'Decline ' + user.name}
            onClick={() => void save({ kind: 'decline', id: user.id })}>Decline</button>
        </div>
      </li>)}</ul> : <p className="account-status">No pending requests.</p>}
    </section>}
    {(isAdmin || currentUser?.status === 'member') && <section aria-label="Dashboard members">
      <h3>Dashboard members</h3>
      <ul>
        <li className="dashboard-users-row"><span>{ownerName?.trim() || 'Dashboard owner'} <small>Owner · Admin</small></span></li>
        {members.map(user => <li key={user.id} className="dashboard-users-row">
          <span>{user.name} <small>{statusLabels[user.status]}</small></span>
          {isAdmin && user.id !== selectedActor && <div className="dashboard-users-actions">
            {removing === user.id ? <>
              <span>Remove access?</span>
              <button type="button" className="settings-button" disabled={saving} aria-label={'Confirm removing ' + user.name}
                onClick={async () => { if (await save({ kind: 'remove', id: user.id })) setRemoving(undefined); }}>Confirm</button>
              <button type="button" className="settings-button" onClick={() => setRemoving(undefined)}>Cancel</button>
            </> : <>
              {user.status === 'member' && <button type="button" className="settings-button" disabled={saving} aria-label={'Promote ' + user.name + ' to admin'}
                onClick={() => void save({ kind: 'promote', id: user.id })}>Promote to admin</button>}
              <button type="button" className="settings-button" disabled={saving} aria-label={'Remove ' + user.name}
                onClick={() => setRemoving(user.id)}>Remove</button>
            </>}
          </div>}
        </li>)}
      </ul>
    </section>}
    {notice && <p className="account-status" role="status">{notice}</p>}
  </div>;
}
