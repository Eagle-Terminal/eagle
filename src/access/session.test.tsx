import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import { act } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { accountLocal, accountStorageKey, setAccountStorageScope, storageGeneration } from '../accountStorage.ts';
import { initialWorkspace } from '../workspace.ts';
import { getAccountProfile } from '../accounts/teamService.ts';
import { eagleFetch, eagleTeamFetch } from '../eagleFetch.ts';
import { accessConfig, takeAuthLink } from './configuration.ts';
import { authStorageKey, checkAccess, watchAccess } from './session.ts';
import type { AccessState } from './session.ts';
import { createAccess, TerminalAccess } from './Access.tsx';

const project = 'https://fbslneizynkxartimtdw.supabase.co';
const key = 'sb_publishable_test';
const config = { url: project, key };
const alice = { user: { id: 'alice' }, access_token: 'alice-token', expires_at: Math.floor(Date.now() / 1000) + 3600 } as Session;
const bob = { user: { id: 'bob' }, access_token: 'bob-token' } as Session;
const response = (status: string, id = 'alice', expiresAt: string | null = null) =>
  Response.json({ account: { id, status, expiresAt, role: 'member' } });
const flush = () => new Promise(resolve => setImmediate(resolve));

function stubAuth() {
  let session: Session | null = null;
  let listener: (event: string, next: Session | null) => void = () => {};
  const setShared = (next: Session | null) => { session = next; };
  const announce = (next: Session | null, event = next ? 'SIGNED_IN' : 'SIGNED_OUT') => listener(event, next);
  const emit = (next: Session | null) => { setShared(next); announce(next); };
  const auth = {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: (cb: typeof listener) => {
      listener = cb;
      cb('INITIAL_SESSION', session);
      return { data: { subscription: { unsubscribe() { listener = () => {}; } } } };
    },
    signOut: async ({ scope }: { scope: string }) => {
      assert.equal(scope, 'local');
      emit(null);
      return { error: null };
    },
  } as unknown as SupabaseClient['auth'];
  return { emit, auth, setShared, announce };
}

afterEach(async () => {
  await cleanup();
  window.history.replaceState(null, '', '/');
});

test('ordinary first pageshow does not cancel and repeat an in-flight initial access request', async t => {
  const { auth, setShared } = stubAuth();
  setShared(alice);
  const pending = Promise.withResolvers<Response>();
  const calls = t.mock.method(globalThis, 'fetch', () => pending.promise);
  const states: AccessState[] = [];
  const watcher = watchAccess(auth, config, state => states.push(state));
  try {
    await flush();
    assert.equal(calls.mock.callCount(), 1);
    window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: false }));
    await flush();
    assert.equal(calls.mock.callCount(), 1);
    pending.resolve(response('active'));
    await flush();
    assert.equal(states.at(-1), 'active');
  } finally { watcher.close(); }
});

test('missing configuration cannot enable the local terminal', () => {
  assert.equal(accessConfig(), 'invalid');
  assert.equal(accessConfig(project, key), 'invalid');
  assert.equal(accessConfig('', '', 'production'), 'invalid');
  assert.equal(accessConfig(project, undefined, 'production'), 'invalid');
  assert.equal(accessConfig(undefined, key, 'production'), 'invalid');
  assert.equal(accessConfig(project + '.example', key, 'production'), 'invalid');
  assert.equal(accessConfig('https://other.supabase.co', key, 'production'), 'invalid');
  assert.equal(accessConfig(project, 'sb_secret_forbidden', 'production'), 'invalid');
  assert.deepEqual(accessConfig(project + '/', key, 'production'), { url: project, key });
});

test('password fragment is consumed once and errors or unrelated credentials never authorize access', () => {
  window.history.replaceState(null, '', '/?page=2#type=invite&access_token=t&refresh_token=r');
  assert.deepEqual(takeAuthLink(), { kind: 'password', tokens: { access_token: 't', refresh_token: 'r' } });
  assert.equal(window.location.search, '?page=2');
  assert.equal(window.location.hash, '');
  assert.equal(takeAuthLink(), null);
  for (const fragment of ['error_code=otp_expired', 'type=invite&access_token=t', 'type=login&access_token=t&refresh_token=r']) {
    window.history.replaceState(null, '', '/#' + fragment);
    assert.equal(takeAuthLink(), 'invalid');
    assert.equal(window.location.hash, '');
  }
});

