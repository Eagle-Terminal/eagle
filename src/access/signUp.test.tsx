import { cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act } from 'react';
import type { TestContext } from 'node:test';
import { AuthClient } from '@supabase/supabase-js';
import { accountStorageKey } from '../accountStorage.ts';
import { createAccess } from './Access.tsx';
import { googleFlowStarted, takeAuthLink } from './configuration.ts';
import { startGoogle } from './google.ts';
import { authStorageKey } from './session.ts';

const email = 'new@example.com';
const password = 'example-password';
const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
const access_token = 'e30.' + payload + '.dGVzdA';
const user = { id: 'newcomer', email, email_confirmed_at: '2026-01-01T10:05:00Z' };

function setup(t: TestContext, name: string) {
  const config = { url: 'https://eagle-' + name + '.invalid', key: 'sb_publishable_test' };
  const init = t.mock.method(AuthClient.prototype, 'initialize');
  t.after(async () => { for (const call of init.mock.calls) await call.this.dispose(); });
  return { config, storage: authStorageKey(config.url) };
}

const labelled = (container: HTMLElement, label: string) => {
  const match = [...container.querySelectorAll('button')].find(item => item.textContent === label);
  assert.ok(match, 'Missing button ' + label);
  return match;
};

function fill(container: HTMLElement) {
  const form = container.querySelector('form')!;
  form.querySelector<HTMLInputElement>('[name=identifier]')!.value = email;
  return dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
}

const account = (status: string) => Response.json({ account: { id: user.id, status, role: 'member', expiresAt: null } });

