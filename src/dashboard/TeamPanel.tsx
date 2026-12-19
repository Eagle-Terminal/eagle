import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Profile } from '../appearance.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { LocatedDashboard } from '../workspace.ts';
import type { JournalNotebook } from './journalLibrary.ts';
import type { MarketData } from './marketData.ts';
import { DEFAULT_MARKET, watchSymbolsFor } from './marketData.ts';
import { noteTicker } from './marketNotes.ts';
import { SearchField } from './SearchField.tsx';
import { TeamChat } from './TeamChat.tsx';
import { sendTeamCommand } from '../accounts/teamService.ts';
import { useRemoteDirectory, useRemoteMessages, useUsernameLookup } from './useRemoteTeam.ts';
import type { TeamDataOption, TeamRun } from './TeamChat.tsx';
import { applyTeamCommand, canReadTeamItem, directRoom, eagleTeamProfile, emptyTeams, localTeamProfileId, memberRole, messagesFor, normalizeTeamUsername, teamHandle, teamRoles } from './teams.ts';
import type { Team, TeamAudience, TeamCommand, TeamContent, TeamItem, TeamProfile, TeamRole, TeamWorkspace } from './teams.ts';
import './team.css';

type MainTab = 'Teams' | 'Global' | 'Messages';
const teamTabs = ['Chat', 'Notes', 'Watchlists', 'Members'] as const;
type TeamTab = typeof teamTabs[number];


function RoleSelect({ value, label = 'Role', change }: { value: TeamRole; label?: string; change: (role: TeamRole) => void }) {
  return <select aria-label={label} value={value} onChange={event => change(event.currentTarget.value as TeamRole)}>
    {teamRoles.map(role => <option key={role}>{role}</option>)}
  </select>;
}

function dataOptions(notebook: JournalNotebook | undefined, dashboards: readonly LocatedDashboard[], market: MarketData): TeamDataOption[] {
  const notes: TeamDataOption[] = Object.entries(notebook?.entries ?? {}).filter(([, note]) => !note.trashed &&
    Boolean(note.text || note.rightText || Object.keys(note.sheet ?? {}).length)).map(([id, note]) => {
    const title = [noteTicker(id, note), note.title.trim()].filter(Boolean).join(' · ') || 'Untitled note';
    return { id: 'note:' + id, label: title, kind: 'note', read: () => ({ kind: 'note', title,
      text: [note.text, note.rightText, Object.entries(note.sheet ?? {}).map(([cell, value]) => cell + ': ' + value).join('\n')].filter(Boolean).join('\n\n'),
    }) };
  });
  const watchlists: TeamDataOption[] = dashboards.flatMap(dashboard => {
    const data = dashboard.marketData ?? (dashboard.panels?.some(panel => panel.kind === 'watchlist') ? DEFAULT_MARKET : undefined);
    return data?.lists.map(list => ({
      id: 'list:' + dashboard.id + ':' + list.id, label: dashboard.name + ' · ' + list.name, kind: 'watchlist' as const,
      read: () => ({ kind: 'watchlist' as const, title: list.name, text: watchSymbolsFor(data, { kind: 'list', id: list.id }).join(', ') || 'No assets' }),
    })) ?? [];
  });
  const symbol = market.symbol;
  const values = symbol ? market.watchMetrics?.[symbol] : undefined;
  return [...notes, ...watchlists, ...(symbol && values ? [{
    id: 'metrics:' + symbol, label: symbol + ' · Metrics', kind: 'metrics' as const,
    read: (): TeamContent => ({ kind: 'metrics', title: symbol + ' · Metrics', text: Object.entries(values).map(([field, value]) => field + ': ' + value).join('\n') }),
  }] : [])];
}