test('the password setup uses the isolated invitation session, never the existing browser account', async t => {
  const oldKey = 'sb-fbslneizynkxartimtdw-auth-token';
  localStorage.setItem(oldKey, 'previous-account');
  t.after(() => localStorage.removeItem(oldKey));
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const access_token = 'e30.' + payload + '.dGVzdA';
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, project + '/auth/v1/user');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + access_token);
    calls.push(init.method!);
    return init.method === 'GET'
      ? Response.json({ id: 'alice', email: 'alice@example.com' })
      : Response.json({ message: 'Weak password' }, { status: 422 });
  });
  const Setup = await createAccess({ url: project, key }, { kind: 'password', tokens: { access_token, refresh_token: 'refresh' } });
  const { container } = await render(<Setup />);
  assert.match(container.textContent, /alice@example\.com/);
  const form = container.querySelector('form')!;
  form.querySelector('input[name=password]')!.value = 'short';
  form.querySelector('input[name=confirm]')!.value = 'short';
  await dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.deepEqual(calls, ['GET', 'PUT']);
  assert.match(container.textContent, /stronger password/);
  assert.equal(localStorage.getItem(oldKey), 'previous-account');
});

test('a new user registers without an invitation and still needs approval, with no identity in the request body', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/access');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer alice-token');
    calls.push(init.method ?? 'GET');
    if (init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      assert.match(body.commandId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(body, { action: 'register', commandId: body.commandId });
      return new Response(null, { status: 204 });
    }
    return response(calls.length === 1 ? 'uninvited' : 'pending');
  });
  assert.equal((await checkAccess(alice, new AbortController().signal)).status, 'pending');
  assert.deepEqual(calls, ['GET', 'POST', 'GET']);
});

test('registration reports session expiry and rechecks a concurrent registration before granting access', async t => {
  const queue = [
    response('uninvited'), new Response(null, { status: 401 }),
    response('uninvited'), new Response(null, { status: 409 }), response('pending'),
  ];
  t.mock.method(globalThis, 'fetch', async () => queue.shift());
  const read = () => checkAccess(alice, new AbortController().signal);
  assert.equal((await read()).status, 'expired');
  assert.equal((await read()).status, 'pending');
  assert.equal(queue.length, 0);
});

test('revoked sessions, refused registrations and malformed account data fail closed', async t => {
  const queue = [
    new Response(null, { status: 401 }),
    response('uninvited'), new Response(null, { status: 403 }),
    response('active', 'bob'), response('unknown'), response('active', 'alice', 'invalid'), new Response('', { status: 500 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => queue.shift());
  const read = () => checkAccess(alice, new AbortController().signal);
  assert.equal((await read()).status, 'expired');
  assert.equal((await read()).status, 'uninvited');
  for (let i = 0; i < 4; i++) await assert.rejects(read());
});

test('session revocation stops private writes and API requests, account switch destroys the document', async t => {
  const { auth, emit } = stubAuth();
  const states: AccessState[] = [];
  const reload = t.mock.fn();
  let status = 'active';
  const deferred = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/access') return response(status);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer alice-token');
    started.resolve();
    return deferred.promise;
  });
  const watcher = watchAccess(auth, config, s => states.push(s), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'active');
  assert.match(accountStorageKey('draft'), /alice/);
  const request = eagleFetch('/api/chart-history');
  await started.promise;
  await watcher.retry();
  deferred.resolve(new Response('ok'));
  assert.equal(await (await request).text(), 'ok');
  status = 'suspended';
  window.dispatchEvent(new window.Event('focus'));
  await flush();
  assert.equal(states.at(-1), 'suspended');
  assert.throws(() => accountStorageKey('draft'));
  await assert.rejects(eagleFetch('/api/chart-history'));
  emit(bob);
  await flush();
  assert.equal(reload.mock.callCount(), 1);
  assert.throws(() => accountStorageKey('draft'));
});

test('permission changes are delivered even when the approved account stays the same', async t => {
  const { auth, emit } = stubAuth();
  const roles: string[] = [];
  let role = 'owner';
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    account: { id: 'alice', status: 'active', expiresAt: null, role },
  }));
  const watcher = watchAccess(auth, config, (state, actor) => {
    if (state === 'active') roles.push(actor!.role);
  });
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  role = 'member';
  await watcher.retry();
  assert.deepEqual(roles, ['owner', 'member']);
});