afterEach(async () => {
  await cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

test('switching between login and registration keeps the Eagle header and clears password and handle', async t => {
  const { config } = setup(t, 'screens');
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  const header = container.querySelector('header.topbar .brand-wordmark');
  assert.ok(header);
  assert.equal(container.querySelector('h1')!.textContent, 'Sign in to Eagle');
  const identifier = container.querySelector<HTMLInputElement>('[name=identifier]')!;
  const secret = container.querySelector<HTMLInputElement>('[name=password]')!;
  identifier.value = '@Trader';
  secret.value = password;
  assert.equal(secret.type, 'password');
  await click(container.querySelector('[aria-label="Show password"]')!);
  assert.equal(secret.type, 'text');
  await click(container.querySelector('[aria-label="Hide password"]')!);
  assert.equal(secret.type, 'password');
  await click(labelled(container, 'Sign up'));
  assert.equal(container.querySelector('header.topbar .brand-wordmark'), header);
  assert.equal(container.querySelector('h1')!.textContent, 'Create your account');
  assert.equal(labelled(container, 'Create account').type, 'submit');
  assert.equal(container.querySelector('[name=password]'), null);
  assert.equal(identifier.type, 'email');
  assert.equal(identifier.value, '');
  identifier.value = email;
  await click(labelled(container, 'Sign in'));
  assert.equal(container.querySelector<HTMLInputElement>('[name=password]')!.value, '');
  assert.equal(identifier.value, email);
  assert.equal(requests.mock.callCount(), 0);
});

test('sign-up needs no invitation, asks for no password and never reveals an existing account', async t => {
  const { config, storage } = setup(t, 'signup');
  const replies = [
    Response.json({ ...user, email_confirmed_at: null, identities: [{ id: 'x' }] }),
    Response.json({ ...user, email_confirmed_at: null, identities: [] }),
    Response.json({ error_code: 'user_already_exists', msg: 'User already registered' }, { status: 422 }),
  ];
  const calls = t.mock.method(globalThis, 'fetch', async () => replies.shift());
  const Login = await createAccess(config, null);
  const shown = new Set<string>();
  for (let index = 1; index <= 3; index++) {
    const view = await render(<Login />);
    await click(labelled(view.container, 'Sign up'));
    // A password chosen before the address is confirmed proves nothing.
    assert.equal(view.container.querySelector('[type=password]'), null);
    await fill(view.container);
    assert.equal(calls.mock.callCount(), index);
    assert.equal(view.container.querySelector('[role=alert]'), null);
    shown.add(view.container.querySelector('[role=status]')!.textContent!);
    await view.unmount();
  }
  assert.equal(shown.size, 1);
  assert.match([...shown][0], /confirm your address and choose a password.*administrator must approve/);
  const [url, init] = calls.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/auth/v1/signup');
  assert.equal(new URL(url).searchParams.get('redirect_to'), window.location.origin + '/');
  assert.equal(JSON.parse(init.body).code_challenge ?? null, null);
  const throwaways = calls.mock.calls.map(call => JSON.parse(call.arguments[1].body).password);
  assert.ok(new Set(throwaways).size === 3 && throwaways.every(value => value.length >= 36));
  assert.equal(localStorage.getItem(storage), null);
});

test('rate limits have a distinct message and private errors stay private', async t => {
  const { config } = setup(t, 'limits');
  const replies = [
    Response.json({ error_code: 'over_email_send_rate_limit', msg: 'private' }, { status: 429 }),
    Response.json({ error_code: 'unexpected_failure', msg: 'private' }, { status: 422 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  await click(labelled(container, 'Sign up'));
  await fill(container);
  assert.match(container.textContent!, /Too many attempts/);
  await fill(container);
  assert.match(container.textContent!, /Could not create your account/);
  assert.doesNotMatch(container.textContent!, /private/);
});

for (const reset of [false, true]) test((reset ? 'recovery' : 'registration') + ' allows corrections and resends only after the cooldown', async t => {
  const { config } = setup(t, reset ? 'reset-resend' : 'signup-resend');
  const paths: string[] = [];
  const destinations: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    destinations.push(body.email);
    paths.push(new URL(url).pathname);
    assert.equal(init.credentials, 'omit');
    assert.equal(new URL(url).searchParams.get('redirect_to'), window.location.origin + '/');
    if (paths.length === 3) {
      assert.equal(body.password, undefined);
      if (!reset) assert.equal(body.type, 'signup');
      return Response.json({ error_code: 'user_not_found', msg: 'private' }, { status: 404 });
    }
    return reset ? Response.json({}) : Response.json({ error_code: 'user_already_exists', msg: 'private' }, { status: 422 });
  });
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  await click(labelled(container, reset ? 'Forgot password?' : 'Sign up'));
  const form = container.querySelector('form')!;
  const input = form.querySelector<HTMLInputElement>('[name=identifier]')!;
  const button = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const send = () => dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  const edit = (value: string) => {
    input.value = value;
    return dispatch(input, new window.Event('input', { bubbles: true }));
  };
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let tick: () => void;
  const schedule = window.setTimeout.bind(window);
  t.mock.method(window, 'setTimeout', (callback: () => void, delay: number) => {
    if (delay !== 1000) return schedule(callback, delay);
    tick = callback;
    return 0;
  });
  await edit(email);
  await send();
  const notice = container.querySelector('[role=status]')!.textContent;
  assert.match(button.textContent!, /Resend .+ \(60s\)/);
  assert.equal(button.disabled, true);
  await send();
  assert.equal(paths.length, 1);
  await edit('corrected@example.com');
  assert.equal(button.disabled, false);
  assert.equal(container.querySelector('[role=status]'), null);
  await send();
  await edit(email.toUpperCase());
  assert.equal(button.disabled, true);
  now += 59_000;
  await act(async () => tick());
  assert.match(button.textContent!, /\(1s\)/);
  now += 1000;
  await act(async () => tick());
  assert.equal(button.disabled, false);
  await send();
  const initial = reset ? '/auth/v1/recover' : '/auth/v1/signup';
  assert.deepEqual(paths, [initial, initial, reset ? initial : '/auth/v1/resend']);
  assert.deepEqual(destinations, [email, 'corrected@example.com', email.toUpperCase()]);
  assert.equal(button.disabled, true);
  assert.equal(container.querySelector('[role=status]')!.textContent, notice);
  assert.doesNotMatch(container.textContent!, /private/);
});

test('an email confirmation requires a new password before it can replace the saved session', async t => {
  const { config, storage } = setup(t, 'confirm');
  localStorage.setItem(storage, 'another-account');
  window.history.replaceState(null, '', '/#' + new URLSearchParams({ type: 'signup', access_token, refresh_token: 'refresh' }));
  const link = takeAuthLink();
  assert.equal(window.location.hash, '');
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(init.method + ' ' + new URL(url).pathname);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + access_token);
    if (init.method === 'PUT') {
      assert.equal(JSON.parse(String(init.body)).password, password);
      assert.equal(localStorage.getItem(storage), 'another-account');
    }
    return Response.json(user);
  });
  const Confirmed = await createAccess(config, link);
  const { container } = await render(<Confirmed />);
  assert.ok(container.querySelector('header.topbar .brand-wordmark'));
  assert.equal(container.querySelector('#access-title')?.textContent, 'Create your password');
  assert.match(container.textContent!, /Email confirmed.*Choose a password.*new@example\.com/);
  assert.deepEqual(calls, ['GET /auth/v1/user']);
  assert.equal(localStorage.getItem(storage), 'another-account');
  const form = container.querySelector('form')!;
  const send = async (confirm: string) => {
    form.querySelector<HTMLInputElement>('[name=password]')!.value = password;
    form.querySelector<HTMLInputElement>('[name=confirm]')!.value = confirm;
    await dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  };
  assert.ok([...form.querySelectorAll<HTMLInputElement>('[type=password]')].every(input => input.minLength === 8));
  await send('different');
  assert.match(container.textContent!, /do not match/);
  assert.equal(calls.length, 1);
  await send(password);
  assert.deepEqual(calls, ['GET /auth/v1/user', 'PUT /auth/v1/user', 'GET /auth/v1/user']);
  assert.equal(JSON.parse(localStorage.getItem(storage)!).user.id, user.id);
});

