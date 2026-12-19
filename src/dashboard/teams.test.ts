import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTeamCommand, canReadTeamItem, directRoom, emptyTeams, messagesFor, syncEagleTeamProfile, validTeamWorkspace } from './teams.ts';
import type { TeamCommand, TeamWorkspace } from './teams.ts';

const profiles = ['manager', 'analyst-one', 'analyst-two', 'trader'].map(id => ({ id, name: id, username: id }));
const manager = 'manager';

test('changes the Eagle username without changing team membership or private chat history', () => {
  const local = 'local-user';
  let state = syncEagleTeamProfile({ ...emptyTeams, profiles }, { name: 'Display Name', username: '@Eagle.User' });
  assert.equal(state.profiles.find(profile => profile.id === local)?.username, 'Eagle.User');
  state = applyTeamCommand(state, local, { type: 'create', id: 'desk', name: 'Desk' });
  const room = directRoom(local, 'trader');
  state = applyTeamCommand(state, local, { type: 'send', room, id: 'hello', text: 'Hello', sentAt: 1 });
  state = syncEagleTeamProfile(state, { name: 'Display Name', username: 'NewHandle' });
  assert.equal(state.teams[0].ownerId, local);
  assert.equal(state.profiles.find(profile => profile.id === local)?.username, 'NewHandle');
  assert.equal(messagesFor(state, room, local)[0].text, 'Hello');
  state = syncEagleTeamProfile(state, { name: 'Display Name' });
  const blocked = applyTeamCommand(state, 'trader', { type: 'send', room, id: 'next', text: 'Hello again', sentAt: 2 });
  assert.equal(blocked, state);
  assert.equal(validTeamWorkspace(state), true);
});

test('lets Managers grant and revoke access by individual, role, or team', () => {
  let state: TeamWorkspace = { ...emptyTeams, profiles };
  function run(actor: string, command: TeamCommand) { state = applyTeamCommand(state, actor, command); }
  run(manager, { type: 'create', id: 'research', name: 'Research' });
  run('analyst-one', { type: 'request', teamId: 'research', role: 'Analyst' });
  run('analyst-two', { type: 'request', teamId: 'research', role: 'Analyst' });
  run('trader', { type: 'request', teamId: 'research', role: 'Trader' });
  const queued = state;
  run('analyst-one', { type: 'resolve', teamId: 'research', profileId: 'analyst-one', accept: true });
  assert.equal(state, queued);
  for (const profileId of ['analyst-one', 'analyst-two', 'trader']) {
    run(manager, { type: 'resolve', teamId: 'research', profileId, accept: true });
  }
  run('analyst-one', { type: 'share', teamId: 'research', id: 'recap', content: { kind: 'note', title: 'Market recap', text: 'Original' } });
  const visible = (actor: string) => canReadTeamItem(state.teams[0], state.teams[0].library[0], actor);
  assert.equal(visible(manager), true);
  assert.equal(visible('analyst-one'), true);
  assert.equal(visible('analyst-two'), false);
  assert.equal(visible('trader'), false);
  run(manager, { type: 'access', teamId: 'research', id: 'recap', audience: { everyone: false, roles: ['Trader'], people: ['analyst-two'] } });
  assert.equal(visible('analyst-two'), true);
  assert.equal(visible('trader'), true);
  const granted = state;
  run('analyst-one', { type: 'access', teamId: 'research', id: 'recap', audience: { everyone: true, roles: [], people: [] } });
  assert.equal(state, granted);
  run(manager, { type: 'access', teamId: 'research', id: 'recap', audience: { everyone: false, roles: [], people: [] } });
  assert.equal(visible('analyst-two'), false);
  run(manager, { type: 'access', teamId: 'research', id: 'recap', audience: { everyone: true, roles: [], people: [] } });
  assert.equal(visible('trader'), true);
  assert.equal(visible('outsider'), false);
  assert.equal(validTeamWorkspace(JSON.parse(JSON.stringify(state))), true);
});

test('accepts team invitations and keeps Global, team, and direct chat separate', () => {
  let state: TeamWorkspace = { ...emptyTeams, profiles };
  const run = (actor: string, command: TeamCommand) => { state = applyTeamCommand(state, actor, command); };
  run(manager, { type: 'create', id: 'desk', name: 'Desk' });
  run(manager, { type: 'invite', teamId: 'desk', username: '@TRADER', role: 'Trader' });
  run('trader', { type: 'resolve', teamId: 'desk', profileId: 'trader', accept: true });
  const direct = directRoom(manager, 'trader');
  const message = (id: string, room: string) => ({ type: 'send' as const, id, room, text: id, sentAt: 1 });
  run(manager, message('public', 'global'));
  run(manager, message('members', 'team:desk'));
  run('trader', message('private', direct));
  const before = state;
  run('analyst-one', message('unauthorized', direct));
  assert.equal(state, before);
  assert.deepEqual(messagesFor(state, 'global', 'analyst-one').map(item => item.id), ['public']);
  assert.deepEqual(messagesFor(state, 'team:desk', 'trader').map(item => item.id), ['members']);
  assert.deepEqual(messagesFor(state, direct, manager).map(item => item.id), ['private']);
  assert.deepEqual(messagesFor(state, direct, 'analyst-one'), []);
  assert.deepEqual(messagesFor(state, 'team:desk', 'analyst-one'), []);
});