test('expired access and a stale active reply after logout cannot reopen the terminal', async t => {
  const { auth, emit } = stubAuth();
  const states: AccessState[] = [];
  const reload = t.mock.fn();
  const deferred = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  let expired = true;
  t.mock.method(globalThis, 'fetch', async () => {
    if (expired) return response('active', 'alice', '2000-01-01T00:00:00Z');
    started.resolve();
    return deferred.promise;
  });
  const watcher = watchAccess(auth, config, s => states.push(s), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'expired');
  expired = false;
  emit(alice);
  await started.promise;
  await watcher.signOut();
  deferred.resolve(response('active'));
  await flush();
  assert.equal(reload.mock.callCount(), 1);
  assert.equal(states.includes('active'), false);
  assert.throws(() => accountStorageKey('draft'));
});

test('login uses password sign-in only and a pending account cannot mount App', async t => {
  const { auth, emit } = stubAuth();
  const signIn = t.mock.fn(async () => { emit(alice); return { error: null }; });
  Object.assign(auth, { signInWithPassword: signIn });
  t.mock.method(globalThis, 'fetch', async () => response('pending'));
  const { container } = await render(<TerminalAccess auth={auth} config={config} isolated={() => { throw Error('unexpected'); }} />);
  const form = container.querySelector('form')!;
  form.querySelector<HTMLInputElement>('[name=identifier]')!.value = 'alice@example.com';
  form.querySelector('input[type=password]')!.value = 'pass';
  await dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.deepEqual(signIn.mock.calls[0].arguments[0], { email: 'alice@example.com', password: 'pass' });
  assert.match(container.textContent, /waiting for approval/);
  assert.equal(container.querySelector('.site-header'), null);
  await act(async () => emit(null));
  assert.ok(container.querySelector('form'));
});

test('Team requests require an active session and discard responses after a session change', async t => {
  const { auth, emit, setShared } = stubAuth();
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const reload = t.mock.fn();
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/access') return response('active');
    assert.equal(url, project + '/rest/v1/rpc/eagle_team_profile');
    assert.equal(init.mode, 'cors');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer alice-token');
    assert.equal(new Headers(init.headers).get('apikey'), key);
    calls.push(url);
    started.resolve();
    return reply.promise;
  });
  const watcher = watchAccess(auth, config, () => {}, reload);
  t.after(() => watcher.close());
  await assert.rejects(getAccountProfile());
  emit(alice);
  await flush();
  for (const path of ['https://elsewhere.invalid', 'eagle_team_profile/../../../', 'eagle_team_profile?x', 'eagle_team_profile#x', 'eagle_team_other']) {
    await assert.rejects(eagleTeamFetch(path), /Invalid Eagle Team/);
  }
  const pending = getAccountProfile();
  await started.promise;
  setShared(bob);
  await assert.rejects(getAccountProfile(), /session changed/);
  reply.resolve(Response.json({ id: 'alice', username: 'Alice' }));
  await assert.rejects(pending, /session changed/);
  assert.equal(reload.mock.callCount(), 1);
  assert.equal(calls.length, 1);
});

test('an active user must choose a Team username before opening the workspace', async t => {
  await import('../App.tsx');
  const { auth, emit } = stubAuth();
  const handles: string[] = [];
  let firstProfile = true;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/access') return response('active');
    if (url === project + '/rest/v1/rpc/eagle_team_profile') {
      if (!firstProfile) return Response.json(null);
      firstProfile = false;
      return Response.json({ id: 'bob', username: 'AnotherAccount' });
    }
    assert.equal(url, project + '/rest/v1/rpc/eagle_team_set_username');
    const handle = JSON.parse(String(init.body)).value;
    handles.push(handle);
    if (handles.length === 1) return Response.json({ code: '23505' }, { status: 409 });
    return Response.json({ id: 'alice', username: handle });
  });
  const { container } = await render(<TerminalAccess auth={auth} config={config} isolated={() => auth} />);
  await act(async () => { emit(alice); await flush(); });
  assert.match(container.textContent!, /Could not load your profile/);
  assert.doesNotMatch(container.textContent!, /AnotherAccount/);
  assert.equal(container.querySelector('.workspace'), null);
  await click(container.querySelector('button')!);
  assert.equal(container.querySelector('.workspace'), null);
  const input = container.querySelector<HTMLInputElement>('[name=username]')!;
  for (const handle of ['@Taken', '@Alice']) {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, handle);
    await dispatch(input, new window.Event('input', { bubbles: true }));
    await dispatch(input.form!, new window.Event('submit', { bubbles: true, cancelable: true }));
    if (handle === '@Taken') assert.match(container.textContent!, /already taken/);
  }
  assert.deepEqual(handles, ['Taken', 'Alice']);
  assert.ok(container.querySelector('.workspace'));
});