test('codes and errors leave the address at once and count only for the tab that started Google', () => {
  window.history.replaceState(null, '', '/?page=2&code=forged#section');
  assert.equal(takeAuthLink(), 'invalid');
  assert.equal(window.location.search + window.location.hash, '?page=2#section');
  sessionStorage.setItem('eagle-google-code-verifier', 'verifier');
  window.history.replaceState(null, '', '/?code=mine&page=2');
  assert.deepEqual(takeAuthLink(), { kind: 'google', code: 'mine' });
  assert.equal(window.location.search, '?page=2');
  window.history.replaceState(null, '', '/?error=access_denied&error_description=x#error=access_denied&error_description=x');
  assert.deepEqual(takeAuthLink(), { kind: 'googleFailed' });
  assert.equal(window.location.search + window.location.hash, '');
  window.history.replaceState(null, '', '/#error=access_denied&error_code=otp_expired');
  assert.equal(takeAuthLink(), 'invalid');
});

test('Google uses PKCE, keeps tokens out of session storage and ends in a pending account', async t => {
  const { config, storage } = setup(t, 'google');
  const calls: string[] = [];
  let verifier = '';
  let registered = false;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input, window.location.origin);
    calls.push(url.pathname);
    if (url.pathname === '/auth/v1/settings') {
      assert.equal(new Headers(init.headers).get('apikey'), config.key);
      return Response.json({ external: { google: true } });
    }
    if (url.pathname === '/auth/v1/token') {
      assert.equal(url.search, '?grant_type=pkce');
      assert.deepEqual(JSON.parse(String(init.body)), { auth_code: 'returned', code_verifier: verifier });
      return Response.json({ access_token, refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600, user });
    }
    if (url.pathname === '/auth/v1/user') return Response.json(user);
    assert.equal(url.pathname, '/api/access');
    if (init.method === 'POST') {
      assert.equal(JSON.parse(String(init.body)).action, 'register');
      registered = true;
      return Response.json({});
    }
    return account(registered ? 'pending' : 'uninvited');
  });
  let destination: URL | undefined;
  assert.equal(await startGoogle(config, url => { destination = new URL(url); }), 'started');
  assert.equal(destination!.origin + destination!.pathname, config.url + '/auth/v1/authorize');
  assert.equal(destination!.searchParams.get('provider'), 'google');
  assert.equal(destination!.searchParams.get('redirect_to'), window.location.origin + '/');
  assert.equal(destination!.searchParams.get('code_challenge_method'), 's256');
  verifier = JSON.parse(sessionStorage.getItem('eagle-google-code-verifier')!);
  assert.ok(verifier.length > 40);

  window.history.replaceState(null, '', '/?code=returned');
  const Returned = await createAccess(config, takeAuthLink());
  assert.equal(googleFlowStarted(), false);
  assert.equal(sessionStorage.length, 0);
  assert.equal(JSON.parse(localStorage.getItem(storage)!).user.id, user.id);
  const { container } = await render(<Returned />);
  assert.match(container.textContent!, /new@example\.com.*waiting for approval/);
  assert.equal(calls.filter(path => path === '/auth/v1/token').length, 1);
  assert.throws(() => accountStorageKey('draft'));
});