export function TeamPanel({ state: localState = emptyTeams, profile, account, onOpenProfile, notebook, dashboards, market, apply }: {
  state?: TeamWorkspace; profile?: Profile; account?: TeamProfile; onOpenProfile?: () => void; notebook?: JournalNotebook; dashboards: readonly LocatedDashboard[];
  market: MarketData; apply: ApplyAction;
}) {
  const [mainTab, setMainTab] = useState<MainTab>('Teams');
  const [teamTab, setTeamTab] = useState<TeamTab>('Chat');
  const [selectedTeam, setSelectedTeam] = useState<string>();
  const [contact, setContact] = useState<TeamProfile>();
  const [query, setQuery] = useState('');
  const [profileId, setProfileId] = useState(localTeamProfileId);
  const [addingProfile, setAddingProfile] = useState(false);
  const [previewUsername, setPreviewUsername] = useState('');
  const [error, setError] = useState('');
  const directory = useRemoteDirectory(account?.id);
  const state: TeamWorkspace = account ? { ...(directory.data ?? emptyTeams), messages: [] } : localState;
  const localProfile = account ?? eagleTeamProfile(profile);
  const people = [localProfile, ...state.profiles.filter(profile => profile.id !== localProfile.id)];
  const actor = account ?? people.find(profile => profile.id === profileId) ?? localProfile;
  const needsPreviewUsername = !account && actor.id !== localTeamProfileId && !actor.username;
  const recipients = people.filter(profile => profile.id !== actor.id);
  const { match, pending, failed } = useUsernameLookup(query, recipients, Boolean(account));
  const contactProfile = contact && (recipients.find(profile => profile.id === contact.id) ?? contact);
  const team = state.teams.find(item => item.id === selectedTeam && memberRole(item, actor.id));
  const options = useMemo(() => dataOptions(notebook, dashboards, market), [notebook, dashboards, market]);

  const room = !actor.username ? undefined : mainTab === 'Global' ? 'global' : mainTab === 'Messages'
    ? contactProfile && directRoom(actor.id, contactProfile.id) : team && teamTab === 'Chat' ? 'team:' + team.id : undefined;
  const remoteChat = useRemoteMessages(account ? room : undefined);

  const run: TeamRun = async command => {
    try {
      const changed = account ? await sendTeamCommand(command)
        : await apply({ type: 'update-teams', update: current => applyTeamCommand(current, actor.id, command) });
      setError(changed ? '' : 'Could not save this change. Check the selection and try again.');
      if (account && changed) {
        directory.reload();
        if (command.type === 'send') remoteChat.reload();
      }
      return changed;
    } catch {
      setError('Could not save this change. Check your connection and permissions.');
      return false;
    }
  };

  function openTeam(id: string) {
    setSelectedTeam(id);
    setTeamTab('Chat');
    setMainTab('Teams');
  }

  function switchProfile(id: string) {
    setSelectedTeam(undefined);
    setContact(undefined);
    setQuery('');
    setPreviewUsername('');
    setError('');
    if (id === 'add-profile') {
      setAddingProfile(true);
      return;
    }
    setAddingProfile(false);
    setProfileId(id);
  }

  async function addProfile(event: FormEvent) {
    event.preventDefault();
    const id = crypto.randomUUID();
    const command: TeamCommand = addingProfile ? { type: 'profile', id, username: previewUsername }
      : { type: 'preview-username', username: previewUsername };
    if (await run(command)) {
      if (addingProfile) setProfileId(id);
      setPreviewUsername('');
      setAddingProfile(false);
    }
  }

  if (account && !directory.data) return <section className="team-app" aria-label="Team workspace">
    {directory.error ? <div className="team-form team-row"><p role="alert">Could not load Team.</p>
      <button type="button" onClick={directory.reload}>Retry</button></div> : <p className="team-status" role="status">Loading Team…</p>}
  </section>;

  return <section className="team-app" aria-label="Team workspace">
    <div className="team-top">
      <nav className="team-tabs" aria-label="Team app views">
        {(['Teams', 'Global', 'Messages'] as const).map(tab => <button key={tab} type="button" aria-pressed={mainTab === tab}
          onClick={() => { setError(''); setMainTab(tab); }}>{tab}</button>)}
      </nav>
      {account ? <span className="team-profile">{teamHandle(account)}</span> : <label className="team-profile">
        <span>Preview as</span>
        <select aria-label="Preview profile" value={addingProfile ? 'add-profile' : actor.id} onChange={event => switchProfile(event.currentTarget.value)}>
          {people.map(profile => <option key={profile.id} value={profile.id}>{profile.username ? teamHandle(profile) : profile.name}</option>)}
          <option value="add-profile">Add local profile…</option>
        </select>
      </label>}
    </div>
    {!account && <p className="team-status">Local preview · This browser only</p>}
    {!actor.username && actor.id === localTeamProfileId && <div className="team-form team-row">
      <span>Set your Username in Profile to use Team.</span>
      {onOpenProfile && <button className="team-primary" type="button" onClick={onOpenProfile}>Open Profile</button>}
    </div>}
    {(addingProfile || needsPreviewUsername) && <form className="team-form team-row" onSubmit={event => void addProfile(event)}>
      <input aria-label="Preview username" placeholder="Username" value={previewUsername} maxLength={41}
        onChange={event => setPreviewUsername(event.currentTarget.value)} autoFocus required />
      <button className="team-primary" type="submit" disabled={!normalizeTeamUsername(previewUsername)}>
        {addingProfile ? 'Add profile' : 'Set preview username'}
      </button>
      {addingProfile && <button type="button" onClick={() => setAddingProfile(false)}>Cancel</button>}
    </form>}
    {error && <p className="team-error" role="alert">{error}</p>}
    {actor.username && mainTab === 'Teams' && (!team ? <TeamLobby key={actor.id} state={state} actor={actor.id} run={run} open={openTeam} /> : <>
      <div className="team-team-heading">
        <button type="button" onClick={() => setSelectedTeam(undefined)} aria-label="Back to teams">‹</button>
        <strong>{team.name}</strong><span>{memberRole(team, actor.id)}</span>
      </div>
      <nav className="team-tabs" aria-label="Team sections">
        {teamTabs.map(tab => <button type="button" key={tab} aria-pressed={teamTab === tab}
          onClick={() => { setError(''); setTeamTab(tab); }}>{tab}</button>)}
      </nav>
      {teamTab === 'Members' && <TeamMembers key={team.id} team={team} actor={actor.id} people={people} run={run} connected={Boolean(account)} />}
      {(teamTab === 'Notes' || teamTab === 'Watchlists') && <TeamLibrary key={team.id + teamTab}
        team={team} actor={actor.id} kind={teamTab === 'Notes' ? 'note' : 'watchlist'} people={people} options={options} run={run} connected={Boolean(account)} />}
    </>)}
    {actor.username && mainTab === 'Messages' && <div className="team-form team-contact">
      <SearchField label="Private message username" placeholder="Search @username" value={query} onChange={value => {
        setQuery(value);
        setContact(undefined);
      }} />
      {match && !contactProfile && <button className="team-primary" type="button" onClick={() => setContact(match)}>Message {teamHandle(match)}</button>}
      {contactProfile && <strong>{teamHandle(contactProfile)}</strong>}
      {pending && <p className="team-empty" role="status">Searching…</p>}
      {query.trim() && !match && !contactProfile && !pending && <p className="team-empty">
        {failed ? 'Could not look up that username.' : 'No profile matches that username.'}
      </p>}
      {!contactProfile && !query.trim() && directory.data?.contacts.flatMap(id => {
        const profile = recipients.find(item => item.id === id);
        return profile ? [<button type="button" key={id} onClick={() => setContact(profile)}>{teamHandle(profile)}</button>] : [];
      })}
    </div>}
    {room && <TeamChat key={actor.id + room} room={room} actor={actor.id} people={people}
      messages={account ? remoteChat.data ?? [] : messagesFor(state, room, actor.id)}
      unavailable={account ? remoteChat.error : undefined} options={options} run={run} />}
  </section>;
}