test('a stale sign-in notification cannot select storage for the wrong account', async t => {
  const { auth, setShared, announce } = stubAuth();
  const tokens: string[] = [];
  const opened: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get('authorization')!;
    tokens.push(token);
    return response('active', token === 'Bearer bob-token' ? 'bob' : 'alice');
  });
  const watcher = watchAccess(auth, config, (state, actor) => {
    if (state === 'active') opened.push(actor!.id);
  });
  t.after(() => watcher.close());
  setShared(alice);
  announce(bob);
  await flush();
  assert.deepEqual(tokens, ['Bearer alice-token']);
  assert.deepEqual(opened, ['alice']);
  assert.match(accountStorageKey('draft'), /alice/);
});

test('a silent account switch while loading App and a rotated token both require a fresh decision', async t => {
  const { auth, emit, setShared } = stubAuth();
  const preparing = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  const tokens: string[] = [];
  const opened: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get('authorization')!;
    tokens.push(token);
    if (token === 'Bearer bob-token') return response('active', 'bob');
    if (token === 'Bearer alice-token') {
      setShared({ ...alice, access_token: 'fresh' });
      return response('suspended');
    }
    return response('active');
  });
  const watcher = watchAccess(auth, config, (state, actor) => {
    if (state === 'active') opened.push(actor!.id);
  }, undefined, () => { preparing.resolve(); return ready.promise; });
  t.after(() => watcher.close());
  emit(bob);
  await preparing.promise;
  assert.throws(() => accountStorageKey('draft'));
  setShared(alice);
  ready.resolve();
  await flush();
  assert.deepEqual(tokens, ['Bearer bob-token', 'Bearer alice-token', 'Bearer fresh']);
  assert.deepEqual(opened, ['alice']);
  assert.match(accountStorageKey('draft'), /alice/);
});

test('a late uninvited response cannot register an account after a silent account switch', async t => {
  const { auth, emit, setShared } = stubAuth();
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls.push(init.method ?? 'GET');
    if (calls.length === 1) {
      setShared(alice);
      return response('uninvited', 'bob');
    }
    return response('active');
  });
  const watcher = watchAccess(auth, config, () => {});
  t.after(() => watcher.close());
  emit(bob);
  await flush();
  assert.deepEqual(calls, ['GET', 'GET']);
  assert.match(accountStorageKey('draft'), /alice/);
});

test('returning to the same session shares a silent check with focus and Supabase SIGNED_IN, then applies revocation', async t => {
  const { auth, emit, announce } = stubAuth();
  const pending = Promise.withResolvers<Response>();
  const calls = t.mock.method(globalThis, 'fetch', async () => response('active'));
  const states: AccessState[] = [];
  const watcher = watchAccess(auth, config, state => states.push(state));
  t.after(() => { watcher.close(); localStorage.removeItem(authStorageKey(project)); });
  localStorage.setItem(authStorageKey(project), JSON.stringify(alice));
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'active');
  calls.mock.mockImplementation(() => pending.promise);
  states.length = 0;
  document.dispatchEvent(new window.Event('visibilitychange'));
  window.dispatchEvent(new window.Event('focus'));
  await flush();
  announce(alice);
  await flush();
  assert.deepEqual(states, []);
  assert.equal(calls.mock.callCount(), 2);
  assert.match(accountStorageKey('draft'), /alice/);
  pending.resolve(response('revoked'));
  await flush();
  assert.deepEqual(states, ['revoked']);
  assert.throws(() => accountStorageKey('draft'));
  await assert.rejects(eagleFetch('/api/chart-history'));
});

