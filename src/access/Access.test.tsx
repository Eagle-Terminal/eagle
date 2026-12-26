import { cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import { AuthClient } from '@supabase/supabase-js';
import { accountStorageKey } from '../accountStorage.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { createAccess } from './Access.tsx';
import { takeAuthLink } from './configuration.ts';
import { authStorageKey } from './session.ts';

const invited = { id: 'guest', email: 'guest@example.com', invited_at: '2026-01-01T10:00:00Z' };
const verified = { ...invited, email_confirmed_at: '2026-01-01T10:05:00Z' };
const password = 'example-password';

// Keep the installed SDK's session handling. Only the HTTP responses are simulated.
function authFixture(t: TestContext, flow: string) {
  const config = { url: 'https://eagle-' + flow + '.invalid', key: 'sb_publishable_test' };
  const init = t.mock.method(AuthClient.prototype, 'initialize');
  t.after(async () => {
    for (const call of init.mock.calls) await call.this.dispose();
  });
  return { config, storage: authStorageKey(config.url) };
}

function passwordLink(type: 'invite' | 'recovery') {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const access_token = 'e30.' + payload + '.dGVzdA';
  window.history.replaceState(null, '', '/#' + new URLSearchParams({ type, access_token, refresh_token: 'refresh', token_type: 'bearer' }));
  const link = takeAuthLink();
  assert.equal(window.location.hash, '');
  assert.deepEqual(link, { kind: 'password', tokens: { access_token, refresh_token: 'refresh' } });
  return { kind: 'password' as const, tokens: { access_token, refresh_token: 'refresh' } };
}

function submit(container: HTMLElement, confirm?: string) {
  const form = container.querySelector('form')!;
  if (confirm) form.querySelector<HTMLInputElement>('[name=confirm]')!.value = confirm;
  else form.querySelector<HTMLInputElement>('[name=identifier]')!.value = invited.email;
  form.querySelector<HTMLInputElement>('[name=password]')!.value = password;
  return dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
}

afterEach(async () => {
  await cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

test('a password login before email confirmation does not create an Eagle session and offers a new confirmation email', async t => {
  const { config, storage } = authFixture(t, 'login');
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error_code: 'email_not_confirmed', msg: 'Email not confirmed',
  }, { status: 400 }));
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  await submit(container);
  assert.equal(calls.mock.callCount(), 1);
  const [url, init] = calls.mock.calls[0].arguments;
  assert.equal(url, config.url + '/auth/v1/token?grant_type=password');
  assert.equal(init.credentials, 'omit');
  assert.equal(JSON.parse(init.body).email, invited.email);
  assert.match(container.textContent!, /Confirm your email address/);
  await click([...container.querySelectorAll('button')].find(item => item.textContent === 'Resend confirmation email')!);
  const [resendUrl, resendInit] = calls.mock.calls[1].arguments;
  assert.equal(new URL(resendUrl).pathname, '/auth/v1/resend');
  assert.equal(new URL(resendUrl).searchParams.get('redirect_to'), window.location.origin + '/');
  assert.equal(JSON.parse(resendInit.body).type, 'signup');
  assert.equal(JSON.parse(resendInit.body).email, invited.email);
  assert.equal(localStorage.getItem(storage), null);
  assert.throws(() => accountStorageKey('draft'));
});

test('password recovery returns to the current origin', async t => {
  const { config, storage } = authFixture(t, 'forgot');
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  await click([...container.querySelectorAll('button')].find(item => item.textContent === 'Forgot password?')!);
  assert.equal(container.querySelector('input[type=password]'), null);
  const form = container.querySelector('form')!;
  form.querySelector<HTMLInputElement>('[name=identifier]')!.value = invited.email;
  await dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.match(container.textContent!, /check your email/);
  assert.equal(calls.mock.callCount(), 1);
  const [url, init] = calls.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/auth/v1/recover');
  assert.equal(new URL(url).searchParams.get('redirect_to'), window.location.origin + '/');
  assert.equal(JSON.parse(init.body).email, invited.email);
  assert.equal(localStorage.getItem(storage), null);
  await click(container.querySelector('button[type=button]')!);
  assert.ok(container.querySelector('input[type=password]'));
});

for (const kind of ['password', 'confirmed'] as const) test(kind + ' setup preserves another session if sign-in fails after saving', async t => {
  const { config, storage } = authFixture(t, kind + '-failed-handoff');
  const prior = kind === 'confirmed' ? JSON.stringify({
    access_token: 'existing-access', refresh_token: 'existing-refresh', token_type: 'bearer',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'existing-user', email: 'previous@example.com' },
  }) : null;
  if (prior) localStorage.setItem(storage, prior);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls.push(init.method!);
    if (calls.length > 2) return Response.json({ error_code: 'session_not_found', msg: 'private' }, { status: 401 });
    return Response.json(verified);
  });
  const Setup = await createAccess(config, { ...passwordLink('recovery'), kind });
  const { container } = await render(<Setup />);
  await submit(container, password);
  assert.deepEqual(calls, ['GET', 'PUT', 'GET']);
  assert.match(container.querySelector('[role=status]')!.textContent!, /password was saved.*another account.*sign out.*sign in/i);
  assert.doesNotMatch(container.textContent!, /private|try again|previous@example/i);
  assert.equal(container.querySelector('form'), null);
  assert.equal(container.querySelector('a[href="/"]')!.textContent, 'Back to Eagle');
  assert.equal(localStorage.getItem(storage), prior);
  assert.throws(() => accountStorageKey('draft'));
});