function TeamLobby({ state, actor, run, open }: { state: TeamWorkspace; actor: string; run: TeamRun; open: (id: string) => void }) {
  const [view, setView] = useState<'create' | 'join'>();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState('');
  const [role, setRole] = useState<TeamRole>('Analyst');
  const mine = state.teams.filter(team => memberRole(team, actor));
  const available = state.teams.filter(team => !memberRole(team, actor) && !team.pending.some(item => item.profileId === actor));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = crypto.randomUUID();
    const command: TeamCommand = view === 'create' ? { type: 'create', id, name }
      : { type: 'request', teamId: selected, role };
    if (await run(command)) {
      setView(undefined);
      if (command.type === 'create') open(id);
    }
  }

  return <div className="team-scroll team-lobby">
    <div className="team-row">
      <button type="button" className="team-primary" onClick={() => setView('create')}>Create team</button>
      <button type="button" onClick={() => setView('join')}>Join team</button>
    </div>
    {view && <form className="team-form" onSubmit={event => void submit(event)}>
      {view === 'create' ? <label>Team name<input maxLength={80} value={name} onChange={event => setName(event.currentTarget.value)} required /></label> :
        <div className="team-row">
          <label>Team<select value={selected} onChange={event => setSelected(event.currentTarget.value)} required>
            <option value="">{available.length ? 'Choose a team' : 'No teams available'}</option>
            {available.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select></label>
          <label>Requested role<RoleSelect value={role} label="Requested role" change={setRole} /></label>
        </div>}
      <div className="team-row">
        <button type="submit" className="team-primary" disabled={view === 'create' ? !name.trim() : !available.some(team => team.id === selected)}>
          {view === 'create' ? 'Create' : 'Request to join'}
        </button>
        <button type="button" onClick={() => setView(undefined)}>Cancel</button>
      </div>
    </form>}
    <h3>Your teams</h3>
    {!mine.length && <p className="team-empty">No teams yet.</p>}
    {mine.map(team => <button type="button" className="team-list-row" key={team.id} onClick={() => open(team.id)}>
      <strong>{team.name}</strong><span>{memberRole(team, actor)}</span>
    </button>)}
    {state.teams.flatMap(team => team.pending.filter(item => item.profileId === actor).map(item =>
      <div className="team-list-row" key={team.id}>
        <strong>{team.name}</strong>
        {item.direction === 'request' ? <span>Request pending</span> : <>
          <span>Invited as {item.role}</span>
          <button type="button" className="team-primary" onClick={async () => {
            if (await run({ type: 'resolve', teamId: team.id, profileId: actor, accept: true })) open(team.id);
          }}>Accept</button>
          <button type="button" onClick={() => void run({ type: 'resolve', teamId: team.id, profileId: actor, accept: false })}>Decline</button>
        </>}
      </div>))}
  </div>;
}