test('a token renewal keeps the workspace and in-flight requests alive until the new token is checked', async t => {
  const { auth, emit, announce, setShared } = stubAuth();
  const key = authStorageKey(project);
  const token = (session_id: string, version: number) => ({
    ...alice,
    access_token: 'header.' + Buffer.from(JSON.stringify({ session_id, sub: alice.user.id, version })).toString('base64url') + '.signature',
  });
  const first = token('original', 1);
  const renewed = token('original', 2);
  const decision = Promise.withResolvers<Response>();
  const history = Promise.withResolvers<Response>();
  const states: AccessState[] = [];
  const checks: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/chart-history') return history.promise;
    checks.push(new Headers(init.headers).get('authorization')!);
    return checks.length === 1 ? response('active') : decision.promise;
  });
  const watcher = watchAccess(auth, config, state => states.push(state));
  t.after(() => { watcher.close(); localStorage.removeItem(key); });
  localStorage.setItem(key, JSON.stringify(first));
  emit(first);
  await flush();
  const generation = storageGeneration();
  const request = eagleFetch('/api/chart-history');
  await flush();
  setShared(renewed);
  localStorage.setItem(key, JSON.stringify(renewed));
  window.dispatchEvent(new window.StorageEvent('storage', { key, newValue: JSON.stringify(renewed) }));
  announce(renewed, 'TOKEN_REFRESHED');
  document.dispatchEvent(new window.Event('visibilitychange'));
  await flush();
  assert.deepEqual(states, ['checking', 'active']);
  assert.deepEqual(checks, [first, renewed].map(s => 'Bearer ' + s.access_token));
  assert.match(accountStorageKey('draft'), /alice/);
  history.resolve(Response.json([]));
  assert.equal((await request).ok, true);
  decision.resolve(response('active'));
  await flush();
  assert.equal(storageGeneration(), generation);
  assert.deepEqual(states, ['checking', 'active']);

  const replacement = token('different', 3);
  localStorage.setItem(key, JSON.stringify(replacement));
  setShared(replacement);
  announce(replacement, 'TOKEN_REFRESHED');
  assert.equal(states.at(-1), 'checking');
  assert.throws(() => accountStorageKey('draft'));
});

test('visibility locks synchronously when the stored session changed, disappeared or cannot be read', async t => {
  const { auth, emit, setShared } = stubAuth();
  const states: AccessState[] = [];
  const reload = t.mock.fn();
  t.mock.method(globalThis, 'fetch', async () => response('active'));
  const watcher = watchAccess(auth, config, state => states.push(state), reload);
  t.after(() => { watcher.close(); localStorage.removeItem(authStorageKey(project)); });
  emit(alice);
  await flush();
  for (const value of [null, '{', JSON.stringify({ ...alice, access_token: 'new' })]) {
    if (value === null) localStorage.removeItem(authStorageKey(project));
    else localStorage.setItem(authStorageKey(project), value);
    assert.equal(states.at(-1), 'active');
    document.dispatchEvent(new window.Event('visibilitychange'));
    assert.equal(states.at(-1), 'checking');
    assert.throws(() => accountStorageKey('draft'));
    await flush();
  }
  localStorage.setItem(authStorageKey(project), JSON.stringify(bob));
  setShared(bob);
  document.dispatchEvent(new window.Event('visibilitychange'));
  assert.equal(states.at(-1), 'checking');
  await flush();
  assert.equal(reload.mock.callCount(), 1);
  assert.throws(() => accountStorageKey('draft'));
});

for (const limit of ['account', 'token']) {
  test('tab return blocks an expired ' + limit + ' even if the background timer has not fired', async t => {
    const now = Date.now();
    const end = now + 60_000;
    const session = limit === 'token' ? { ...alice, expires_at: Math.floor(end / 1000) } : alice;
    const { auth, emit } = stubAuth();
    const states: AccessState[] = [];
    t.mock.method(globalThis, 'fetch', async () => Date.now() >= end
      ? new Response(null, { status: 401 })
      : response('active', 'alice', limit === 'account' ? new Date(end).toISOString() : null));
    const watcher = watchAccess(auth, config, state => states.push(state));
    t.after(() => { watcher.close(); localStorage.removeItem(authStorageKey(project)); });
    localStorage.setItem(authStorageKey(project), JSON.stringify(session));
    emit(session);
    await flush();
    assert.equal(states.at(-1), 'active');
    t.mock.method(Date, 'now', () => end);
    document.dispatchEvent(new window.Event('visibilitychange'));
    assert.equal(states.at(-1), 'checking');
    assert.throws(() => accountStorageKey('draft'));
    await flush();
    assert.equal(states.at(-1), 'expired');
  });
}

test('storage changes and history restoration close the gate before rechecking the shared identity', async t => {
  const { auth, emit, setShared } = stubAuth();
  const reload = t.mock.fn();
  const states: AccessState[] = [];
  t.mock.method(globalThis, 'fetch', async () => response('active'));
  const watcher = watchAccess(auth, config, state => states.push(state), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  const generation = storageGeneration();
  window.dispatchEvent(new window.StorageEvent('storage', { key: authStorageKey(project) }));
  assert.throws(() => accountStorageKey('draft'));
  await assert.rejects(eagleFetch('/api/chart-history'));
  await flush();
  assert.equal(states.at(-1), 'active');
  assert.equal(storageGeneration(), generation);
  window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
  assert.throws(() => accountStorageKey('draft'));
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'checking');
  setShared(bob);
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  await flush();
  assert.equal(reload.mock.callCount(), 1);
  assert.equal(states.at(-1), 'checking');
  assert.throws(() => accountStorageKey('draft'));
  assert.notEqual(storageGeneration(), generation);
});

