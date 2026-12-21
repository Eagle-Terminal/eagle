import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { byLabel, cleanup, click, dispatch, render } from '../test/render.mjs';
import { ProfileSettings } from './AccountSettings.tsx';
import { setAccessTokenProvider } from './eagleFetch.ts';

const initial = {
  account: { status: 'active' },
  profile: { id: 'my-profile', displayName: 'Server name', country: 'PT', rev: 5 },
  sync: { generation: 'first-generation' },
};
const local = { name: 'Local name', country: 'Portugal', username: 'Username', email: 'local@example.invalid',
  phone: 'local', photo: 'data:image/jpeg;base64,QQ==' };
const button = (text: string) => {
  const found = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text);
  assert.ok(found);
  return found;
};
async function edit(label: string, value: string) {
  await click(byLabel('Edit ' + label));
  const input = byLabel(label) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  await dispatch(input, new window.Event('input', { bubbles: true }));
}

afterEach(async () => {
  await cleanup();
  setAccessTokenProvider(null);
});

test('standalone details keep free-form country editing and never call the account API', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected request'); });
  const apply = t.mock.fn(async () => true);
  await render(<ProfileSettings profile={local} apply={apply} />);
  await edit('Country', 'Brazil');
  await click(button('Save'));
  assert.deepEqual(apply.mock.calls[0].arguments[0], { type: 'update-profile', changes: { country: 'Brazil' } });
  assert.equal(network.mock.callCount(), 0);
});

test('account settings read from the API, use profile revisions, and keep photos and contact details local', async t => {
  setAccessTokenProvider(async () => 'current-session');
  const network = t.mock.method(globalThis, 'fetch', async (_url, init) => init.method === 'POST'
    ? Response.json({ id: initial.profile.id, rev: JSON.parse(init.body).expectedRev + 1 })
    : Response.json(initial));
  const apply = t.mock.fn(async () => true);
  const { container } = await render(<ProfileSettings profile={local} apply={apply} />);
  assert.match(container.textContent!, /Server name/);
  assert.doesNotMatch(container.textContent!, /Local name|Portugal/);
  await edit('Name', 'New name');
  await click(button('Save'));
  assert.match(container.textContent!, /New name/);
  await edit('Country', 'br');
  await click(button('Save'));
  await edit('Country', '');
  await click(button('Save'));
  assert.equal(apply.mock.callCount(), 0);
  await click(button('Remove photo'));
  assert.deepEqual(apply.mock.calls[0].arguments[0], { type: 'update-profile', changes: { photo: undefined } });
  assert.equal(network.mock.callCount(), 4);
  for (const { arguments: [path, init] } of network.mock.calls) {
    assert.equal(path, '/api/access');
    assert.equal(init.headers.get('Authorization'), 'Bearer current-session');
  }
  const commands = network.mock.calls.slice(1).map(call => JSON.parse(call.arguments[1].body));
  assert.equal(new Set(commands.map(c => c.commandId)).size, 3);
  assert.deepEqual(commands.map(({ commandId, ...body }) => body), [
    { action: 'updateProfile', displayName: 'New name', expectedRev: 5, generation: 'first-generation' },
    { action: 'updateProfile', displayName: 'New name', country: 'BR', expectedRev: 6, generation: 'first-generation' },
    { action: 'updateProfile', displayName: 'New name', country: null, expectedRev: 7, generation: 'first-generation' },
  ]);
});

test('a conflict keeps the draft, refreshes the remote value and requires explicit confirmation', async t => {
  setAccessTokenProvider(async () => 'current-session');
  const changed = { ...initial, profile: { ...initial.profile, displayName: 'Other device', rev: 8 },
    sync: { generation: 'after-restore' } };
  const responses = [Response.json(initial), new Response(null, { status: 409 }), Response.json(changed),
    Response.json({ id: initial.profile.id, rev: 9 })];
  const network = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  const { container } = await render(<ProfileSettings profile={local} apply={async () => false} />);
  await edit('Country', 'ES');
  await click(button('Save'));
  assert.equal(network.mock.callCount(), 3);
  assert.match(container.textContent!, /Other device/);
  assert.match(container.textContent!, /changed elsewhere/);
  assert.equal((byLabel('Country') as HTMLInputElement).value, 'ES');
  await click(button('Save my edit'));
  assert.doesNotMatch(container.textContent!, /changed elsewhere/);
  const command = JSON.parse(network.mock.calls[3].arguments[1].body);
  assert.equal(command.expectedRev, 8);
  assert.equal(command.displayName, 'Other device');
  assert.equal(command.generation, 'after-restore');
  assert.equal(command.country, 'ES');
  assert.notEqual(command.commandId, JSON.parse(network.mock.calls[1].arguments[1].body).commandId);
});

test('a missing generation fails closed and retrying an unconfirmed save reuses the same command', async t => {
  setAccessTokenProvider(async () => 'current-session');
  const responses = [Response.json({ ...initial, sync: null }), Response.json(initial), new Response(null, { status: 503 }),
    Response.json({ id: initial.profile.id, rev: 6 })];
  const network = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  const apply = t.mock.fn(async () => true);
  const { container } = await render(<ProfileSettings profile={local} apply={apply} />);
  assert.equal((byLabel('Edit Name') as HTMLButtonElement).disabled, true);
  assert.doesNotMatch(container.textContent!, /Local name|Portugal/);
  await click(button('Retry'));
  await edit('Name', 'New value');
  await click(button('Save'));
  assert.match(container.textContent!, /could not be saved/);
  await click(button('Save'));
  assert.equal(network.mock.calls[2].arguments[1].body, network.mock.calls[3].arguments[1].body);
  assert.equal(apply.mock.callCount(), 0);
  assert.doesNotMatch(container.textContent!, /could not be saved/);
});
