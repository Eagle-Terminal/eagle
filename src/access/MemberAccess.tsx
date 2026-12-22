import { useContext, useEffect, useRef, useState } from 'react';
import { AccountDialog } from '../AccountPages.tsx';
import { eagleFetch, hasAccessSession } from '../eagleFetch.ts';
import { AccessActor } from './actor.ts';
import type { Actor } from './actor.ts';

type Revision = { id: string; rev: number; expiresAt: string | null };
type Invite = Revision & { email: string };
type Member = Revision & Actor & { status: 'pending' | 'active' | 'suspended' | 'revoked'; invitedEmail: string | null };
type Change = { action: 'approve' | 'suspend' | 'revoke' | 'cancelInvite' | 'setRole'; targetId: string; expectedRev: number; role?: Actor['role'] };
type Confirmation = { title: string; person: string; detail: string; change: Change };
type Command = Change | { action: 'invite'; email: string };

async function request(command: Command | { action: 'listAccounts' | 'listInvites' }, signal: AbortSignal) {
  if (!hasAccessSession()) throw new Error('Session ended');
  const read = command.action === 'listAccounts' || command.action === 'listInvites';
  const response = await eagleFetch('/api/access', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    body: JSON.stringify(read ? command : { ...command, commandId: crypto.randomUUID() }),
  });
  if (!response.ok) throw response.status;
  return response.json();
}

export function MemberAccess() {
  const actor = useContext(AccessActor);
  if (!hasAccessSession() || !actor || (actor.role !== 'owner' && actor.role !== 'admin')) return null;
  return <Management key={actor.id + actor.role} actor={actor} />;
}

function Management({ actor }: { actor: Actor }) {
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<{ members: Member[]; invites: Invite[] }>();
  const [email, setEmail] = useState('');
  const [confirm, setConfirm] = useState<Confirmation>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);

  async function refresh(command?: Command) {
    if (operation.current) return;
    const controller = operation.current = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setFailure('');
    setNotice('');
    setConfirm(undefined);
    try {
      if (command) {
        await request(command, signal);
        if (signal.aborted) return;
        if (command.action === 'invite') {
          setEmail('');
          setNotice('Access reserved for ' + command.email + '. Send the invitation separately through Supabase Auth.');
        } else setNotice('Access updated.');
      }
      const [members, invites] = await Promise.all([
        request({ action: 'listAccounts' }, signal), request({ action: 'listInvites' }, signal),
      ]);
      if (!Array.isArray(members) || !Array.isArray(invites)) throw new Error('Invalid member list');
      if (!signal.aborted) setRecords({ members, invites });
    } catch (error) {
      if (signal.aborted) return;
      setRecords(undefined);
      setFailure(error === 409 ? 'This entry has changed or already exists. Refresh the list.'
        : error === 403 || error === 401 ? 'Access denied. Check your permissions.'
        : 'Could not verify the current member list. Refresh before trying again.');
    } finally {
      if (!signal.aborted) setBusy(false);
      operation.current = null;
    }
  }

  function actions(member: Member) {
    if (member.id === actor.id || member.status === 'revoked' || (actor.role !== 'owner' && member.role !== 'member')) return null;
    const button = (action: Change['action'], label: string, detail: string, role?: Actor['role']) =>
      <button key={label} type="button" className="settings-button" onClick={() => setConfirm({
        title: label, person: member.invitedEmail ? member.invitedEmail + ' · ' + member.id : member.id, detail,
        change: { action, targetId: member.id, expectedRev: member.rev, role },
      })}>{label}</button>;
    const valid = !member.expiresAt || Date.parse(member.expiresAt) > Date.now();
    return <div className="account-actions">
      {member.role !== 'owner' && <>
        {member.status === 'active' && button('suspend', 'Suspend', 'Access will be blocked until an administrator reinstates it.')}
        {member.status !== 'active' && valid && button('approve', member.status === 'pending' ? 'Approve' : 'Reinstate', 'This account will gain access to Eagle.')}
        {button('revoke', 'Revoke', 'This account will permanently lose access. This action cannot be undone.')}
      </>}
      {actor.role === 'owner' && member.status === 'active' && valid && <>
        {member.role !== 'member' && button('setRole', 'Make member', 'This person will lose administrative permissions.', 'member')}
        {member.role !== 'admin' && button('setRole', 'Make admin', 'Administrators can invite, approve, suspend and revoke members.', 'admin')}
        {member.role !== 'owner' && !member.expiresAt && button('setRole', 'Make owner', 'Owners can manage all administrators, appoint other owners and change your role.', 'owner')}
      </>}
    </div>;
  }

  return <div className="settings-content member-access">
    <fieldset className="settings-card" disabled={busy}>
      <legend>Member access</legend>
      <div className="account-actions">
        <button type="button" className="settings-button" aria-expanded={open} onClick={() => {
          if (!open) void refresh();
          else { setRecords(undefined); setEmail(''); }
          setOpen(!open);
        }}>{open ? 'Close' : 'Manage members'}</button>
        {open && <button type="button" className="settings-button" onClick={() => refresh()}>Refresh</button>}
      </div>
      {open && <>
        {busy && <p role="status">Updating…</p>}
        {failure && <p role="alert">{failure}</p>}
        {notice && <p role="status">{notice}</p>}
        {records && <>
          <form className="account-actions" onSubmit={event => {
            event.preventDefault();
            if (email.trim()) void refresh({ action: 'invite', email: email.trim().toLowerCase() });
          }}>
            <input aria-label="Invitation email" type="email" placeholder="Email" required maxLength={254}
              value={email} onChange={event => setEmail(event.target.value)} />
            <button type="submit" className="settings-button account-primary">Reserve access</button>
          </form>
          <p>Access reservations last 7 days. Send the email through Supabase Auth, then approve the account here.</p>
          <strong>Invitations ({records.invites.length})</strong>
          <dl className="profile-details">{records.invites.map(invite => <div key={invite.id}>
            <dt>{invite.email}</dt>
            <dd className="account-actions">
              <span>Expires {new Date(invite.expiresAt!).toLocaleDateString()}</span>
              <button type="button" className="settings-button" onClick={() => setConfirm({
                title: 'Cancel invitation', person: invite.email, detail: 'The current reservation will no longer grant access.',
                change: { action: 'cancelInvite', targetId: invite.id, expectedRev: invite.rev },
              })}>Cancel invitation</button>
            </dd>
          </div>)}</dl>
          <strong>Accounts ({records.members.length})</strong>
          <dl className="profile-details">{records.members.map(member => <div key={member.id}>
            <dt>{member.invitedEmail ?? member.id}{member.id === actor.id && ' (you)'}</dt>
            <dd>
              {member.invitedEmail && <p>Invitation address above · Account ID {member.id}</p>}
              <p>{member.role} · {member.status}
                {member.expiresAt && ' · Until ' + new Date(member.expiresAt).toLocaleDateString()}</p>
              {actions(member)}
            </dd>
          </div>)}</dl>
        </>}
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
