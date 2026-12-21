import { MAX_PANEL_SOURCE } from '../dashboard/catalog.ts';
import { isError, orderedProblems, type Problem } from './diagnostics.ts';
import { panelConfig } from './program/panelConfig.ts';
import { checkSource, type Project } from './scripts.ts';

export type EditorDocument = Pick<Project, 'type' | 'source'>;

// Run and validation before writing use the same editor worker. Only that
// worker loads the recoverable parsers, and the engine still checks execution.
export async function analyzeDocument(doc: EditorDocument): Promise<Problem[]> {
  const { source, type } = doc;
  if (!source.trim() || source.length > MAX_PANEL_SOURCE) {
    const issue = await checkSource(doc);
    return issue ? [issue] : [];
  }
  if (type !== 'Panel') {
    const { analyzeStudy } = await import('./analyzeStudies.ts');
    return orderedProblems(await analyzeStudy(source, type));
  }
  const { analyzePanel } = await import('./analyzePanel.ts');
  const issues = analyzePanel(source);
  const header = panelConfig(source).errors;
  if (header.length) {
    let line = 1, cursor = 0;
    for (const { offset, message, token } of header) {
      while (cursor < offset) if (source[cursor++] === '\n') line++;
      const column = offset - source.lastIndexOf('\n', offset - 1);
      issues.push({ message, line, column, endColumn: column + token.length });
    }
  }
  if (!issues.some(isError)) {
    // The JSX transpiler can reject syntax the language service tolerates.
    const rejected = await checkSource(doc);
    if (rejected) issues.push(rejected);
  }
  return orderedProblems(issues);
}
