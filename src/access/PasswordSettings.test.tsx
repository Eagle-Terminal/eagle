import { cleanup, click, dispatch, render } from '../../test/render.mjs';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { changePassword, PasswordChange, PasswordSettings } from './PasswordSettings.tsx';

afterEach(async () => { await cleanup(); setAccessTokenProvider(null); });

test('password verification uses the Auth address and never mutates a switched or unverified account', async t => {
  setAccessTokenProvider(async () => 'current-session');
  const user = { id: 'alice', email: 'login@example.com' };
  let session = { user, access_token: 'alice-session' };
  const signedIn = {
    getSession: async () => ({ data: { session } }),
    getUser: async () => ({ data: { user } }),
  } as unknown as SupabaseClient['auth'];
  const login = t.mock.fn(async ({ password }: { password: string }) => {
    if (password === 'bad') return { error: { code: 'invalid_credentials' } };
    if (password === 'switch') session = { user: { ...user, id: 'bob' }, access_token: 'different' };
    return { data: { user } };
  });
  const update = t.mock.fn(async () => ({ data: { user } }));
  const signOut = t.mock.fn(async () => ({ error: null }));
  const isolated = () => ({ signInWithPassword: login, updateUser: update, signOut }) as unknown as SupabaseClient['auth'];
  const submit = (current: string) => changePassword(signedIn, isolated, 'alice', current, 'next');
  assert.equal(await submit('bad'), 'invalid');
  assert.equal(update.mock.callCount(), 0);
  assert.equal(await submit('old'), 'updated');
  assert.deepEqual(login.mock.calls[1].arguments[0], { email: user.email, password: 'old' });
  assert.deepEqual(update.mock.calls[0].arguments[0], { password: 'next', current_password: 'old' });
  assert.equal(await submit('switch'), 'failed');
  assert.equal(update.mock.callCount(), 1);
  assert.equal(signOut.mock.callCount(), 3);
  assert.equal(await submit('old'), 'failed');
  assert.equal(login.mock.callCount(), 3);
});

test('password form checks confirmation locally and clears credentials after submission without displaying server errors', async t => {
  const change = t.mock.fn(async () => { throw Error('private-error'); });
  const { container } = await render(<PasswordChange value={change}><PasswordSettings /></PasswordChange>);
  await click(container.querySelector('button')!);
  const fields = container.querySelectorAll('input');
  const submit = () => dispatch(container.querySelector('form')!, new window.Event('submit', { bubbles: true, cancelable: true }));
  fields[0].value = 'old';
  fields[1].value = 'next';
  fields[2].value = 'wrong';
  await submit();
  assert.match(container.textContent!, /do not match/);
  assert.equal(change.mock.callCount(), 0);
  fields[2].value = 'next';
  await submit();
  assert.deepEqual(change.mock.calls[0].arguments, ['old', 'next']);
  assert.doesNotMatch(container.textContent!, /private-error/);
  assert.match(container.textContent!, /Could not change/);
  assert.ok([...fields].every(input => !input.value));
});
