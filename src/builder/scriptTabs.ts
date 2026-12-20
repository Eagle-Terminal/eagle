import { MAX_NAME_LENGTH } from '../workspace.ts';
import type { OpenScript, Project } from './scripts.ts';

export type ClosedTab = { file: OpenScript; index: number };

export function copyScript(original: Project, taken: Project[]): OpenScript {
  const names = new Set(taken.map(item => item.name.toLowerCase()));
  const metric = original.type === 'Metric';
  const limit = metric ? 32 : MAX_NAME_LENGTH;
  for (let i = 1; ; i++) {
    const suffix = metric ? '_COPY' + (i === 1 ? '' : '_' + i) : ' copy' + (i === 1 ? '' : ' ' + i);
    const name = original.name.slice(0, limit - suffix.length).trimEnd() + suffix;
    if (!names.has(name.toLowerCase())) {
      return { id: crypto.randomUUID(), name, type: original.type, section: original.section, source: original.source, baseline: '' };
    }
  }
}

export function insertTab(files: OpenScript[], file: OpenScript, index: number) {
  const boundary = files.filter(item => item.pinned).length;
  const position = file.pinned ? Math.min(index, boundary) : Math.max(index, boundary);
  return [...files.slice(0, position), file, ...files.slice(position)];
}

export function togglePinned(files: OpenScript[], file: OpenScript) {
  return insertTab(files.filter(item => item.id !== file.id),
    { ...file, pinned: !file.pinned }, file.pinned ? 0 : files.length);
}

// Keep only a short in-memory undo history. Discarded edits and deleted scripts never enter it.
export function rememberClosed(previous: ClosedTab[], files: OpenScript[], targets: Set<string>, projects: Project[]) {
  const entries: ClosedTab[] = [];
  files.forEach((file, index) => {
    if (!targets.has(file.id)) return;
    if (file.source === file.baseline) entries.push({ file, index });
    else {
      const saved = projects.find(project => project.id === file.id);
      if (saved) entries.push({ file: { ...saved, baseline: saved.source, pinned: file.pinned }, index });
    }
  });
  return [...entries, ...previous.filter(tab => !targets.has(tab.file.id))].slice(0, 20);
}
