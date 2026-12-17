import { byLabel, click, cleanup, render } from '../test/render.mjs';
import { test } from 'node:test';
import { act } from 'react';
import assert from 'node:assert/strict';
import { PrivateSettings, PrivateWorkspace } from './PrivateWorkspace.tsx';
import { initialWorkspace, parseWorkspace } from './workspace.ts';
import { mergeRemoteEvents, useWorkspace } from './useWorkspace.ts';

const rule = { symbol: 'AAPL', price: 99, direction: 'above' as const, id: 'entry', duration: 'once' as const };
const event = { seq: 1, rule, ruleId: rule.id, complete: true, trigger: { id: 'e1', symbol: 'AAPL',
  direction: 'above' as const, price: 100, target: 99, at: 123000, popUp: false } };
test('remote delivery is idempotent and a past event never disables an edited alert', () => {
  const local = { ...initialWorkspace(), assetAlerts: [rule] };
  const received = mergeRemoteEvents(local, [event, event]);
  assert.equal(received.assetAlertTriggers?.length, 1);
  assert.equal(received.assetAlerts?.[0].completed, true);
  assert.equal(mergeRemoteEvents(received, [event]), received);
  const changed = { ...local, assetAlerts: [{ ...rule, price: 102 }] };
  assert.equal(mergeRemoteEvents(changed, [event]).assetAlerts?.[0].completed, undefined);
});
test('private controls require opt-in and restore the Journal with local rollback and a memory-only key', async t => {
  localStorage.clear(); window.sessionStorage.clear();
  t.after(async () => { await cleanup(); localStorage.clear(); window.sessionStorage.clear(); });
  const key = 'k'.repeat(48);
  const current = { ...initialWorkspace(), profile: { name: 'Local' } };
  const remote = { ...initialWorkspace(), profile: { name: 'Server' }, assetAlerts: [rule], journalTrades: [
    { id: 'trade-1', ticker: 'AAPL', side: 'long', entryDate: '2026-03-04', entryPrice: 100, shares: 10, stop: 95, fees: 2 },
  ] };
  const storage = 'eagle.workspace.v1';
  localStorage.setItem(storage, JSON.stringify(current));
  const requests: string[] = [];
  t.mock.method(window, 'confirm', () => true);
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url);
    assert.equal(new Headers(init.headers).get('X-Eagle-Private'), key);
    if (url.includes('after=')) return Response.json({ events: [event] });
    if (init.method === 'POST') {
      const payload = JSON.parse(String(init.body));
      assert.equal(payload.rev, 4);
      assert.equal(payload.workspace.profile.name, 'Server');
      assert.equal(payload.workspace.assetAlerts[0].completed, true);
      assert.ok(!String(init.body).includes(key));
      return Response.json({ rev: 5, saved: 1, monitoring: 0, unsupported: 0 });
    }
    return Response.json({ rev: 4, saved: 1, workspace: remote });
  });
  let state!: ReturnType<typeof useWorkspace>;
  function Client() {
    state = useWorkspace();
    return <PrivateWorkspace local={state}><PrivateSettings /></PrivateWorkspace>;
  }
  await render(<Client />);
  const button = (label: string) => [...document.querySelectorAll('button')].find(item => item.textContent === label)!;
  assert.equal(requests.length, 0);
  assert.ok(!document.querySelector('input[type="password"]'));
  await click(button('Set up private access'));
  (byLabel('Private key') as HTMLInputElement).value = key;
  await click(button('Connect'));
  assert.equal(state.state.profile?.name, 'Local');
  await click(button('Restore'));
  assert.equal(state.state.profile?.name, 'Server');
  assert.equal(state.state.assetAlertTriggers?.length, 1);
  assert.deepEqual(state.state.journalTrades, remote.journalTrades);
  assert.equal(parseWorkspace(localStorage.getItem(storage)!)?.profile?.name, 'Server');
  await click(button('Save to server'));
  assert.ok(document.body.textContent?.includes('Monitoring 0 alerts'));
  await click(button('Disconnect'));
  await click(button('Recover previous local copy'));
  assert.equal(state.state.profile?.name, 'Local');
  assert.ok(!JSON.stringify(localStorage).includes(key) && !JSON.stringify(window.sessionStorage).includes(key));
  const saved = state.saved;
  localStorage.setItem(storage, JSON.stringify(remote));
  await act(async () => { assert.equal(await state.restore(current, saved), false); });
  assert.equal(parseWorkspace(localStorage.getItem(storage)!)?.profile?.name, 'Server');
});
