import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AccessActor } from '../access/actor.ts';
import { checkAccess } from '../access/session.ts';
import type { Session } from '@supabase/supabase-js';
import { AccountGate } from './AccountGate.tsx';

afterEach(async () => { await cleanup(); });

const show = (openingProfile: { id: string; username: string } | null) =>
  render(<AccessActor value={{ id: 'a', role: 'member', openingProfile }}>
    <AccountGate id="a" signOut={() => {}}>{account => <p>{account.profile.username}</p>}</AccountGate>
  </AccessActor>);

test('the first access check can supply a verified matching profile without a second request', async t => {
  const profile = { id: 'a', username: 'confirmed' };
  const calls = t.mock.method(globalThis, 'fetch', async (_path: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('X-Eagle-Opening'), '1');
    return Response.json({ account: { id: 'a', role: 'member', status: 'active', expiresAt: null }, openingProfile: profile });
  });
  const result = await checkAccess({ user: { id: 'a' }, access_token: 'test' } as Session,
    new AbortController().signal, undefined, undefined, true);
  assert.deepEqual(result.openingProfile, profile);
  await show(result.openingProfile!);
  assert.match(document.body.textContent!, /confirmed/);
  assert.equal(calls.mock.callCount(), 1);
});

test('missing username still goes through onboarding and no other account can open', async () => {
  await show(null);
  assert.match(document.body.textContent!, /Choose your username/);
  await cleanup();
  await show({ id: 'b', username: 'not-this-account' });
  assert.doesNotMatch(document.body.textContent!, /not-this-account/);
});
