// A formula evaluates numbers and conditions over market fields, with no access to the application runtime.
type Value = number | boolean;
type Lookup = (name: string) => Value | undefined;
type Expression = (lookup: Lookup) => Value | undefined;
const tokenPattern = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z_][a-z_0-9]*|>=|<=|==|!=|&&|\|\||[()+*/%^-]|[<>!]/giy;
export const MAX_WATCH_DEPTH = 20;
export const MAX_WATCH_FORMULA_LENGTH = 240;

// Use the evaluator's token boundaries so MY_RATIO, MY_RATIO_2 and the E in 1e-3
// cannot be confused. Preserve the author's case, spacing and return statement.
export function watchFieldNames(source: string) {
  const names = new Set<string>();
  const input = source.trim().replace(/^return\s+/i, '');
  tokenPattern.lastIndex = 0;
  for (const [token] of input.matchAll(tokenPattern)) {
    const name = token.toUpperCase();
    if (/^[A-Z_]/.test(name) && name !== 'TRUE' && name !== 'FALSE') names.add(name);
  }
  return names;
}

export function rewriteWatchField(source: string, field: string, replacement: string) {
  const key = field.toUpperCase();
  return source.replace(tokenPattern, token => token.toUpperCase() === key ? replacement : token);
}
const precedence: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '>': 3, '>=': 3, '<': 3, '<=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5, '^': 6 };

function combine(op: string, a: Value | undefined, b: Value | undefined): Value | undefined {
  if (a === undefined || b === undefined) return undefined;
  if (op === '&&') return typeof a === 'boolean' && typeof b === 'boolean' ? a && b : undefined;
  if (op === '||') return typeof a === 'boolean' && typeof b === 'boolean' ? a || b : undefined;
  if (op === '==') return a === b;
  if (op === '!=') return a !== b;
  if (typeof a !== 'number' || typeof b !== 'number') return undefined;
  if (op === '>') return a > b;
  if (op === '>=') return a >= b;
  if (op === '<') return a < b;
  if (op === '<=') return a <= b;
  const result = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b :
    op === '/' ? a / b : op === '%' ? a % b : a ** b;
  return Number.isFinite(result) ? result : undefined;
}

// A column evaluates the same text once per row. Expressions keep no state, so one compilation serves them all.
const compiled = new Map<string, Expression | undefined>();
export function compileWatchFormula(source: string, report?: (offset: number, message: string) => void): Expression | undefined {
  if (report) return compile(source, report);
  if (!compiled.has(source)) {
    // Typing in a formula field leaves one entry per keystroke.
    if (compiled.size >= 500) compiled.clear();
    compiled.set(source, compile(source));
  }
  return compiled.get(source);
}

// Only the Builder asks for source locations. Calculating market rows needs no offset table.
function compile(source: string, report?: (offset: number, message: string) => void): Expression | undefined {
  const input = source.trim().replace(/^return\s+/i, '');
  const formula = input.replace(/;$/, '').trim();
  if (!formula || formula.length > MAX_WATCH_FORMULA_LENGTH) return undefined;
  const tokens: string[] = [];
  const offsets: number[] | undefined = report ? [] : undefined;
  const start = report ? source.trimEnd().length - input.length : 0;
  tokenPattern.lastIndex = 0;
  while (tokenPattern.lastIndex < formula.length) {
    const offset = tokenPattern.lastIndex;
    const match = tokenPattern.exec(formula);
    if (!match) {
      report?.(start + offset, 'Unexpected character “' + formula[offset] + '”.');
      return undefined;
    }
    if (match[0].trim()) {
      offsets?.push(start + offset);
      tokens.push(match[0].toUpperCase());
    }
  }
  let index = 0;
  function fail(message: string): never {
    report?.(offsets?.[index - 1] ?? start + formula.length, message);
    throw new Error('Fórmula inválida');
  }
  function expression(minimum = 1): Expression {
    const token = tokens[index++];
    let left: Expression;
    if (token === '(') {
      left = expression();
      if (tokens[index++] !== ')') fail('Expected a closing parenthesis.');
    } else if (token === '-' || token === '+' || token === '!') {
      const argument = expression(6);
      left = lookup => {
        const value = argument(lookup);
        if (token === '!') return typeof value === 'boolean' ? !value : undefined;
        return typeof value === 'number' ? token === '-' ? -value : value : undefined;
      };
    } else if (token === 'TRUE' || token === 'FALSE') {
      left = () => token === 'TRUE';
    } else if (token && /^[\d.]/.test(token) && Number.isFinite(Number(token))) {
      left = () => Number(token);
    } else if (token && /^[A-Z_][A-Z_0-9]*$/.test(token)) {
      left = lookup => lookup(token);
    } else {
      return fail('Expected a field, number or expression.');
    }
    while ((precedence[tokens[index]] ?? 0) >= minimum) {
      const op = tokens[index++];
      const lhs = left;
      const rhs = expression(precedence[op] + (op === '^' ? 0 : 1));
      left = lookup => {
        const first = lhs(lookup);
        if (op === '&&' && first === false) return false;
        if (op === '||' && first === true) return true;
        return combine(op, first, rhs(lookup));
      };
    }
    return left;
  }

  try {
    const compiled = expression();
    if (index === tokens.length) return compiled;
    if (offsets) report?.(offsets[index], 'Unexpected token “' + tokens[index] + '”.');
    return undefined;
  } catch {
    return undefined;
  }
}
