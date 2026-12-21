import { checkSource, type Problem } from './scripts.ts';
import type { EditorDocument } from './editorAnalysis.ts';

export function createEditorAnalyzer() {
  let worker: Worker | undefined;
  let active: { doc: EditorDocument; promise: Promise<Problem[]> } | undefined;
  let cancel: (() => void) | undefined;

  function stop() {
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    }
    worker = undefined;
    cancel?.();
    cancel = undefined;
    active = undefined;
  }

  async function compilerOnly(doc: EditorDocument): Promise<Problem[]> {
    const problem = await checkSource(doc);
    if (problem) return [problem];
    // The Pine and metric compilers validate the whole study. JSX transpilation
    // alone misses unresolved names in callbacks and invalid SDK calls.
    return [doc.type === 'Panel'
      ? { code: 'analysis.unavailable', severity: 'error', message: 'Panel analysis incomplete. Please try again.' }
      : { code: 'analysis.unavailable', severity: 'warning', message: 'Only compiler checks are available. Run again to retry analysis.' }];
  }

  function analyze({ source, type }: EditorDocument): Promise<Problem[]> {
    if (active && active.doc.source === source && active.doc.type === type) return active.promise;
    // Do not queue expensive, obsolete checks on rapid edits.
    if (cancel) stop();
    const doc = { source, type };
    if (typeof Worker === 'undefined' || !source.trim()) return compilerOnly(doc);
    const promise = new Promise<Problem[]>((resolve) => {
      const timeout = setTimeout(fail, 10000);
      cancel = () => { clearTimeout(timeout); resolve([]); };
      function fail() {
        clearTimeout(timeout);
        cancel = undefined;
        stop();
        resolve(compilerOnly(doc));
      }
      try {
        worker ??= new Worker(new URL('./editorAnalysis.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({ data }: MessageEvent<Problem[] | null>) => {
          if (!Array.isArray(data)) return fail();
          clearTimeout(timeout);
          cancel = undefined;
          resolve(data);
        };
        worker.postMessage(doc);
      } catch {
        fail();
      }
    });
    // new Worker or postMessage can fail synchronously. Never cache the
    // degraded result, so retrying the very same revision starts a new worker.
    if (worker) active = { doc, promise };
    return promise;
  }
  return { analyze, dispose: stop };
}
