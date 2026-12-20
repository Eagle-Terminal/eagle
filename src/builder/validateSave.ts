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

// Finish parsing and trial rendering before acquiring the workspace's write lock.
export async function validateSave(project: Project) {
  if (project.type === 'Metric') return; // Resolved against the current dashboard inside the lock.
  if (project.type === 'Indicator') {
    const { builderPinePlan } = await import('../chart/builderPinePlan.ts');
    builderPinePlan(project.source);
  } else {
    const problem = await checkSource(project);
    if (problem) throw Error('Line ' + problem.line + ', column ' + problem.column + ' · ' + problem.message);
    await trialPanel(project.source);
  }
  return { type: project.type, source: project.source };
}
