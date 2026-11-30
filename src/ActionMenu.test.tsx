import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byLabel, render } from '../test/render.mjs';
import { ActionMenu } from './ActionMenu.tsx';

function box(left: number, top: number, width: number, height: number): DOMRect {
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON() {} };
}

test('anchors zoomed menus in viewport coordinates and flips above near the bottom', async t => {
  const anchor = document.createElement('button');
  document.body.append(anchor);
  t.after(() => anchor.remove());
  anchor.getBoundingClientRect = () => box(300, window.innerHeight - 70, 26, 20);

  const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!;
  const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!;
  Object.defineProperties(HTMLElement.prototype, {
    offsetWidth: { ...width, get() { return this.matches('.action-menu') ? 160 : width.get!.call(this); } },
    offsetHeight: { ...height, get() { return this.matches('.action-menu') ? 100 : height.get!.call(this); } },
  });
  t.after(() => Object.defineProperties(HTMLElement.prototype, { offsetWidth: width, offsetHeight: height }));
  const bounds = HTMLElement.prototype.getBoundingClientRect;
  t.mock.method(HTMLElement.prototype, 'getBoundingClientRect', function (this: HTMLElement) {
    return this.matches('.action-menu') ? box(0, 0, 184, 115) : bounds.call(this);
  });

  const ui = await render(<ActionMenu anchor={anchor} alignEnd label="Zoomed menu" onClose={() => {}}><button>Action</button></ActionMenu>);
  t.after(() => ui.unmount());
  const menu = byLabel('Zoomed menu', ui.container) as HTMLElement;
  const scale = 1.15;
  assert.ok(Math.abs(parseFloat(menu.style.left) * scale - (326 - 184)) < 0.01);
  assert.ok(Math.abs(parseFloat(menu.style.top) * scale - (window.innerHeight - 70 - 115)) < 0.01);
});
