import type { Plan } from './pinePlan.ts';
import type { PineResult } from './pineRuntime.ts';

export type PineResponse = { result?: PineResult; error?: string };
type Listener = (response: PineResponse) => void;
type Job = { listeners: Set<Listener>; stop: () => void };
type Launch = (plan: Plan, finish: Listener) => () => void;

// O coordenador é compartilhado pelas prévias que usam o mesmo histórico.
export function createPineJobs(launch: Launch) {
  const ready = new Map<string, PineResult>();
  const running = new Map<string, Job>();
  return function subscribe(code: string, plan: Plan, listener: Listener) {
    const saved = ready.get(code);
    if (saved) {
      ready.delete(code);
      ready.set(code, saved);
      listener({ result: saved });
      return () => {};
    }

    let job = running.get(code);
    if (job) {
      job.listeners.add(listener);
    } else {
      const current: Job = { listeners: new Set([listener]), stop: () => {} };
      job = current;
      running.set(code, current);
      const stop = launch(plan, response => {
        if (running.get(code) !== current) return;
        running.delete(code);
        current.stop();
        if (response.result) {
          ready.set(code, response.result);
          if (ready.size > 6) ready.delete(ready.keys().next().value!);
        }
        for (const interested of current.listeners) interested(response);
        current.listeners.clear();
      });
      if (running.get(code) === current) current.stop = stop;
      else stop();
    }
    return () => {
      if (running.get(code) !== job) return;
      job.listeners.delete(listener);
      if (job.listeners.size === 0) {
        running.delete(code);
        job.stop();
      }
    };
  };
}
