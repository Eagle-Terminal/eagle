import { act } from 'react';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import { AccessActor } from './actor.ts';
import type { Actor } from './actor.ts';
import { UsersPage } from './UsersPage.tsx';
import { App } from '../App.tsx';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { initialWorkspace } from '../workspace.ts';

const config = { url: 'https://users-test.invalid', key: 'sb_publishable_test' };
const base = [
  { id: 'my-account', role: 'owner', status: 'active' },
  { id: 'admin', role: 'admin', status: 'active' },
  { id: 'owner', role: 'owner', status: 'active' },
  { id: 'pending', role: 'member', status: 'pending' },
  { id: 'member', role: 'member', status: 'active' },
  { id: 'suspended', role: 'member', status: 'suspended' },
  { id: 'revoked', role: 'member', status: 'revoked' },
  { id: 'expired', role: 'member', status: 'active', expiresAt: '2026-01-05T12:00:00Z' },
].map(item => ({
  expiresAt: null, rev: 4, invitedEmail: null, createdAt: '2026-03-02T12:00:00Z',
  email: item.id + '@example.com', username: item.id === 'pending' ? null : 'handle_' + item.id, ...item,
}));

afterEach(async () => {
  await cleanup();
  setAccessTokenProvider(null);
  clearAccountStorageScope();
  localStorage.clear();
});

function button(label: string, scope: ParentNode = document) {
  const match = [...scope.querySelectorAll('button')].find(element => element.textContent === label);
  assert.ok(match, 'Missing button ' + label);
  return match;
}
const row = (id: string) => document.querySelector<HTMLElement>(`[data-user="${id}"]`)!;
const labels = (id: string) => [...row(id).querySelectorAll('button')].map(item => item.textContent);
const shown = () => [...document.querySelectorAll<HTMLElement>('[data-user]')].map(item => item.dataset.user);
const alert = () => document.querySelector('[role=alert]')?.textContent ?? '';
async function fill(label: string, value: string) {
  const field = byLabel(label);
  const type = field.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement;
  Object.getOwnPropertyDescriptor(type.prototype, 'value')!.set!.call(field, value);
  await dispatch(field, new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}

function server(t: TestContext, users: unknown[] = base) {
  const api = { users, teams: [] as unknown[], commands: [] as Record<string, unknown>[], signals: [] as AbortSignal[], lists: 0, listStatus: 200, changeStatus: 200 };
  setAccessTokenProvider(async () => 'current-test-account', config);
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/api/access');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer current-test-account');
    api.signals.push(init.signal!);
    const body = JSON.parse(String(init.body));
    if (body.action === 'listAccounts') {
      api.lists++;
      return Response.json(body.includeRecovery ? { users: api.users, teams: api.teams } : api.users, { status: api.listStatus });
    }
    assert.match(body.commandId, /^[0-9a-f-]{36}$/);
    delete body.commandId;
    api.commands.push(body);
    return Response.json({}, { status: api.changeStatus });
  });
  return api;
}
const page = (role: Actor['role']) => <AccessActor value={{ id: 'my-account', role }}><UsersPage /></AccessActor>;

test('the page makes no request without a session or for ordinary members', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No requests allowed'); });
  assert.equal((await render(page('owner'))).container.textContent, '');
  setAccessTokenProvider(async () => 'member', config);
  assert.equal((await render(page('member'))).container.textContent, '');
  assert.equal(fetch.mock.callCount(), 0);
});

test('the list shows identity, registration, status, role and counts in a labelled table', async t => {
  server(t);
  await render(page('owner'));
  assert.match(document.body.textContent!, /8 users · 1 pending/);
  assert.equal(byLabel('Users').getAttribute('role'), 'table');
  assert.equal(document.querySelectorAll('[role=columnheader]').length, 6);
  assert.match(row('member').textContent!, /member@example\.com@handle_memberMar 2, 2026ActiveMember/);
  assert.match(row('pending').textContent!, /pending@example\.com—Mar 2, 2026Pending/);
  assert.match(row('expired').textContent!, /ExpiredSince Jan 5, 2026/);
  assert.match(row('my-account').textContent!, /\(you\)/);
});

test('search and filters combine, report no matches and survive an update', async t => {
  const api = server(t);
  await render(page('owner'));
  await fill('Search users', 'HANDLE_adm');
  assert.deepEqual(shown(), ['admin']);
  await fill('Search users', 'pending@');
  assert.deepEqual(shown(), ['pending']);
  await fill('Search users', '');
  await fill('Filter by status', 'active');
  assert.deepEqual(shown(), ['my-account', 'admin', 'owner', 'member']);
  await fill('Filter by role', 'member');
  assert.deepEqual(shown(), ['member']);
  api.users = base.map(item => item.id === 'member' ? { ...item, status: 'suspended', rev: 5 } : item);
  await click(button('Suspend', row('member')));
  await click(button('Confirm'));
  assert.equal(api.lists, 2);
  assert.match(document.body.textContent!, /User updated.*No users match these filters/);
  await fill('Filter by status', 'expired');
  assert.deepEqual(shown(), ['expired']);
});