test('a verification timeout during App loading or the final session read cannot open the terminal', async t => {
  const { auth, emit } = stubAuth();
  const states: AccessState[] = [];
  let deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  t.mock.method(globalThis, 'fetch', async () => response('active'));
  let slowImport = true;
  const watcher = watchAccess(auth, config, state => states.push(state), undefined, async () => {
    if (slowImport) deadline.abort();
  });
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'error');
  slowImport = false;
  deadline = new AbortController();
  let reads = 0;
  t.mock.method(auth, 'getSession', async () => {
    if (++reads === 2) deadline.abort();
    return { data: { session: alice }, error: null };
  });
  await watcher.retry();
  assert.equal(reads, 2);
  assert.equal(states.at(-1), 'error');
  assert.equal(states.includes('active'), false);
  assert.throws(() => accountStorageKey('draft'));
});

test('a failed remote sign-out after local removal stays locked and warns before leaving', async t => {
  const { auth, emit } = stubAuth();
  t.mock.method(auth, 'signOut', async () => { emit(null); return { error: Error('Offline') }; });
  t.mock.method(globalThis, 'fetch', async () => response('pending'));
  const { container } = await render(<TerminalAccess auth={auth} config={config} isolated={() => auth} />);
  await act(async () => emit(alice));
  await click(container.querySelector('button')!);
  assert.match(container.querySelector('[role=alert]')!.textContent!, /Signed out on this device.*could not confirm/);
  assert.equal(container.querySelector('a')!.getAttribute('href'), '/');
  await dispatch(window, new window.Event('focus'));
  assert.equal(container.querySelector('form'), null);
  assert.throws(() => accountStorageKey('draft'));
  await assert.rejects(eagleFetch('/api/chart-history'));
});

test('an unconfirmed local logout allows only an explicit sign-out retry', async t => {
  const { auth, emit } = stubAuth();
  const reload = t.mock.fn();
  const states: AccessState[] = [];
  t.mock.method(globalThis, 'fetch', async () => response('active'));
  const signOut = t.mock.method(auth, 'signOut', async () => { throw Error('Storage unavailable'); });
  const watcher = watchAccess(auth, config, state => states.push(state), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  await watcher.signOut();
  await watcher.retry();
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'signOutFailed');
  assert.equal(reload.mock.callCount(), 0);
  assert.throws(() => accountStorageKey('draft'));
  signOut.mock.restore();
  await watcher.signOut();
  assert.equal(reload.mock.callCount(), 1);
});

