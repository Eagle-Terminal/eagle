import { createElement, lazy, useState } from 'react';
import type { ComponentProps, ComponentType } from 'react';

const parts = new Set<() => Promise<unknown>>();

/** Shown in place of the part alone: a tab left open across a deployment can no longer fetch the old files. */
function Unavailable() {
  return <p className="grid-panel-placeholder" role="alert">Could not load this part of Eagle. Reload the page.</p>;
}

/** A component outside the first download. Show it under a Suspense boundary. */
export function lazyPart<Module, Name extends keyof Module>(load: () => Promise<Module>, name: Name) {
  type Part = Module[Name] extends ComponentType<infer Props> ? ComponentType<Props> : never;
  let ready: Part | undefined;
  const fetchPart = () => load().then(module => { ready = module[name] as Part; });
  parts.add(fetchPart);
  const Waiting = lazy(() => fetchPart().then(() => ({ default: ready! }), () => ({ default: Unavailable as unknown as Part })));
  // React holds a Suspense fallback for 300 ms even if the code is already here, so a fetched part skips it.
  // Chosen once per mount: changing the type later would remount the part and lose its state.
  return function LazyPart(props: ComponentProps<Part>) {
    const [Shown] = useState<ComponentType<any>>(() => ready ?? Waiting);
    return createElement(Shown, props);
  } as unknown as Part;
}

/** Fetches the parts one at a time once the page is idle, so opening one later does not wait for the network. */
export function preloadParts() {
  if (typeof requestIdleCallback !== 'function') return;
  const waiting = [...parts];
  let next = 0;
  const step = () => {
    const load = waiting[next++];
    if (load) void load().catch(() => {}).then(() => { request = requestIdleCallback(step); });
  };
  let request = requestIdleCallback(step);
  return () => { waiting.length = 0; cancelIdleCallback(request); };
}
