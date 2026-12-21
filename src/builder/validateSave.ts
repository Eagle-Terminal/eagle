import { isError, problemText } from './diagnostics.ts';
import { createEditorAnalyzer } from './editorAnalysisClient.ts';
import { emptyLink } from '../eagle/connection.ts';
import type { HostReply, HostRequest } from './program/panelMessages.ts';
import { controlValues, panelConfig } from './program/panelConfig.ts';
import { checkSource, type Project } from './scripts.ts';

// Use a disposable worker. A failed trial must not send events, write preferences,
// reuse a preview's modified state or interrupt an installed panel's worker.
async function trialPanel(code: string) {
  if (typeof Worker === 'undefined') throw Error('A browser with Web Workers is required to validate this panel.');
  // Validation is isolated from dashboard state. Scripts must handle unavailable prices.
  const { emptyPanelData } = await import('./panelData.ts');
  const prices = emptyPanelData();
  const request: HostRequest = {
    id: 1, code, prices,
    config: { width: 800, height: 500, accent: 'var(--eagle-accent)', link: emptyLink(),
      controls: controlValues(panelConfig(code), {}, prices.symbol, prices.period) },
  };
  const worker = new Worker(new URL('./program/program.worker.ts', import.meta.url), { type: 'module' });
  let deadline: number | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      deadline = window.setTimeout(() => reject(Error('Panel validation timed out.')), 5000);
      worker.onmessage = ({ data: { result } }: MessageEvent<HostReply>) => {
        if ('error' in result) reject(Error(result.error));
        else resolve();
      };
      worker.onerror = worker.onmessageerror = () => reject(Error('Could not start the panel engine.'));
      worker.postMessage(request);
    });
  } finally {
    window.clearTimeout(deadline);
    worker.terminate();
  }
}

// A later edit can cancel a preview check. A save, publication or installation
// must instead finish checking its own immutable revision before taking the lock.
async function checkPanel(source: string) {
  const analyzer = createEditorAnalyzer();
  try {
    const problems = await analyzer.analyze({ type: 'Panel', source });
    return problems.find(isError);
  } finally {
    analyzer.dispose();
  }
}

export async function validateSave({ type, source }: Project) {
  const problem = type === 'Panel' ? await checkPanel(source) : await checkSource({ type, source });
  if (problem) throw Error(problemText(problem));
  if (type === 'Metric') return; // Also resolve references against the current dashboard under the lock.
  if (type === 'Panel') await trialPanel(source);
  return { type, source };
}