for (const status of ['pending', 'active']) test('late sign-out cannot remove a replacement session after ' + status, async t => {
  const { auth, emit, setShared } = stubAuth();
  const reload = t.mock.fn();
  const signOut = t.mock.method(auth, 'signOut');
  t.mock.method(globalThis, 'fetch', async () => response(status));
  const watcher = watchAccess(auth, config, () => {}, reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  setShared(bob);
  await watcher.signOut();
  assert.equal(signOut.mock.callCount(), 0);
  assert.equal(reload.mock.callCount(), 1);
  assert.throws(() => accountStorageKey('draft'));
});

test('a pending user cannot sign out a replacement account still awaiting an IAM decision', async t => {
  const { auth, emit } = stubAuth();
  const reload = t.mock.fn();
  const signOut = t.mock.method(auth, 'signOut');
  const verification = Promise.withResolvers<Response>();
  const states: AccessState[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) =>
    new Headers(init.headers).get('authorization') === 'Bearer bob-token' ? verification.promise : response('pending'));
  const watcher = watchAccess(auth, config, state => states.push(state), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  emit(bob);
  await flush();
  assert.equal(states.at(-1), 'pending');
  await watcher.signOut();
  verification.resolve(response('active', 'bob'));
  await flush();
  assert.equal(signOut.mock.callCount(), 0);
  assert.equal(reload.mock.callCount(), 1);
  assert.equal(states.includes('active'), false);
  assert.throws(() => accountStorageKey('draft'));
});

for (const cause of ['failed read', 'stale read']) test('sign-out preserves a replacement session during a ' + cause, async t => {
  const { auth, emit, setShared } = stubAuth();
  const reload = t.mock.fn();
  const signOut = t.mock.method(auth, 'signOut');
  t.mock.method(globalThis, 'fetch', async () => response('active'));
  const watcher = watchAccess(auth, config, () => {}, reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  t.mock.method(auth, 'getSession', async () => {
    if (cause === 'failed read') {
      setShared(bob);
      throw Error('Storage unavailable');
    }
    emit(bob);
    return { data: { session: alice }, error: null };
  }, { times: 1 });
  await watcher.signOut();
  assert.equal(signOut.mock.callCount(), 0);
  assert.equal((await auth.getSession()).data.session, bob);
  assert.equal(reload.mock.callCount(), 1);
  assert.throws(() => accountStorageKey('draft'));
});

test('sign-out waits for an explicit retry when the shared identity cannot be read', async t => {
  const { auth, emit } = stubAuth();
  const reload = t.mock.fn();
  const signOut = t.mock.method(auth, 'signOut');
  const states: AccessState[] = [];
  t.mock.method(globalThis, 'fetch', async () => response('pending'));
  const watcher = watchAccess(auth, config, state => states.push(state), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  const failed = t.mock.method(auth, 'getSession', async () => { throw Error('Storage unavailable'); });
  await watcher.signOut();
  assert.equal(states.at(-1), 'signOutFailed');
  assert.equal(signOut.mock.callCount(), 0);
  assert.equal(reload.mock.callCount(), 0);
  assert.throws(() => accountStorageKey('draft'));
  failed.mock.restore();
  await watcher.signOut();
  assert.equal(signOut.mock.callCount(), 1);
  assert.equal(reload.mock.callCount(), 1);
});

test('a profile draft is hidden and blocked during an outage, then restored for the verified owner', async t => {
  await import('../App.tsx');
  const { auth, emit } = stubAuth();
  let status = 'active';
  t.mock.method(globalThis, 'fetch', async (url: string) => url === project + '/rest/v1/rpc/eagle_team_profile'
    ? Response.json({ id: 'alice', username: 'Alice' })
    : status !== 'offline' ? Response.json({
      account: { id: 'alice', status, expiresAt: null, role: 'member' },
      profile: { id: 'profile', displayName: 'Original', country: 'PT', rev: 1 },
      sync: { generation: 'first-generation' },
    }) : new Response(null, { status: 503 }));
  setAccountStorageScope(project, 'alice');
  accountLocal.setItem('eagle.workspace.v1', JSON.stringify({ ...initialWorkspace(), settingsSection: 'profile' }));
  t.after(() => localStorage.clear());
  const { container } = await render(<TerminalAccess auth={auth} config={config} isolated={() => auth} />);
  await act(async () => { emit(alice); await flush(); });
  await click(byLabel('Edit Name'));
  const input = byLabel('Name') as HTMLInputElement;
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'Unsaved name');
  await dispatch(input, new window.Event('input', { bubbles: true }));
  const generation = storageGeneration();
  status = 'offline';
  await dispatch(window, new window.Event('focus'));
  assert.match(container.querySelector('.eagle-access')!.textContent!, /Could not verify access/);
  assert.equal(container.querySelector<HTMLElement>('.workspace')!.style.display, 'none');
  assert.throws(() => accountLocal.setItem('draft', 'unverified'));
  await assert.rejects(eagleFetch('/api/chart-history'));
  status = 'active';
  await click(container.querySelector('.eagle-access .account-primary')!);
  assert.equal(container.querySelector('.eagle-access'), null);
  assert.equal(storageGeneration(), generation);
  assert.equal(byLabel('Name'), input);
  assert.equal(input.value, 'Unsaved name');
  assert.equal(accountLocal.getItem('draft'), null);
  status = 'suspended';
  await dispatch(window, new window.Event('focus'));
  assert.equal(input.isConnected, false);
  assert.match(container.textContent!, /access has been suspended/);
  assert.notEqual(storageGeneration(), generation);
});

async function openNotesWindow(t: TestContext, decide: () => Promise<Response>) {
  await import('../App.tsx');
  const { auth, emit } = stubAuth();
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === project + '/rest/v1/rpc/eagle_team_profile') return Response.json({ id: 'alice', username: 'Alice' });
    assert.equal(url, '/api/access');
    return decide();
  });
  const popup = Object.assign(new window.EventTarget(), {
    document: document.implementation.createHTMLDocument(), opener: window,
    close: t.mock.fn(() => popup.dispatchEvent(new window.Event('pagehide'))),
  });
  t.mock.method(window, 'open', () => popup);
  setAccountStorageScope(project, 'alice');
  const state = initialWorkspace();
  const dashboard = { id: 'private', name: 'Private', bookmarked: false, panels: [{ id: 'notes', kind: 'notes', x: 0, y: 0, w: 8, h: 8 }] };
  accountLocal.setItem('eagle.workspace.v1', JSON.stringify({
    ...state, looseDashboards: [...state.looseDashboards, dashboard], activeDashboardId: dashboard.id,
  }));
  t.after(() => localStorage.clear());
  const { container } = await render(<TerminalAccess auth={auth} config={config} isolated={() => auth} />);
  await act(async () => { emit(alice); await flush(); });
  const action = (menu: string, label: string) => [...byLabel(menu).querySelectorAll('button')].find(item => item.textContent?.trim() === label)!;
  await click(byLabel('Options for Notes'));
  await click(action('Actions for Notes', 'Pop up'));
  await click(action('Pop up Notes', 'Open in separate window'));
  assert.ok(byLabel('Notes', popup.document));
  assert.equal(container.querySelector('[aria-label="Notes"]'), null);
  return { popup, container };
}

