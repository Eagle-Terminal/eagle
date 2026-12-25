import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { LocatedDashboard } from '../workspace.ts';
import type { JournalNotebook } from './journalLibrary.ts';
import type { MarketData } from './marketData.ts';
import { DEFAULT_MARKET, watchlistState, watchSymbolsFor } from './marketData.ts';
import { noteTicker, readNoteBook } from './marketNotes.ts';
import type { MarketNote } from './marketNotes.ts';
import { SearchField } from './SearchField.tsx';
import { TeamChat } from './TeamChat.tsx';
import { sendTeamCommand } from '../accounts/teamService.ts';
import { useRemoteDirectory, useRemoteMessages, useUsernameLookup } from './useRemoteTeam.ts';
import type { TeamDataOption, TeamRun } from './TeamChat.tsx';
import { directRoom, memberRole, teamHandle, teamRoles } from './teams.ts';
import type { Team, TeamAudience, TeamCommand, TeamContent, TeamItem, TeamProfile, TeamRole } from './teams.ts';
import { parseSharedThesis, thesisTemplate } from './theses.ts';
import { JournalCollaborators } from './JournalCollaborators.tsx';
import type { JournalShareSources } from './journalShare.ts';
import './team.css';

type MainTab = 'Teams' | 'Global' | 'Messages';
const teamTabs = ['Chat', 'Notes', 'Watchlists', 'Theses', 'Members', 'Collaborators'] as const;
type TeamTab = typeof teamTabs[number];


function RoleSelect({ value, label = 'Role', change }: { value: TeamRole; label?: string; change: (role: TeamRole) => void }) {
  return <select aria-label={label} value={value} onChange={event => change(event.currentTarget.value as TeamRole)}>
    {teamRoles.map(role => <option key={role}>{role}</option>)}
  </select>;
}

function noteOptions(entries: Record<string, MarketNote & { trashed?: true }>, source: { id: string; name: string }): TeamDataOption[] {
  return Object.entries(entries).flatMap(([id, note]) => {
    if (note.trashed || !(note.text || note.rightText || Object.keys(note.sheet ?? {}).length)) return [];
    const title = [noteTicker(id, note), note.title.trim()].filter(Boolean).join(' · ') || 'Untitled note';
    return [{ id: `note:${source.id}:${id}`, label: `${source.name} · ${title}`, kind: 'note', read: () => ({ kind: 'note', title,
      text: [note.text, note.rightText, Object.entries(note.sheet ?? {}).map(([cell, value]) => cell + ': ' + value).join('\n')].filter(Boolean).join('\n\n'),
    }) }];
  });
}

function dataOptions(notebook: JournalNotebook | undefined, dashboards: readonly LocatedDashboard[], market: MarketData): TeamDataOption[] {
  const notes = [...noteOptions(notebook?.entries ?? {}, { id: 'notebook', name: 'Notebook' }), ...dashboards.flatMap(dashboard => {
    const data = dashboard.marketData;
    return data ? noteOptions(readNoteBook(data.noteBook, data.notes).entries, dashboard) : [];
  })];
  const watchlists: TeamDataOption[] = dashboards.flatMap(dashboard => {
    const panels = dashboard.panels?.filter(panel => panel.kind === 'watchlist') ?? [];
    const data = dashboard.marketData ?? DEFAULT_MARKET;
    const sources = panels.length ? panels.map((panel, index) => ({
      id: panel.id,
      name: panels.length === 1 ? dashboard.name : `${dashboard.name} · Watchlist ${index + 1}`,
      data: panel.watchlist ? { ...data, ...watchlistState(panel.watchlist) } : data,
    })) : dashboard.marketData ? [{ id: 'dashboard', name: dashboard.name, data }] : [];
    return sources.flatMap(source => source.data.lists.map(list => ({
      id: `list:${dashboard.id}:${source.id}:${list.id}`, label: `${source.name} · ${list.name}`, kind: 'watchlist' as const,
      read: () => ({ kind: 'watchlist' as const, title: list.name, text: watchSymbolsFor(source.data, { kind: 'list', id: list.id }).join(', ') || 'No assets' }),
    })));
  });
  const symbol = market.symbol;
  const values = symbol ? market.watchMetrics?.[symbol] : undefined;
  return [...notes, ...watchlists, ...(symbol && values ? [{
    id: 'metrics:' + symbol, label: symbol + ' · Metrics', kind: 'metrics' as const,
    read: (): TeamContent => ({ kind: 'metrics', title: symbol + ' · Metrics', text: Object.entries(values).map(([field, value]) => field + ': ' + value).join('\n') }),
  }] : [])];
}

