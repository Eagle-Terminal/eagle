import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import { act } from 'react';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import { Builder } from './Builder.tsx';
import { newScript, sessionKey, type Problem } from './scripts.ts';
import type { HostRequest } from './program/panelMessages.ts';

afterEach(async () => {
  await cleanup();
  sessionStorage.removeItem(sessionKey);
});

const code = 'function Panel() { return <button onClick={()=>{throw Error("EVENT_FAIL")}}>Click</button> }';

async function edit(source: string) {
  const box = byLabel('Source code');
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(box, source);
  await dispatch(box, new window.Event('input', { bubbles: true }));
}

async function setup(t: TestContext) {
  const file = newScript('Panel', [], code);
  sessionStorage.setItem(sessionKey, JSON.stringify({ active: file.id, files: [file] }));
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const analysis: ((issues: Problem[]) => void)[] = [];
  let runs = 0;
  // Delay editor checks independently of the preview so races are deterministic.
  class WorkerPort {
    onmessage?: (event: { data: unknown }) => void;
    postMessage(input: HostRequest | { source: string }) {
      if ('source' in input) {
        analysis.push(issues => this.onmessage?.({ data: issues }));
        return;
      }
      if ('code' in input) runs++;
      const result = 'update' in input && 'event' in input.update
        ? { error: 'Linha 1 · EVENT_FAIL' }
        : { tree: { tag: 'button', attrs: { onClick: 0 }, children: ['Click'] }, revision: 1 };
      queueMicrotask(() => this.onmessage?.({ data: { id: input.id, result } }));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: WorkerPort });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'Worker', prior);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { container } = await render(<Builder projects={[]} storageError={false} onSave={async () => {}} />);
  return {
    container,
    open: () => click(byLabel('Open ' + file.name)),
    run: () => click(byLabel('Run')),
    checking: () => (byLabel('Run') as HTMLButtonElement).disabled,
    tick: (ms: number) => act(async () => t.mock.timers.tick(ms)),
    finish: (issues: Problem[] = []) => act(async () => analysis.shift()!(issues)),
    runs: () => runs,
    toggle: async () => {
      if (!document.querySelector('[role=menuitemcheckbox]')) await click(byLabel('Editor options'));
      const auto = [...document.querySelectorAll('button[role=menuitemcheckbox]')].find(item => item.textContent === 'Auto Run');
      assert.ok(auto);
      await click(auto);
    },
  };
}

it('keeps in-flight and displayed diagnostics when My scripts reopens the current tab', async t => {
  const ui = await setup(t);
  await ui.run();
  await ui.open();
  assert.ok(ui.checking());
  await ui.finish([{ line: 1, column: 7, message: 'Unknown identifier' }]);
  assert.match(ui.container.querySelector('.eb-diagnostic')!.textContent!, /Unknown identifier/);
  await ui.open();
  assert.match(ui.container.querySelector('.eb-diagnostic')!.textContent!, /Unknown identifier/);
  assert.equal(ui.runs(), 0);
});

it('cancels a delayed Auto Run on disable and still allows a manual Run', async t => {
  const ui = await setup(t);
  await ui.toggle();
  await ui.tick(500);
  assert.ok(ui.checking());
  await ui.toggle();
  assert.equal(ui.checking(), false);
  await ui.finish();
  await ui.tick(750);
  assert.equal(ui.runs(), 0);
  assert.ok(ui.container.querySelector('.eb-stale'));
  await ui.run();
  await ui.tick(250);
  assert.equal(ui.runs(), 1);
});

it('does not cancel a manual run when switching Auto Run off during analysis', async t => {
  const ui = await setup(t);
  await ui.toggle();
  await ui.run();
  await ui.toggle();
  assert.ok(ui.checking());
  await ui.finish();
  await ui.tick(250);
  assert.equal(ui.runs(), 1);
});

it('restores a preview interaction error on undo, only for the matching draft', async t => {
  const ui = await setup(t);
  await ui.run();
  await ui.finish();
  await ui.tick(250);
  const target = byLabel('Programmable panel').shadowRoot!.querySelector('button')!;
  await edit(code + ' ');
  assert.ok(ui.container.querySelector('.eb-stale'));
  await click(target);
  assert.match(ui.container.querySelector('.eb-preview-host')!.textContent!, /EVENT_FAIL/);
  assert.equal(ui.container.querySelector('.eb-problem'), null);
  await edit(code + '  ');
  assert.equal(ui.container.querySelector('.eb-problem'), null);
  await edit(code);
  assert.match(ui.container.querySelector('.eb-diagnostic')!.textContent!, /Line 1 · EVENT_FAIL/);
  assert.equal(ui.runs(), 1);
  await edit(code + ' ');
  assert.equal(ui.container.querySelector('.eb-problem'), null);
  assert.doesNotMatch(ui.container.querySelector('.eb-preview-host')!.textContent!, /EVENT_FAIL/);
});

it('discards a deferred interaction error when a new revision replaces the preview', async t => {
  const ui = await setup(t);
  await ui.run();
  await ui.finish();
  await ui.tick(250);
  const target = byLabel('Programmable panel').shadowRoot!.querySelector('button')!;
  await edit(code + ' ');
  await click(target);
  assert.match(ui.container.querySelector('.eb-preview-host')!.textContent!, /EVENT_FAIL/);
  await ui.run();
  await ui.finish();
  assert.equal(ui.container.querySelector('.eb-problem'), null);
  await ui.tick(250);
  assert.equal(ui.runs(), 2);
  assert.doesNotMatch(ui.container.querySelector('.eb-preview-host')!.textContent!, /EVENT_FAIL/);
});