test('a normal tab return keeps the dashboard and detached Notes visible during a slow access check', async t => {
  const verification = Promise.withResolvers<Response>();
  let rechecking = false;
  const decide = t.mock.fn(async () => rechecking ? verification.promise : response('active'));
  const { popup, container } = await openNotesWindow(t, decide);
  localStorage.setItem(authStorageKey(project), JSON.stringify(alice));
  const notes = byLabel('Notes', popup.document);
  const before = decide.mock.callCount();
  rechecking = true;
  await dispatch(document, new window.Event('visibilitychange'));
  assert.equal(decide.mock.callCount(), before + 1);
  assert.ok(!container.querySelector('.eagle-loading'));
  assert.notEqual(container.querySelector<HTMLElement>('.workspace')!.style.display, 'none');
  assert.equal(popup.close.mock.callCount(), 0);
  await act(async () => verification.resolve(response('active')));
  assert.ok(byLabel('Notes', popup.document) === notes);
});

test('an unconfirmed session closes detached panels and restores them on the verified dashboard', async t => {
  const verification = Promise.withResolvers<Response>();
  let rechecking = false;
  const { popup } = await openNotesWindow(t, async () => rechecking ? verification.promise : response('active'));

  rechecking = true;
  await dispatch(document, new window.Event('visibilitychange'));
  assert.equal(popup.close.mock.callCount(), 1);
  assert.throws(() => accountStorageKey('draft'));
  await act(async () => verification.resolve(response('active')));
  assert.ok(byLabel('Notes', byLabel('Panels for Private')));
  assert.equal(popup.document.querySelector('[aria-label="Notes"]'), null);
});

test('a visible Notes window keeps checking IAM while the opener is hidden and closes on suspension', async t => {
  let tick: (() => void) | undefined;
  const setInterval = window.setInterval.bind(window);
  t.mock.method(window, 'setInterval', (callback: TimerHandler, delay: number, ...args: unknown[]) => {
    if (delay === 60_000 && !tick && typeof callback === 'function') {
      tick = () => callback();
      return 0;
    }
    return setInterval(callback, delay, ...args);
  });
  let status = 'active';
  const decide = t.mock.fn(async () => response(status));
  const { popup, container } = await openNotesWindow(t, decide);
  assert.ok(tick);
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  t.after(() => Reflect.deleteProperty(document, 'hidden'));
  let minimized = true;
  Object.defineProperty(popup.document, 'hidden', { get: () => minimized });
  await dispatch(document, new window.Event('visibilitychange'));
  const before = decide.mock.callCount();
  await act(async () => tick!());
  assert.equal(decide.mock.callCount(), before);

  minimized = false;
  await dispatch(popup.document, new window.Event('visibilitychange'));
  await dispatch(popup, new window.Event('focus'));
  assert.equal(decide.mock.callCount(), before + 2);
  assert.equal(popup.close.mock.callCount(), 0);
  assert.ok(byLabel('Notes', popup.document));
  status = 'suspended';
  await act(async () => tick!());
  assert.equal(decide.mock.callCount(), before + 3);
  assert.equal(popup.close.mock.callCount(), 1);
  assert.match(container.textContent!, /access has been suspended/);
  assert.throws(() => accountStorageKey('draft'));
  await assert.rejects(eagleFetch('/api/chart-history'));
  await dispatch(popup, new window.Event('focus'));
  await act(async () => tick!());
  assert.equal(decide.mock.callCount(), before + 3);
});