test('administrators act only on members and each action needs an explicit confirmation', async t => {
  const api = server(t);
  await render(page('admin'));
  for (const id of ['my-account', 'admin', 'owner', 'revoked']) assert.deepEqual(labels(id), []);
  assert.deepEqual(labels('pending'), ['Approve', 'Reject']);
  assert.deepEqual(labels('member'), ['Suspend', 'Revoke']);
  assert.deepEqual(labels('suspended'), ['Reinstate', 'Revoke']);
  assert.deepEqual(labels('expired'), ['Revoke']);
  await click(button('Revoke', row('member')));
  await click(button('Cancel'));
  assert.equal(api.commands.length, 0);
  for (const [label, targetId, action, copy] of [
    ['Approve', 'pending', 'approve', /gain access/],
    ['Reject', 'pending', 'revoke', /permanently rejected.*cannot be approved later/],
    ['Suspend', 'member', 'suspend', /open sessions.*reversible.*sign in again/],
    ['Reinstate', 'suspended', 'approve', /must sign in again/],
    ['Revoke', 'member', 'revoke', /permanently.*cannot be undone.*cannot be approved again/],
  ] as const) {
    await click(button(label, row(targetId)));
    const dialog = document.querySelector('dialog')!;
    assert.match(dialog.textContent!, copy);
    assert.match(dialog.textContent!, new RegExp(targetId + '@example'));
    await click(button('Confirm'));
    assert.deepEqual(api.commands.at(-1), { action, targetId, expectedRev: 4 });
  }
});

test('only owners change roles and another owner must be demoted before losing access', async t => {
  const api = server(t);
  await render(page('owner'));
  assert.deepEqual(labels('my-account'), []);
  assert.deepEqual(labels('member'), ['Suspend', 'Revoke', 'Make admin', 'Make owner']);
  assert.deepEqual(labels('admin'), ['Suspend', 'Revoke', 'Remove admin', 'Make owner']);
  assert.deepEqual(labels('owner'), ['Make member', 'Make admin']);
  for (const [label, targetId, role] of [
    ['Make admin', 'member', 'admin'], ['Remove admin', 'admin', 'member'],
    ['Make owner', 'admin', 'owner'], ['Make member', 'owner', 'member'],
  ]) {
    await click(button(label, row(targetId)));
    await click(button('Confirm'));
    assert.deepEqual(api.commands.at(-1), { action: 'setRole', targetId, expectedRev: 4, role });
  }
});

test('only an owner may confirm succession from a list of existing eligible members', async t => {
  const api = server(t);
  api.teams = [{ id: 'desk', name: 'Research', previousOwnerId: 'revoked', candidates: ['member','suspended','my-account'] }];
  const admin = await render(page('admin'));
  assert.doesNotMatch(admin.container.textContent!, /Assign @/);
  await admin.unmount();
  await render(page('owner'));
  assert.doesNotMatch(document.body.textContent!, /Assign @handle_(my-account|suspended)/);
  await click(button('Assign @handle_member'));
  assert.equal(api.commands.length, 0);
  assert.match(document.querySelector('dialog')!.textContent!, /ownership of Research/);
  api.teams = [];
  await click(button('Confirm'));
  assert.deepEqual(api.commands, [{ action: 'recoverTeam', teamId: 'desk', previousOwnerId: 'revoked', targetId: 'member', expectedRev: 4 }]);
  assert.doesNotMatch(document.body.textContent!, /Team without a manager/);
});

test('a conflict reloads the list and asks for a review without repeating the change', async t => {
  const api = server(t);
  await render(page('admin'));
  api.changeStatus = 409;
  api.users = base.map(item => item.id === 'pending' ? { ...item, status: 'active', rev: 5 } : item);
  await click(button('Approve', row('pending')));
  await click(button('Confirm'));
  assert.equal(api.commands.length, 1);
  assert.match(alert(), /changed before your action/);
  assert.deepEqual(labels('pending'), ['Suspend', 'Revoke']);
});

test('an uncertain or denied change removes the stale list until a refresh succeeds', async t => {
  const api = server(t);
  await render(page('admin'));
  for (const [status, message] of [[503, /Refresh before trying again/], [403, /Access denied/]] as const) {
    api.changeStatus = status;
    await click(button('Suspend', row('member')));
    await click(button('Confirm'));
    assert.match(alert(), message);
    assert.deepEqual(shown(), []);
    await click(button('Refresh'));
    assert.equal(alert(), '');
    assert.equal(shown().length, 8);
  }
});