function TeamMembers({ team, actor, people, run, connected }: {
  team: Team; actor: string; people: TeamProfile[]; run: TeamRun; connected: boolean;
}) {
  const [invitee, setInvitee] = useState('');
  const [role, setRole] = useState<TeamRole>('Analyst');
  const manager = memberRole(team, actor) === 'Manager';
  const handle = (id: string) => teamHandle(people.find(profile => profile.id === id));
  const available = people.filter(profile => !memberRole(team, profile.id) && !team.pending.some(item => item.profileId === profile.id));
  const { match, pending, failed } = useUsernameLookup(invitee, available, connected && manager);
  const recipient = match && !memberRole(team, match.id) && !team.pending.some(item => item.profileId === match.id) ? match : undefined;

  return <div className="team-scroll">
    {manager && <form className="team-form team-row" onSubmit={async event => {
      event.preventDefault();
      if (recipient?.username && await run({ type: 'invite', teamId: team.id, username: recipient.username, role })) setInvitee('');
    }}>
      <SearchField label="Invite member by username" placeholder="Invite @username" value={invitee} onChange={setInvitee} />
      <label>Role<RoleSelect value={role} label="Invite role" change={setRole} /></label>
      <button className="team-primary" type="submit" disabled={!recipient}>{recipient ? 'Invite ' + teamHandle(recipient) : 'Invite'}</button>
    </form>}
    {manager && invitee.trim() && !recipient && <p className="team-empty">
      {pending ? 'Searching…' : failed ? 'Could not look up that username.' : 'No available profile matches that username.'}
    </p>}
    {manager && team.pending.map(item => <div className="team-list-row" key={item.profileId}>
      <strong>{handle(item.profileId)}</strong><span>{item.role} · {item.direction === 'invite' ? 'Invited' : 'Request'}</span>
      {item.direction === 'request' && <>
        <button type="button" className="team-primary" onClick={() => void run({ type: 'resolve', teamId: team.id, profileId: item.profileId, accept: true })}>Approve</button>
        <button type="button" onClick={() => void run({ type: 'resolve', teamId: team.id, profileId: item.profileId, accept: false })}>Decline</button>
      </>}
    </div>)}
    {team.members.map(item => <div className="team-list-row" key={item.profileId}>
      <strong>{handle(item.profileId)}</strong>
      {manager && item.profileId !== team.ownerId ? <RoleSelect value={item.role} label={handle(item.profileId) + ' role'}
        change={role => void run({ type: 'role', teamId: team.id, profileId: item.profileId, role })} /> : <span>{item.role}</span>}
    </div>)}
  </div>;
}

