// Browser globals for component tests. Import it before React DOM.
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1/', pretendToBeVisual: true });
for (const key of ['window', 'document', 'navigator', 'localStorage', 'Node', 'Element', 'HTMLElement', 'FormData', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  const value = window[key];
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: typeof value === 'function' && /^[a-z]/.test(key) ? value.bind(window) : value });
}
for (const key of Object.getOwnPropertyNames(window)) {
  if (!(key in globalThis)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: window[key] });
}
// Same lock contract as the browser: the callback runs alone and its result resolves the request.
Object.defineProperty(window.navigator, 'locks', { configurable: true, value: { request: async (_name, callback) => callback() } });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
