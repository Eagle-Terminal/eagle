import { allByLabel, byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DexFlowControls } from './DexFlow.tsx';
import { LargeTransferControls } from './LargeTransfers.tsx';
import { WhaleFlowControls } from './WhaleFlow.tsx';

afterEach(cleanup);

const settings = { token: 'WETH', window: '7D', tier: '1M' };

for (const [name, Controls] of [
  ['DEX flow', DexFlowControls], ['whale flow', WhaleFlowControls], ['large transfers', LargeTransferControls],
] as const) test(name + ' token and window changes keep the other settings', async () => {
  const changes: unknown[] = [];
  await render(<Controls settings={settings} onSettings={(next: unknown) => changes.push(next)} />);
  assert.equal(allByLabel('Token').length, 1);

  const buttons = [...byLabel('Flow window').querySelectorAll('button')];
  const pressed = buttons.filter(button => button.getAttribute('aria-pressed') === 'true');
  assert.deepEqual(pressed.map(button => button.textContent), ['7D']);
  assert.deepEqual(buttons.filter(button => button.hasAttribute('data-on')), pressed);

  const other = buttons.find(button => button.textContent !== '7D')!;
  await click(other);
  const token = byLabel('Token') as HTMLSelectElement;
  const next = [...token.options].find(option => option.value !== 'WETH')!.value;
  token.value = next;
  await dispatch(token, new window.Event('change', { bubbles: true }));

  assert.equal(changes.length, 2);
  const [windowChange, tokenChange] = changes as (typeof settings)[];
  assert.deepEqual(windowChange, { ...settings, window: windowChange.window });
  assert.notEqual(windowChange.window, '7D');
  assert.deepEqual(tokenChange, { ...settings, token: next });
});