function TeamLibrary({ team, actor, kind, people, options, run, connected }: {
  team: Team; actor: string; kind: 'note' | 'watchlist'; people: TeamProfile[]; options: TeamDataOption[]; run: TeamRun; connected: boolean;
}) {
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<string>();
  const manager = memberRole(team, actor) === 'Manager';
  const choices = options.filter(option => option.kind === kind);
  const choice = choices.find(option => option.id === selected);
  const shared = team.library.filter(item => item.content.kind === kind && (connected || canReadTeamItem(team, item, actor)));

  return <div className="team-scroll">
    <form className="team-form team-row" onSubmit={async event => {
      event.preventDefault();
      if (choice && await run({ type: 'share', teamId: team.id, id: crypto.randomUUID(), content: choice.read() })) setSelected('');
    }}>
      <label>Share {kind}<select value={selected} onChange={event => setSelected(event.currentTarget.value)}>
        <option value="">{choices.length ? 'Choose from Eagle' : 'No items available'}</option>
        {choices.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select></label>
      <button className="team-primary" type="submit" disabled={!choice}>Share</button>
    </form>
    {!shared.length && <p className="team-empty">{kind === 'note' ? 'No shared notes.' : 'No shared watchlists.'}</p>}
    {shared.map(item => <article className="team-library-item" key={item.id}>
      <div className="team-row">
        <small>{teamHandle(people.find(profile => profile.id === item.ownerId))}</small>
        {manager && <button type="button" onClick={() => setEditing(editing === item.id ? undefined : item.id)}>Access</button>}
        {(manager || item.ownerId === actor) && <button type="button" onClick={() => void run({ type: 'unshare', teamId: team.id, id: item.id })}>Unshare</button>}
      </div>
      <details>
        <summary>{item.content.title}</summary>
        <p>{item.content.text}</p>
      </details>
      {editing === item.id && manager && <AccessForm item={item} people={people.filter(profile => memberRole(team, profile.id))}
        cancel={() => setEditing(undefined)} save={async audience => {
          if (await run({ type: 'access', teamId: team.id, id: item.id, audience })) setEditing(undefined);
        }} />}
    </article>)}
  </div>;
}

function AccessForm({ item, people, save, cancel }: {
  item: TeamItem; people: TeamProfile[]; save: (audience: TeamAudience) => Promise<void>; cancel: () => void;
}) {
  const [draft, setDraft] = useState(item.audience);
  function toggle<K extends 'roles' | 'people'>(key: K, id: TeamAudience[K][number]) {
    setDraft(current => ({ ...current, [key]: current[key].some(value => value === id)
      ? current[key].filter(value => value !== id) : [...current[key], id] }));
  }
  return <form className="team-form team-access" onSubmit={event => { event.preventDefault(); void save(draft); }}>
    <label><input type="checkbox" checked={draft.everyone}
      onChange={event => setDraft({ ...draft, everyone: event.currentTarget.checked })} /> Everyone on the team</label>
    {!draft.everyone && <>
      <fieldset><legend>By role</legend>{teamRoles.map(role => <label key={role}>
        <input type="checkbox" checked={draft.roles.includes(role)} onChange={() => toggle('roles', role)} /> {role}
      </label>)}</fieldset>
      <fieldset><legend>By member</legend>{people.map(profile => <label key={profile.id}>
        <input type="checkbox" checked={draft.people.includes(profile.id)} onChange={() => toggle('people', profile.id)} /> {profile.username ? teamHandle(profile) : profile.name}
      </label>)}</fieldset>
    </>}
    <div className="team-row"><button type="submit" className="team-primary">Save access</button>
      <button type="button" onClick={cancel}>Cancel</button></div>
  </form>;
}
