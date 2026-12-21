import { cleanup, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { accountStorageKey } from '../accountStorage.ts';
import { eagleFetch } from '../eagleFetch.ts';
import { accessConfig, takePasswordLink } from './configuration.ts';
import { checkAccess, watchAccess } from './session.ts';
import type { AccessState } from './session.ts';
import { createAccess, TerminalAccess } from './Access.tsx';

const project = 'https://fbslneizynkxartimtdw.supabase.co';
const key = 'sb_publishable_test';
const alice = { user: { id: 'alice' }, access_token: 'alice-token' } as Session;
const bob = { user: { id: 'bob' }, access_token: 'bob-token' } as Session;
const response = (status: string, id = 'alice', expiresAt: string | null = null) =>
  Response.json({ account: { id, status, expiresAt, role: 'member' } });
const flush = () => new Promise(resolve => setImmediate(resolve));

function stubAuth() {
  let session: Session | null = null;
  let listener: (event: string, next: Session | null) => void = () => {};
  const emit = (next: Session | null) => { session = next; listener(next ? 'SIGNED_IN' : 'SIGNED_OUT', session); };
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
  return { emit, auth };
}

afterEach(async () => {
  await cleanup();
  window.history.replaceState(null, '', '/');
});

test('only an unconfigured build uses the local terminal', () => {
  assert.equal(accessConfig(), 'local');
  assert.equal(accessConfig('', ''), 'invalid');
  assert.equal(accessConfig(project), 'invalid');
  assert.equal(accessConfig(undefined, key), 'invalid');
  assert.equal(accessConfig(project + '.example', key), 'invalid');
  assert.equal(accessConfig('https://other.supabase.co', key), 'invalid');
  assert.equal(accessConfig(project, 'sb_secret_forbidden'), 'invalid');
  assert.deepEqual(accessConfig(project + '/', key), { url: project, key });
});

test('password fragment is consumed once and errors or unrelated credentials never authorize access', () => {
  window.history.replaceState(null, '', '/?page=2#type=invite&access_token=t&refresh_token=r');
  assert.deepEqual(takePasswordLink(), { access_token: 't', refresh_token: 'r' });
  assert.equal(window.location.search, '?page=2');
  assert.equal(window.location.hash, '');
  assert.equal(takePasswordLink(), null);
  for (const fragment of ['error_code=otp_expired', 'type=invite&access_token=t', 'type=login&access_token=t&refresh_token=r']) {
    window.history.replaceState(null, '', '/#' + fragment);
    assert.equal(takePasswordLink(), 'invalid');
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
  const Setup = await createAccess({ url: project, key }, { access_token, refresh_token: 'refresh' });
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

test('uninvited user needs server acceptance followed by approval, with no identity in the request body', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/access');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer alice-token');
    calls.push(init.method ?? 'GET');
    if (init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      assert.match(body.commandId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(body, { action: 'acceptInvite', commandId: body.commandId });
      return new Response(null, { status: 204 });
    }
    return response(calls.length === 1 ? 'uninvited' : 'pending');
  });
  assert.equal((await checkAccess(alice, new AbortController().signal)).status, 'pending');
  assert.deepEqual(calls, ['GET', 'POST', 'GET']);
});

test('revoked sessions, missing invitations and malformed account data fail closed', async t => {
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
  const watcher = watchAccess(auth, project, s => states.push(s), reload);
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
  const watcher = watchAccess(auth, project, (state, actor) => {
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
  let expired = true;
  t.mock.method(globalThis, 'fetch', async () => expired ? response('active', 'alice', '2000-01-01T00:00:00Z') : deferred.promise);
  const watcher = watchAccess(auth, project, s => states.push(s), reload);
  t.after(() => watcher.close());
  emit(alice);
  await flush();
  assert.equal(states.at(-1), 'expired');
  expired = false;
  emit(alice);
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
  const { container } = await render(<TerminalAccess auth={auth} project={project} isolated={() => { throw Error('unexpected'); }} />);
  const form = container.querySelector('form')!;
  form.querySelector('input[type=email]')!.value = 'alice@example.com';
  form.querySelector('input[type=password]')!.value = 'pass';
  await dispatch(form, new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.deepEqual(signIn.mock.calls[0].arguments[0], { email: 'alice@example.com', password: 'pass' });
  assert.match(container.textContent, /waiting for approval/);
  assert.equal(container.querySelector('.site-header'), null);
  await act(async () => emit(null));
  assert.ok(container.querySelector('form'));
});
