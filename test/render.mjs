// Minimal render and event helpers for component tests under `node --test`.
import './dom.mjs';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const mounted = new Set();

export async function render(element) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const entry = { root, container };
  mounted.add(entry);
  await act(async () => root.render(element));
  return {
    container,
    async unmount() {
      mounted.delete(entry);
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

export async function cleanup() {
  for (const { root, container } of mounted) {
    await act(async () => root.unmount());
    container.remove();
  }
  mounted.clear();
}

export function byLabel(label, scope = document) {
  const element = [...scope.querySelectorAll('[aria-label]')].find(item => item.getAttribute('aria-label') === label);
  if (!element) throw new Error(`No element labelled "${label}"`);
  return element;
}

export const allByLabel = (label, scope = document) =>
  [...scope.querySelectorAll('[aria-label]')].filter(item => item.getAttribute('aria-label') === label);

export const dispatch = (target, event) => act(async () => { target.dispatchEvent(event); });

export const pointer = (target, type, clientX, clientY) =>
  dispatch(target, Object.assign(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 }), { pointerId: 1 }));

export const key = (target, name) => dispatch(target, new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

export const click = target => act(async () => { target.click(); });

/** jsdom has no DataTransfer: a native drag event carrying a small stand-in. */
export function dragEvent(type, transfer, clientX = 0, clientY = 0) {
  return Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { dataTransfer: transfer, clientX, clientY });
}

export function dataTransfer() {
  const data = new Map();
  return {
    dropEffect: 'none',
    effectAllowed: 'all',
    get types() { return [...data.keys()]; },
    setData: (format, value) => data.set(format, value),
    getData: format => data.get(format) ?? '',
  };
}

/** Gives an element the box it would have in a 1080 px wide layout. */
export function setBox(element, width, height) {
  element.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON() {} });
}
