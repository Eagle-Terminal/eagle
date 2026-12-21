import { problemFromMessage, type Problem } from './diagnostics.ts';
import { APP_SECTIONS, MAX_PANEL_SOURCE } from '../dashboard/catalog.ts';
import { panelConfig } from './program/panelConfig.ts';
import type { AppSection } from '../dashboard/catalog.ts';
import { compileWatchFormula, MAX_WATCH_FORMULA_LENGTH } from '../dashboard/watchFormula.ts';

export const projectKey = 'eagle.builder.v1';
export const kinds = ['Panel', 'Indicator', 'Metric'] as const;
export type Kind = typeof kinds[number];
export type Project = { id: string; name: string; type: Kind; source: string; section: AppSection };
export type OpenScript = Project & { baseline: string; pinned?: boolean };
export const extensions = { Panel: 'jsx', Indicator: 'pine', Metric: 'formula' };

function isProject(item: unknown): item is Project {
  if (!item || typeof item !== 'object') return false;
  const p = item as Partial<Project>;
  return typeof p.id === 'string' && !!p.id && typeof p.name === 'string' && typeof p.source === 'string' &&
    kinds.some(kind => kind === p.type) && APP_SECTIONS.some(section => section === p.section);
}

export function readProjects(raw = localStorage.getItem(projectKey)): Project[] {
  const saved: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(saved) || !saved.every(isProject) || new Set(saved.map(p => p.id)).size !== saved.length)
    throw new Error('Unreadable scripts');
  return saved;
}

// Ordinary edits stay in their tab. Keep a recoverable draft on this browser only
// after an explicit failed Save, separate from the last working script.
const recoveryPrefix = 'eagle.builder.failed-save.v1.';
export function keepFailedSave(file: OpenScript) {
  try {
    localStorage.setItem(recoveryPrefix + file.id, JSON.stringify(file));
    return true;
  } catch { return false; }
}

export function clearFailedSave(id: string) {
  try { localStorage.removeItem(recoveryPrefix + id); }
  catch { /* A storage error must not roll back an already committed save. */ }
}

function recoveredFiles() {
  const files: OpenScript[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(recoveryPrefix)) continue;
    try {
      const file = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (isProject(file) && key === recoveryPrefix + file.id && 'baseline' in file && typeof file.baseline === 'string') {
        files.push({ ...file, baseline: file.baseline });
      }
    } catch { /* Ignore only the corrupted draft. */ }
  }
  return files;
}

export const sessionKey = 'eagle.builder.tabs.v1';
export type Session = { files: OpenScript[]; active: string };
export function initialSession(fallback?: OpenScript): Session {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(sessionKey) ?? 'null');
    if (Array.isArray(saved?.files) && saved.files.every((f: OpenScript) => isProject(f) && typeof f.baseline === 'string') &&
        saved.files.some((f: OpenScript) => f.id === saved.active)) {
      return { files: saved.files, active: saved.active };
    }
  } catch { /* Editing is still available when storage is disabled. */ }
  try {
    const files = recoveredFiles();
    if (files.length) return { files, active: files[0].id };
  } catch { /* A new editor can still be opened without local storage. */ }
  const file = fallback ?? newScript('Panel', []);
  return { files: [file], active: file.id };
}

// Opening a publication must not write a private script. Prefer an in-progress
// edit, then the saved original, then the author's latest public snapshot.
export function originalSession(release: Project, saved?: Project): Session {
  const project = saved ?? release;
  const restored = { ...project, baseline: project.source };
  const session = initialSession(restored);
  const open = session.files.find(f => f.id === release.id);
  if ((open && open.type !== release.type) || (saved && saved.type !== release.type))
    throw Error('The original script type has changed.');
  const files = open ? session.files.map(f => f !== open || f.source !== f.baseline ? f : { ...f, ...restored })
    : [...session.files, restored];
  return { files, active: release.id };
}

export function newScript(type: Kind, taken: string[], source = ''): OpenScript {
  const name = type === 'Metric' ? 'NEW_METRIC' : 'Untitled ' + type.toLowerCase();
  let next = name;
  for (let i = 2; taken.includes(next); i++) next = name + (type === 'Metric' ? '_' : ' ') + i;
  return { id: crypto.randomUUID(), name: next, type, source, section: 'VISUALIZATIONS', baseline: '' };
}

export function suggestKind(source: string): Kind {
  if (/^\s*(?:\/\/@version\s*=|(?:indicator|study|strategy)\s*\()/m.test(source)) return 'Indicator';
  return compileWatchFormula(source) ? 'Metric' : 'Panel';
}

export type { Problem } from './diagnostics.ts';
export async function checkSource({ source, type }: Pick<Project, 'source' | 'type'>): Promise<Problem | undefined> {
  const issue = (message: string): Problem => ({ message });
  if (!source.trim()) return issue('The script is empty. Write or paste code to continue.');
  if (type === 'Metric') {
    if (source.trim().length > MAX_WATCH_FORMULA_LENGTH)
      return issue('Metric formulas support up to ' + MAX_WATCH_FORMULA_LENGTH + ' characters.');
    let problem: Problem | undefined;
    const compiled = compileWatchFormula(source, (offset, message) => {
      const prefix = source.slice(0, offset);
      problem = { line: prefix.split('\n').length, column: offset - prefix.lastIndexOf('\n'), message };
    });
    if (!compiled) return problem ?? issue('Enter a field, number or expression.');
  } else if (type === 'Panel') {
    if (source.length > MAX_PANEL_SOURCE) return issue('Panel scripts support up to 100,000 characters.');
    const invalid = panelConfig(source).errors[0];
    if (invalid) return { message: invalid.message, line: source.slice(0, invalid.offset).split('\n').length };
    // Parse JSX only. Never run author source in the browser's main JavaScript context.
    try {
      const { transform } = await import('sucrase');
      transform(source, { transforms: ['jsx'] });
    } catch (error) {
      const e = error as { loc?: { line: number; column: number }; message?: string };
      return { line: e.loc?.line, column: e.loc?.column,
        message: e.message?.replace(/ \(\d+:\d+\)$/, '') ?? 'Could not check the JSX syntax.' };
    }
  } else {
    try {
      const { builderPinePlan } = await import('../chart/builderPinePlan.ts');
      builderPinePlan(source);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Invalid indicator.';
      return problemFromMessage(message);
    }
  }
}
