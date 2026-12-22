import { cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import { AccessActor } from './actor.ts';
import { MemberAccess } from './MemberAccess.tsx';
import { setAccessTokenProvider } from '../eagleFetch.ts';

afterEach(async () => {
  await cleanup();
  setAccessTokenProvider(null);
});

function manager(role: 'owner' | 'admin' | 'member') {
  return <AccessActor value={{ id: 'my-account', role }}><MemberAccess /></AccessActor>;
}

function button(label: string, scope: ParentNode = document) {
  const match = [...scope.querySelectorAll('button')].find(element => element.textContent === label);
  assert.ok(match, 'Missing button ' + label);
  return match;
}

function row(email: string) {
  const match = [...document.querySelectorAll('dt')].find(element => element.textContent?.startsWith(email));
  assert.ok(match, 'Missing account ' + email);
  return match.parentElement!;
}

async function setup(t: TestContext, role: 'owner' | 'admin', conflict = false) {
  const commands: Record<string, unknown>[] = [];
  const accounts = [
    { id: 'my-account', role, status: 'active' },
    { id: 'admin', role: 'admin', status: 'active' },
    { id: 'owner', role: 'owner', status: 'active' },
    { id: 'pending', role: 'member', status: 'pending' },
    { id: 'member', role: 'member', status: 'active' },
    { id: 'suspended', role: 'member', status: 'suspended' },
    { id: 'revoked', role: 'member', status: 'revoked' },
  ].map(item => ({ ...item, invitedEmail: item.id + '@example.com', expiresAt: null, rev: 4 }));
  setAccessTokenProvider(async () => 'current-test-account');
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/api/access');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer current-test-account');
    const body = JSON.parse(String(init.body));
    if (body.action === 'listAccounts') return Response.json(accounts);
    if (body.action === 'listInvites') return Response.json([
      { id: 'invitation', rev: 2, email: 'reserved@example.com', expiresAt: '2027-01-01T00:00:00Z' },
    ]);
    assert.match(body.commandId, /^[0-9a-f-]{36}$/);
    delete body.commandId;
    commands.push(body);
    return Response.json({}, { status: conflict ? 409 : 200 });
  });
  await render(manager(role));
  assert.equal(document.querySelector('input'), null);
  await click(button('Manage members'));
  return commands;
}

test('management is absent in standalone mode and for ordinary members', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No requests allowed'); });
  const local = await render(manager('owner'));
  assert.equal(local.container.textContent, '');
  setAccessTokenProvider(async () => 'member');
  const normal = await render(manager('member'));
  assert.equal(normal.container.textContent, '');
  assert.equal(fetch.mock.callCount(), 0);
});

test('administrators reserve access without email delivery and cancel with the current revision', async t => {
  const commands = await setup(t, 'admin');
  const field = document.querySelector('input[type=email]')!;
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(field, 'Guest@example.com');
  await dispatch(field, new window.Event('input', { bubbles: true }));
  await dispatch(field.closest('form')!, new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.deepEqual(commands, [{ action: 'invite', email: 'guest@example.com' }]);
  assert.match(document.body.textContent!, /Send the invitation separately through Supabase Auth/);
  await click(button('Cancel invitation'));
  assert.equal(commands.length, 1);
  await click(button('Confirm'));
  assert.deepEqual(commands[1], { action: 'cancelInvite', targetId: 'invitation', expectedRev: 2 });
});

test('administrators manage only members and all status transitions require confirmation', async t => {
  const commands = await setup(t, 'admin');
  for (const id of ['my-account', 'admin', 'owner', 'revoked']) {
    assert.equal(row(id + '@').querySelector('button'), null);
  }
  assert.doesNotMatch(document.body.textContent!, /Make owner|Make admin/);
  await click(button('Revoke', row('member@')));
  await click(button('Cancel'));
  assert.equal(commands.length, 0);
  for (const [label, targetId, action] of [
    ['Approve', 'pending', 'approve'], ['Suspend', 'member', 'suspend'],
    ['Reinstate', 'suspended', 'approve'], ['Revoke', 'member', 'revoke'],
  ]) {
    await click(button(label, row(targetId + '@')));
    await click(button('Confirm'));
    assert.deepEqual(commands.at(-1), { action, targetId, expectedRev: 4 });
  }
});

test('owner promotion explains the scope and stale revisions require a fresh read', async t => {
  const commands = await setup(t, 'owner', true);
  assert.equal(row('my-account@').querySelector('button'), null);
  assert.doesNotMatch(row('owner@').textContent!, /Suspend|Revoke/);
  await click(button('Make owner', row('admin@')));
  assert.equal(commands.length, 0);
  assert.match(document.querySelector('dialog')!.textContent!, /change your role/);
  await click(button('Confirm'));
  assert.deepEqual(commands, [{ action: 'setRole', targetId: 'admin', expectedRev: 4, role: 'owner' }]);
  assert.match(document.querySelector('[role=alert]')!.textContent!, /Refresh/);
  assert.equal(document.querySelector('dt'), null);
  await click(button('Refresh'));
  assert.ok(row('admin@'));
});
