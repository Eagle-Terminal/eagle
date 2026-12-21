import { builderPinePlan } from '../chart/builderPinePlan.ts';
import { compileWatchFormula, MAX_WATCH_FORMULA_LENGTH } from '../dashboard/watchFormula.ts';
import { problemFromMessage, type Problem } from './diagnostics.ts';
import { tokenize } from './pine.ts';
import { parsePine, rowsOf } from './pinePlan.ts';

// The production parsers fail fast. Recover on a private copy only, always
// keeping the first real diagnostic. No recovered program is run or saved.
const maxPasses = 12;

function partialAnalysis(): Problem {
  return { severity: 'info', code: 'analysis.limit', message: 'Analysis stopped early. Fix the listed errors to check for more.' };
}

function metricProblems(source: string): Problem[] {
  if (source.trim().length > MAX_WATCH_FORMULA_LENGTH)
    return [{ message: 'Metric formulas support up to ' + MAX_WATCH_FORMULA_LENGTH + ' characters.' }];
  const problems: Problem[] = [];
  let input = source;
  let previous = -1;
  let lexical = false;
  for (let pass = 0; pass < maxPasses; pass++) {
    let offset = -1, message = '';
    if (compileWatchFormula(input, (at, reason) => { offset = at; message = reason; })) break;
    if (offset < 0 && !problems.length) return [{ message: 'Enter a field, number or expression.' }];

    // Tokenization precedes parsing. Removing an unknown character can join
    // two valid operands, so don't report any resulting grammar errors.
    const invalid = message.startsWith('Unexpected character');
    if (offset <= previous || (lexical && !invalid)) break;
    const prefix = source.slice(0, offset);
    problems.push({ line: prefix.split('\n').length, column: offset - prefix.lastIndexOf('\n'), message });
    const misplaced = message.startsWith('Expected a field') && /[*/%^]/.test(input[offset]);
    const operand = /^Unexpected token “([A-Z_0-9.]+)”/.exec(message)?.[1];
    if (!invalid && !misplaced && !operand) break;
    const length = operand?.length ?? 1;
    previous = offset;
    lexical = invalid;
    input = input.slice(0, offset) + ' '.repeat(length) + input.slice(offset + length);
    if (pass + 1 === maxPasses) problems.push(partialAnalysis());
  }
  return problems;
}

// Distinguish real identifiers and brackets from strings and comments.
function tokensWithOffsets(row: string) {
  let cursor = 0;
  return tokenize(row).map(token => {
    const start = row.indexOf(token, cursor);
    cursor = start + token.length;
    return { token, start };
  });
}

// Work even before the parser has grouped the rows. The last unmatched
// closing bracket is excess even if previous lines had unclosed brackets.
function extraClose(row: string) {
  let depth = 0, index = -1;
  for (const { token, start } of tokensWithOffsets(row)) {
    if (token === '(' || token === '[') depth++;
    if (token === ')' || token === ']') {
      if (depth > 0) depth--;
      else index = start;
    }
  }
  return index < 0 ? row : row.slice(0, index) + ' ' + row.slice(index + 1);
}

// Replacing a one-letter call with nz adds one character. Undo those shifts
// in reverse order when mapping later diagnostics back to the author's code.
type WidenedCall = { row: number; start: number };

function maskReference(lines: string[], first: number, end: number, issue: Problem, widened: WidenedCall[]) {
  const match = /^(Nome desconhecido|Função desconhecida) “([a-zA-Z_][\w.]*)”/.exec(issue.message);
  if (!match) return false;
  const call = match[1] === 'Função desconhecida';
  for (let row = first; row < end; row++) {
    const tokens = tokensWithOffsets(lines[row]);
    for (const [i, { token, start }] of tokens.entries()) {
      const next = tokens[i + 1]?.token;
      if (token !== match[2] || next === '=' || (next === '(') !== call) continue;
      let original = start;
      for (let j = widened.length - 1; j >= 0; j--) {
        if (widened[j].row === row && widened[j].start < original) original--;
      }
      issue.line = row + 1;
      issue.column = original + 1;
      issue.endColumn = original + token.length + 1;
      const substitute = call ? 'nz' : '0';
      if (substitute.length > token.length) widened.push({ row, start });
      lines[row] = lines[row].slice(0, start) + substitute.padEnd(token.length) + lines[row].slice(start + token.length);
      return true;
    }
  }
  return false;
}