test('loading, empty and failed lists are distinct, and leaving aborts the request', async t => {
  const api = server(t, []);
  const empty = await render(page('owner'));
  assert.match(document.body.textContent!, /0 users · 0 pending.*No users yet/);
  await empty.unmount();
  api.listStatus = 503;
  const failed = await render(page('owner'));
  assert.match(alert(), /Could not verify/);
  assert.doesNotMatch(document.body.textContent!, /No users/);
  await failed.unmount();
  let signal: AbortSignal | undefined;
  t.mock.method(globalThis, 'fetch', (_path: string, init: RequestInit) => {
    signal = init.signal!;
    return new Promise(() => {});
  });
  const loading = await render(page('owner'));
  assert.match(document.body.textContent!, /Loading users/);
  assert.equal(signal!.aborted, false);
  await loading.unmount();
  assert.equal(signal!.aborted, true);
});

test('Users opens from the profile menu, closes on navigation or demotion and never reaches the stored workspace', async t => {
  const id = 'my-account';
  const sent: string[] = [];
  setAccountStorageScope(config.url, id);
  setAccessTokenProvider(async () => 'current-test-account', config);
  accountLocal.setItem('eagle.workspace.v1', JSON.stringify(initialWorkspace()));
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/eagle_team_profile')) return Response.json({ id, username: 'Me' });
    const body = String(init?.body ?? '');
    if (body.includes('"listAccounts"')) return Response.json(base);
    sent.push(body);
    return new Response('{}', { status: 503 });
  });
  let become: (role: Actor['role']) => void = () => {};
  const { useState } = await import('react');
  function Session() {
    const [role, setRole] = useState<Actor['role']>('admin');
    become = setRole;
    return <AccessActor value={{ id, role }}><App onSignOut={() => {}} /></AccessActor>;
  }
  await render(<Session />);
  const stored = () => accountLocal.getItem('eagle.workspace.v1')!;
  const visible = () => document.querySelector('.users-page') !== null;
  const menu = async (label: string) => {
    await click(byLabel('Profile picture'));
    await click(button(label, byLabel('Account menu')));
  };
  const before = stored();
  await menu('Users');
  assert.ok(visible());
  assert.equal(document.title, 'Users · Eagle');
  assert.equal(button('Users', byLabel('Settings')).getAttribute('aria-current'), 'page');
  assert.equal(stored(), before);

  const header = document.querySelector('.site-header');
  const sidebar = byLabel('Settings');
  assert.doesNotMatch(document.querySelector('.users-page')!.textContent!, /API Monitor/);
  const monitor = button('API Monitor', sidebar);
  assert.equal(button('Users', sidebar).nextElementSibling, monitor);
  await click(monitor);
  assert.equal(window.location.pathname, '/admin/monitor');
  assert.equal(document.title, 'API Monitor · Eagle');
  assert.equal(document.querySelector('.site-header'), header);
  assert.equal(stored(), before);
  assert.equal(visible(), false);
  assert.equal(byLabel('Settings'), sidebar);
  assert.equal(monitor.getAttribute('aria-current'), 'page');
  const activePage = () => byLabel('Main navigation').querySelector('[aria-current="page"]')?.textContent;
  assert.equal(activePage(), 'API Monitor');
  assert.ok(document.querySelector('.settings-page > section .eagleMonitor'));
  await click(button('Users', sidebar));
  assert.ok(visible());
  assert.equal(window.location.pathname, '/');
  assert.equal(activePage(), 'Users');
  await menu('API Monitor');
  assert.equal(activePage(), 'API Monitor');
  assert.equal(document.title, 'API Monitor · Eagle');
  assert.equal(stored(), before);

  await click(byLabel('Main navigation').querySelector('.topnav-item')!);
  assert.equal(visible(), false, 'returning to the same dashboard closes admin views');
  assert.equal(window.location.pathname, '/');
  assert.equal(document.querySelector('.eagleMonitor'), null);
  await menu('Users');
  await click(button('Profile', byLabel('Settings')));
  assert.equal(visible(), false);
  assert.equal(JSON.parse(stored()).settingsSection, 'profile');
  assert.doesNotMatch(document.body.textContent!, /Member access|Reserve access/);
  await click(button('Users', byLabel('Settings')));
  assert.ok(visible());
  assert.equal(JSON.parse(stored()).settingsSection, 'profile');
  await act(async () => {
    window.location.hash = 'builder';
    window.dispatchEvent(new window.Event('hashchange'));
  });
  assert.equal(visible(), false);

  await menu('Users');
  assert.ok(visible());
  await act(async () => become('member'));
  assert.equal(visible(), false);
  await click(byLabel('Profile picture'));
  assert.equal([...byLabel('Account menu').querySelectorAll('button')].some(item => ['Users', 'API Monitor'].includes(item.textContent ?? '')), false);
  await act(async () => become('admin'));
  assert.equal(visible(), false, 'regaining the role does not reopen the page');
  assert.doesNotMatch(stored() + sent.join(), /"settingsSection":"(users|monitor)"/);
});