export function TeamPanel({ account, notebook, dashboards, market, journal }: {
  account: TeamProfile; notebook?: JournalNotebook; dashboards: readonly LocatedDashboard[]; market: MarketData; journal: JournalShareSources;
}) {
  const [mainTab, setMainTab] = useState<MainTab>('Teams');
  const [teamTab, setTeamTab] = useState<TeamTab>('Chat');
  const [selectedTeam, setSelectedTeam] = useState<string>();
  const [contact, setContact] = useState<TeamProfile>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const directory = useRemoteDirectory(account.id);
  const { match, pending, failed } = useUsernameLookup(mainTab === 'Messages' ? query : '');
  const contactProfile = contact && (directory.data?.profiles.find(profile => profile.id === contact.id) ?? contact);
  const team = directory.data?.teams.find(item => item.id === selectedTeam && memberRole(item, account.id));
  const managesTeam = team && memberRole(team, account.id) === 'Manager';
  const options = useMemo(() => dataOptions(notebook, dashboards, market), [notebook, dashboards, market]);
  const room = mainTab === 'Global' ? 'global' : mainTab === 'Messages'
    ? contactProfile && directRoom(account.id, contactProfile.id) : team && teamTab === 'Chat' ? 'team:' + team.id : undefined;
  const chat = useRemoteMessages(room);

  const run: TeamRun = async command => {
    try {
      const changed = await sendTeamCommand(command);
      setError(changed ? '' : 'Could not save this change. Check the selection and try again.');
      if (changed) {
        directory.reload();
        if (command.type === 'send') chat.reload();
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

  const data = directory.data;
  if (!data) return <section className="team-app" aria-label="Team workspace">
    {directory.error ? <div className="team-form team-row"><p role="alert">Could not load Team.</p>
      <button type="button" onClick={directory.reload}>Retry</button></div> : <p className="team-status" role="status">Loading Team…</p>}
  </section>;

  const people = data.profiles;
  return <section className="team-app" aria-label="Team workspace">
    <div className="team-top">
      <nav className="team-tabs" aria-label="Team app views">
        {(['Teams', 'Global', 'Messages'] as const).map(tab => <button key={tab} type="button" aria-pressed={mainTab === tab}
          onClick={() => { setError(''); setMainTab(tab); }}>{tab}</button>)}
      </nav>
      <span className="team-profile">{teamHandle(account)}</span>
    </div>
    {error && <p className="team-error" role="alert">{error}</p>}
    {mainTab === 'Teams' && (!team ? <TeamLobby teams={data.teams} actor={account.id} run={run} open={openTeam} /> : <>
      <div className="team-team-heading">
        <button type="button" onClick={() => setSelectedTeam(undefined)} aria-label="Back to teams">‹</button>
        <strong>{team.name}</strong><span>{memberRole(team, account.id)}</span>
      </div>
      <nav className="team-tabs" aria-label="Team sections">
        {teamTabs.filter(tab => tab !== 'Collaborators' || managesTeam).map(tab => <button type="button" key={tab} aria-pressed={teamTab === tab}
          onClick={() => { setError(''); setTeamTab(tab); }}>{tab}</button>)}
      </nav>
      {teamTab === 'Members' && <TeamMembers key={team.id} team={team} actor={account.id} people={people} run={run} />}
      {teamTab === 'Collaborators' && managesTeam && <JournalCollaborators key={team.id} team={team.id} dashboards={dashboards} journal={journal} />}
      {(teamTab === 'Notes' || teamTab === 'Watchlists' || teamTab === 'Theses') && <TeamLibrary key={team.id + teamTab}
        team={team} actor={account.id} kind={teamTab === 'Notes' ? 'note' : teamTab === 'Watchlists' ? 'watchlist' : 'thesis'} people={people} options={options} run={run} />}
    </>)}
    {mainTab === 'Messages' && <div className="team-form team-contact">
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
      {!contactProfile && !query.trim() && data.contacts.flatMap(id => {
        const profile = people.find(item => item.id === id);
        return profile ? [<button type="button" key={id} onClick={() => setContact(profile)}>{teamHandle(profile)}</button>] : [];
      })}
    </div>}
    {room && <TeamChat key={room} room={room} actor={account.id} messages={chat.data ?? []}
      unavailable={chat.error} options={options} run={run} />}
  </section>;
}

function TeamLobby({ teams, actor, run, open }: { teams: readonly Team[]; actor: string; run: TeamRun; open: (id: string) => void }) {
  const [view, setView] = useState<'create' | 'join'>();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState('');
  const [role, setRole] = useState<TeamRole>('Analyst');
  const mine = teams.filter(team => memberRole(team, actor));
  const available = teams.filter(team => !memberRole(team, actor) && !team.pending.some(item => item.profileId === actor));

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
    {teams.flatMap(team => team.pending.filter(item => item.profileId === actor).map(item =>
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

function TeamMembers({ team, actor, people, run }: {
  team: Team; actor: string; people: TeamProfile[]; run: TeamRun;
}) {
  const [invitee, setInvitee] = useState('');
  const [role, setRole] = useState<TeamRole>('Analyst');
  const manager = memberRole(team, actor) === 'Manager';
  const handle = (id: string) => teamHandle(people.find(profile => profile.id === id));
  const { match, pending, failed } = useUsernameLookup(manager ? invitee : '');
  const recipient = match && !memberRole(team, match.id) && !team.pending.some(item => item.profileId === match.id) ? match : undefined;

  return <div className="team-scroll">
    {manager && <form className="team-form team-row" onSubmit={async event => {
      event.preventDefault();
      if (recipient && await run({ type: 'invite', teamId: team.id, username: recipient.username, role })) setInvitee('');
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

function TeamLibrary({ team, actor, kind, people, options, run }: {
  team: Team; actor: string; kind: 'note' | 'watchlist' | 'thesis'; people: TeamProfile[]; options: TeamDataOption[]; run: TeamRun;
}) {
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<string>();
  const manager = memberRole(team, actor) === 'Manager';
  const choices = options.filter(option => option.kind === kind);
  const choice = choices.find(option => option.id === selected);
  const shared = team.library.filter(item => item.content.kind === kind);

  return <div className="team-scroll">
    {kind !== 'thesis' && <form className="team-form team-row" onSubmit={async event => {
      event.preventDefault();
      if (choice && await run({ type: 'share', teamId: team.id, id: crypto.randomUUID(), content: choice.read() })) setSelected('');
    }}>
      <label>Share {kind}<select value={selected} onChange={event => setSelected(event.currentTarget.value)}>
        <option value="">{choices.length ? 'Choose from Eagle' : 'No items available'}</option>
        {choices.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select></label>
      <button className="team-primary" type="submit" disabled={!choice}>Share</button>
    </form>}
    {!shared.length && <p className="team-empty">{kind === 'note' ? 'No shared notes.' : kind === 'watchlist' ? 'No shared watchlists.' : 'No shared theses.'}</p>}
    {shared.map(item => <article className="team-library-item" key={item.id}>
      <div className="team-row">
        <small>{teamHandle(people.find(profile => profile.id === item.ownerId))}</small>
        {manager && <button type="button" onClick={() => setEditing(editing === item.id ? undefined : item.id)}>Access</button>}
        {(manager || item.ownerId === actor) && <button type="button" onClick={() => void run({ type: 'unshare', teamId: team.id, id: item.id })}>Unshare</button>}
      </div>
      <details>
        <summary>{item.content.title}</summary>
        {kind === 'thesis' ? <ThesisSummary text={item.content.text} /> : <p>{item.content.text}</p>}
      </details>
      {editing === item.id && manager && <AccessForm item={item} people={people.filter(profile => memberRole(team, profile.id))}
        cancel={() => setEditing(undefined)} save={async audience => {
          if (await run({ type: 'access', teamId: team.id, id: item.id, audience })) setEditing(undefined);
        }} />}
    </article>)}
  </div>;
}

function ThesisSummary({ text }: { text: string }) {
  const report = parseSharedThesis(text);
  return report ? <p>{thesisTemplate(report.template).name} · Version {report.revision}<br />Review in Notebook → Team Reports.</p>
    : <p>Report unavailable.</p>;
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
        <input type="checkbox" checked={draft.people.includes(profile.id)} onChange={() => toggle('people', profile.id)} /> {teamHandle(profile)}
      </label>)}</fieldset>
    </>}
    <div className="team-row"><button type="submit" className="team-primary">Save access</button>
      <button type="button" onClick={cancel}>Cancel</button></div>
  </form>;
}