// Only skip a standalone statement. Preserve bindings and plot handles so
// independent uses later in the script don't turn into phantom errors.
function substituteStatement(tokens: string[], message: string) {
  if (tokens.some(t => ['=>', 'if', 'while', 'for', 'else', 'switch', 'type', 'enum', 'method'].includes(t))) return;
  if (message.startsWith('Nome inválido ou repetido')) return '0';
  const equal = tokens.indexOf('=');
  const declaration = equal > 0 && !tokens.slice(0, equal).includes('(');
  if (!declaration) return '0';
  const binding = tokens.slice(0, equal).join(' ') + ' = ';
  const name = tokens[equal + 1];
  const value = name === 'plot' ? 'plot(close)' : name === 'hline' ? 'hline(0)' : '0';
  return binding + value;
}

function indicatorProblems(source: string): Problem[] {
  const problems: Problem[] = [];
  let input = source;
  let statements: ReturnType<typeof rowsOf> | undefined;
  const recovered = new Set<number>();
  const widened: WidenedCall[] = [];
  let budget = 500_000;
  for (let pass = 0; pass < maxPasses; pass++) {
    // Charge for both the original size and any growth from recovery.
    budget -= Math.max(source.length, input.length);
    if (pass && budget < 0) {
      problems.push(partialAnalysis());
      break;
    }
    try {
      // Only the original document goes through the full Builder checks. The
      // private copies may grow beyond the author limit when a call widens.
      if (pass === 0) builderPinePlan(input);
      else parsePine(input);
      break;
    } catch (reason) {
      const issue = problemFromMessage(reason instanceof Error ? reason.message : 'Invalid indicator.');
      const line = issue.line;
      if (!line) {
        problems.push(problems.length ? partialAnalysis() : issue);
        break;
      }
      // A discarded call might itself have been the intended chart output.
      if (problems.length && issue.message === 'Falta uma saída de gráfico ou painel.') break;
      const lines = input.split('\n');
      const first = line - 1;
      if (issue.message === 'Fechamento inesperado.') {
        if (!problems.some(p => p.line === line && p.message === issue.message)) problems.push(issue);
        const replacement = extraClose(lines[first]);
        if (replacement === lines[first]) break;
        lines[first] = replacement;
      } else {
        try {
          statements ??= rowsOf(input);
        } catch {
          problems.push(issue);
          break;
        }
        const index = statements.findIndex(row => row.line === line);
        if (index < 0) {
          problems.push(issue);
          break;
        }
        const end = (statements[index + 1]?.line ?? lines.length + 1) - 1;
        if (maskReference(lines, first, end, issue, widened)) {
          problems.push(issue);
        } else {
          // A placeholder can trigger a type error on its own row. Ignore
          // such secondary failures and never recover the same statement twice.
          if (recovered.has(line)) break;
          if (!problems.some(p => p.line && p.line >= line && p.line <= end)) problems.push(issue);
          recovered.add(line);
          const replacement = substituteStatement(statements[index].tokens, issue.message);
          if (!replacement) break;
          const indent = lines[first].match(/^\s*/)![0];
          lines[first] = indent + replacement;
          lines.fill('', first + 1, end);
        }
      }
      input = lines.join('\n');
      if (pass + 1 === maxPasses) problems.push(partialAnalysis());
    }
  }
  return problems.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
}

export function analyzeStudy(source: string, type: 'Indicator' | 'Metric'): Problem[] {
  if (!source.trim()) return [{ message: 'The script is empty. Write or paste code to continue.' }];
  return type === 'Metric' ? metricProblems(source) : indicatorProblems(source);
}
