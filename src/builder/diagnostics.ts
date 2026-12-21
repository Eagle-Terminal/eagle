// Runtime messages and the Pine parser may only identify a line. Do not invent
// a source location for service, worker or validation errors without one.
export type Severity = 'error' | 'warning' | 'info';
export type Problem = {
  message: string; line?: number; column?: number; endColumn?: number;
  severity?: Severity; code?: string;
};

export const isError = (problem: Problem) => !problem.severity || problem.severity === 'error';
export const severityOrder = { error: 0, warning: 1, info: 2 } as const;

export function orderedProblems(items: readonly Problem[]): Problem[] {
  const unique = new Map<string, Problem>();
  for (const item of items) {
    const key = [item.severity ?? 'error', item.line, item.column, item.message].join('|');
    if (!unique.has(key)) unique.set(key, item);
  }
  const sorted = [...unique.values()].sort((a, b) =>
    severityOrder[a.severity ?? 'error'] - severityOrder[b.severity ?? 'error'] ||
    (a.line ?? Infinity) - (b.line ?? Infinity) || (a.column ?? 0) - (b.column ?? 0));
  if (sorted.length <= 100) return sorted;
  return [...sorted.slice(0, 100), { severity: 'info', message: 'Showing the first 100 problems. Fix these to see more.' }];
}

export function problemSummary(items: readonly Problem[]) {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const item of items) counts[item.severity ?? 'error']++;
  const labels = [];
  if (counts.error) labels.push(counts.error + (counts.error === 1 ? ' error' : ' errors'));
  if (counts.warning) labels.push(counts.warning + (counts.warning === 1 ? ' warning' : ' warnings'));
  if (counts.info) labels.push(counts.info + ' info');
  return labels.join(' · ');
}

export function problemFromMessage(message: string): Problem {
  const match = /^(?:line|linha)\s+([1-9]\d*)(?:,\s*(?:column|coluna)\s+([1-9]\d*))?\s*[·:–-]\s*/i.exec(message);
  if (!match) return { message };
  return { line: Number(match[1]), column: match[2] ? Number(match[2]) : undefined,
    message: message.slice(match[0].length) || message };
}

export function problemLocation({ line, column }: Problem) {
  return line ? 'Line ' + line + (column ? ', column ' + column : '') : '';
}

export function problemText(problem: Problem) {
  return [problemLocation(problem), problem.message].filter(Boolean).join(' · ');
}

// Monaco sizes the error popup by explicit lines. Keep the original text in the console.
export function markerMessage(message: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of message.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      if (line && line.length + word.length + 1 > width) {
        lines.push(line);
        line = '';
      }
      line = line ? line + ' ' + word : word;
    }
    lines.push(line);
  }
  return lines.join('\n');
}

// Use the reported token when possible, otherwise underline the statement.
export function problemColumns(text: string, column?: number, endColumn?: number) {
  const start = column ? Math.min(column - 1, text.length) : Math.max(0, text.search(/\S/));
  if (endColumn && endColumn > start + 1) return { startColumn: start + 1, endColumn: Math.min(text.length + 1, endColumn) };
  const size = column ? text.slice(start).match(/^[\w$]+/)?.[0].length ?? 1 : text.trimEnd().length - start;
  return { startColumn: start + 1, endColumn: Math.min(text.length, start + Math.max(1, size)) + 1 };
}