test('a session changed by another tab during the password handoff takes precedence', async t => {
  const { config, storage } = authFixture(t, 'concurrent-sign-in');
  let saved = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'PUT') saved = true;
    else if (saved) localStorage.setItem(storage, 'new-session-from-another-tab');
    return Response.json(verified);
  });
  const Setup = await createAccess(config, passwordLink('recovery'));
  const { container } = await render(<Setup />);
  await submit(container, password);
  assert.equal(localStorage.getItem(storage), 'new-session-from-another-tab');
  assert.equal(container.querySelector('a[href="/"]')!.textContent, 'Back to Eagle');
});

test('the verified invitation sets the password before acceptance and opens Eagle only after approval', async t => {
  await import('../App.tsx');
  const { config, storage } = authFixture(t, 'invite');
  const link = passwordLink('invite');
  const calls: string[] = [];
  let status = 'uninvited';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + link.tokens.access_token);
    if (url === config.url + '/auth/v1/user') {
      calls.push(init.method!);
      if (init.method === 'PUT') assert.equal(JSON.parse(String(init.body)).password, password);
      return Response.json(verified);
    }
    if (url === config.url + '/rest/v1/rpc/eagle_team_profile') {
      assert.equal(status, 'active');
      assert.equal(new Headers(init.headers).get('apikey'), config.key);
      calls.push('Team');
      return Response.json({ id: invited.id, username: 'Guest' });
    }
    assert.equal(url, '/api/access');
    if (init.method === 'POST') {
      const { action } = JSON.parse(String(init.body));
      calls.push(action);
      status = 'pending';
      return Response.json({ id: invited.id, status });
    }
    calls.push(status);
    return Response.json({ account: { id: invited.id, status, role: 'member', expiresAt: null } });
  });
  const Setup = await createAccess(config, link);
  const view = await render(<Setup />);
  assert.match(view.container.textContent!, /guest@example\.com/);
  await submit(view.container, 'mismatch');
  assert.match(view.container.textContent!, /do not match/);
  assert.deepEqual(calls, ['GET']);
  assert.equal(localStorage.getItem(storage), null);
  await submit(view.container, password);
  assert.deepEqual(calls, ['GET', 'PUT', 'GET']);
  assert.equal(JSON.parse(localStorage.getItem(storage)!).user.id, invited.id);
  await view.unmount();
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  assert.match(container.textContent!, /waiting for approval/);
  assert.deepEqual(calls.slice(3), ['uninvited', 'register', 'pending']);
  assert.throws(() => accountStorageKey('draft'));
  await assert.rejects(eagleFetch('/api/chart-history'));
  status = 'active';
  await click(container.querySelector('.account-primary')!);
  assert.equal(container.querySelector('.eagle-access'), null);
  assert.ok(container.querySelector('.workspace'));
  assert.match(accountStorageKey('draft'), /:guest:/);
  assert.equal(calls.filter(action => action === 'register').length, 1);
  assert.equal(calls.filter(action => action === 'Team').length, 1);
});

test('a rejected recovery link cannot open password setup for a previously signed-in account', async t => {
  const { config, storage } = authFixture(t, 'expired');
  const link = passwordLink('recovery');
  localStorage.setItem(storage, 'another-account');
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error_code: 'session_not_found', msg: 'Session unavailable',
  }, { status: 401 }));
  const Setup = await createAccess(config, link);
  const { container } = await render(<Setup />);
  assert.match(container.querySelector('[role=alert]')!.textContent!, /could not be verified/);
  assert.equal(container.querySelector('form'), null);
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(localStorage.getItem(storage), 'another-account');
  assert.throws(() => accountStorageKey('draft'));
});

test('recovery cannot replace the saved browser session before the password update succeeds', async t => {
  const { config, storage } = authFixture(t, 'recovery');
  const link = passwordLink('recovery');
  const calls: string[] = [];
  localStorage.setItem(storage, 'another-account');
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, config.url + '/auth/v1/user');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + link.tokens.access_token);
    calls.push(init.method!);
    if (init.method === 'PUT') assert.equal(localStorage.getItem(storage), 'another-account');
    return Response.json(verified);
  });
  const Setup = await createAccess(config, link);
  const { container } = await render(<Setup />);
  await submit(container, password);
  assert.deepEqual(calls, ['GET', 'PUT', 'GET']);
  assert.equal(JSON.parse(localStorage.getItem(storage)!).user.id, verified.id);
  assert.throws(() => accountStorageKey('draft'));
});