test('a disabled provider, a cancelled flow and a rejected code all stay on the sign-in screen', async t => {
  const { config, storage } = setup(t, 'google-failed');
  const calls = t.mock.method(globalThis, 'fetch', async (url: string) => url.includes('/settings')
    ? Response.json({ external: { google: false } })
    : Response.json({ error_code: 'bad_code_verifier', msg: 'private' }, { status: 400 }));
  const Login = await createAccess(config, null);
  const first = await render(<Login />);
  await click(labelled(first.container, 'Continue with Google'));
  assert.match(first.container.textContent!, /not available yet/);
  assert.equal(googleFlowStarted(), false);
  await first.unmount();
  for (const search of ['?error=access_denied', '?code=rejected']) {
    sessionStorage.setItem('eagle-google-code-verifier', JSON.stringify('verifier'));
    window.history.replaceState(null, '', '/' + search);
    const Failed = await createAccess(config, takeAuthLink());
    const view = await render(<Failed />);
    assert.match(view.container.querySelector('[role=alert]')!.textContent!, /Could not sign in with Google/);
    assert.ok(view.container.querySelector('form'));
    assert.equal(sessionStorage.length, 0);
    await view.unmount();
  }
  assert.equal(calls.mock.callCount(), 2);
  assert.equal(localStorage.getItem(storage), null);
});

test('a pending account gets feedback, then opens by itself on approval with the same session', async t => {
  await import('../App.tsx');
  const { config, storage } = setup(t, 'pending');
  localStorage.setItem(storage, JSON.stringify({
    access_token, refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  }));
  let status = 'pending';
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    paths.push(url);
    return url === '/api/access' ? account(status) : Response.json({ id: user.id, username: 'Newcomer' });
  });
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  assert.match(container.textContent!, /new@example\.com/);
  assert.doesNotMatch(container.textContent!, /Not approved yet/);
  await click(labelled(container, 'Check approval status'));
  assert.match(container.textContent!, /Not approved yet/);
  labelled(container, 'Sign out');
  status = 'active';
  await dispatch(window, new window.Event('focus'));
  for (let i = 0; i < 5; i++) await dispatch(document.body, new window.Event('noop'));
  assert.equal(container.querySelector('.eagle-access'), null);
  assert.ok(container.querySelector('.workspace'));
  assert.ok(!paths.some(path => path.includes('/auth/v1/')));
});

test('suspension is described as reversible and revocation as permanent without a retry', async t => {
  const { config, storage } = setup(t, 'blocked');
  localStorage.setItem(storage, JSON.stringify({
    access_token, refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  }));
  let status = 'suspended';
  t.mock.method(globalThis, 'fetch', async () => account(status));
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  assert.match(container.textContent!, /administrator can reinstate/);
  status = 'revoked';
  await click(labelled(container, 'Retry'));
  assert.match(container.textContent!, /permanently revoked/);
  assert.deepEqual([...container.querySelectorAll('button')].map(item => item.textContent), ['Sign out']);
});

test('sign-in accepts a Team handle and establishes the standard Supabase session', async t => {
  const { config, storage } = setup(t, 'username');
  const tokenPair = { access_token, refresh_token: 'by-username' };
  const request = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === '/api/access' && options.method === 'POST') return Response.json(tokenPair);
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + access_token);
    if (url === config.url + '/auth/v1/user') {
      assert.equal(options.credentials, 'omit');
      return Response.json(user);
    }
    assert.equal(url, '/api/access');
    return account('pending');
  });
  const Login = await createAccess(config, null);
  const { container } = await render(<Login />);
  const form = container.querySelector('form')!;
  assert.match(form.textContent!, /Email or username/);
  form.querySelector<HTMLInputElement>('[name=identifier]')!.value = ' @Trader.1 ';
  form.querySelector<HTMLInputElement>('[name=password]')!.value = password;
  await dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.deepEqual(request.mock.calls.map(call => call.arguments[0]), ['/api/access', config.url + '/auth/v1/user', '/api/access']);
  const [url, options] = request.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, '/api/access');
  assert.equal(options.credentials, 'same-origin');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  assert.equal(new Headers(options.headers).get('X-Eagle-Sign-In'), 'username');
  assert.deepEqual(JSON.parse(String(options.body)), { username: 'Trader.1', password });
  assert.equal(JSON.parse(localStorage.getItem(storage)!).user.id, user.id);
  assert.match(container.textContent!, /waiting for approval/);
  assert.throws(() => accountStorageKey('draft'));
});
