import ts from 'typescript-js';
import { sdkProblems } from './analyzeSdk.ts';
import type { Problem } from './diagnostics.ts';

const author = 'Panel.jsx';
const globals = 'panel-globals.d.ts';

// QuickJS and the panel bridge supply these names. Keep the environment separate
// so panel-local names shadow the defaults and coordinates match the editor.
const runtimeNames = [
  'Eagle', 'eagle', 'ui', 'ta', 'theme', 'state', 'data', 'console',
  'Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'InternalError',
  'AggregateError', 'Array', 'Object', 'Function', 'Iterator', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', 'escape', 'unescape', 'Infinity', 'NaN',
  'eval', 'Number', 'Boolean', 'String', 'Math', 'Reflect', 'Symbol', 'BigInt', 'Date', 'RegExp', 'JSON', 'Proxy',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'ArrayBuffer', 'SharedArrayBuffer', 'Uint8ClampedArray', 'Int8Array', 'Uint8Array',
  'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'BigInt64Array', 'BigUint64Array', 'Float16Array',
  'Float32Array', 'Float64Array', 'DataView', 'Promise', 'WeakRef', 'FinalizationRegistry',
];
const declarations = `
  interface Boolean {} interface Number {} interface String {} interface RegExp {}
  interface Array<T> { [index: number]: T } interface Object {} interface IArguments {}
  interface Function { apply(receiver: any, args: any): any }
  declare const ${runtimeNames.map(name => name + ': any').join(', ')};
`;
const options: ts.CompilerOptions = {
  allowJs: true, checkJs: true, noUnusedLocals: true, target: ts.ScriptTarget.ESNext,
  jsx: ts.JsxEmit.Preserve, moduleDetection: ts.ModuleDetectionKind.Force,
  noEmit: true, noLib: true, noResolve: true, types: [], skipLibCheck: true,
};

// No disk or network resolution, including imports and triple-slash directives.
function panelProgram(source: string) {
  const host: ts.CompilerHost = {
    getSourceFile(name, version) {
      if (name === author) return ts.createSourceFile(name, source, version, true, ts.ScriptKind.JSX);
      if (name === globals) return ts.createSourceFile(name, declarations, version, true);
    },
    getDefaultLibFileName: () => '', writeFile() {}, getCurrentDirectory: () => '',
    readFile: () => undefined, fileExists: name => name === author || name === globals,
    getCanonicalFileName: name => name, useCaseSensitiveFileNames: () => true, getNewLine: () => '\n',
  };
  return ts.createProgram([author, globals], options, host);
}

// Generic TypeScript assignability and missing member checks can be misleading
// for dynamic JS. SDK calls have a separate validator backed by the Registry.
const semanticErrors = new Set([
  2300, 2451, 2588, 17001, // duplicate declaration, const assignment, duplicate JSX attribute
  2304, 2552, 2583, 2584, 2591, 2693, 18004, // unresolved identifiers, including object shorthand
  2349, 2351, // not callable / not constructable
]);
const unused = new Set([6133, 6198, 6199]);

// Only skip an unresolved reference inside the branch guarded by typeof.
// The same name elsewhere (or in the fallback) still needs a diagnostic.
function availableBranch(test: ts.TypeOfExpression, onExit: (statement: ts.IfStatement) => void) {
  const comparison = test.parent;
  if (!ts.isBinaryExpression(comparison)) return;
  const op = comparison.operatorToken.kind;
  const equal = op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken;
  if (!equal && op !== ts.SyntaxKind.ExclamationEqualsEqualsToken && op !== ts.SyntaxKind.ExclamationEqualsToken) return;
  const type = comparison.left === test ? comparison.right : comparison.left;
  if (!ts.isStringLiteralLike(type)) return;
  const present = equal === (type.text !== 'undefined');
  let condition: ts.Expression = comparison;
  while (ts.isParenthesizedExpression(condition.parent)) condition = condition.parent;
  const parent = condition.parent;
  if (ts.isConditionalExpression(parent) && parent.condition === condition) return present ? parent.whenTrue : parent.whenFalse;
  if (ts.isIfStatement(parent) && parent.expression === condition) {
    let fallback = present ? parent.elseStatement : parent.thenStatement;
    if (fallback && ts.isBlock(fallback)) fallback = fallback.statements.at(-1);
    if (fallback && (ts.isReturnStatement(fallback) || ts.isThrowStatement(fallback))) onExit(parent);
    return present ? parent.thenStatement : parent.elseStatement;
  }
  if (ts.isBinaryExpression(parent) && parent.left === condition &&
      parent.operatorToken.kind === (present ? ts.SyntaxKind.AmpersandAmpersandToken : ts.SyntaxKind.BarBarToken))
    return parent.right;
}

export function analyzePanel(source: string): Problem[] {
  const program = panelProgram(source);
  const file = program.getSourceFile(author)!;
  const checker = program.getTypeChecker();
  const problems: Problem[] = [];
  const ignoredReferences = new Set<number>();
  const guardedBranches = new Map<ts.Node, string>();
  const afterExit = new Map<ts.Statement, string>();
  const available = new Set<string>();
  const calls = new Set<number>();

  function visit(node: ts.Node) {
    const guard = guardedBranches.get(node);
    const enter = guard && !available.has(guard);
    if (enter) available.add(guard);
    if (ts.isIdentifier(node) && available.has(node.text) && !checker.getSymbolAtLocation(node))
      ignoredReferences.add(node.getStart(file));
    // Checking for an unbound name with typeof is legal JS.
    if (ts.isTypeOfExpression(node)) {
      let target: ts.Expression = node.expression;
      while (ts.isParenthesizedExpression(target)) target = target.expression;
      if (ts.isIdentifier(target)) {
        ignoredReferences.add(target.getStart(file));
        const name = target.text;
        const branch = availableBranch(node, statement => afterExit.set(statement, name));
        if (branch) guardedBranches.set(branch, target.text);
      }
    }
    // A missing component is already flagged at the opening JSX tag.
    if (ts.isJsxClosingElement(node)) ignoredReferences.add(node.tagName.getStart(file));
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const target = node.expression;
      const decl = ts.isIdentifier(target) && checker.getSymbolAtLocation(target)?.valueDeclaration;
      // Mutable JS variables can change from primitives to functions at runtime.
      if (ts.isLiteralExpression(target) || (decl && ts.isVariableDeclaration(decl) &&
        ts.getCombinedNodeFlags(decl) & ts.NodeFlags.Const)) calls.add(target.getStart(file));
    }
    if (ts.isBlock(node)) {
      // An unconditional exit in the unavailable branch guards subsequent
      // statements in this block only, never a sibling block or function.
      const local: string[] = [];
      for (const statement of node.statements) {
        visit(statement);
        const name = afterExit.get(statement);
        if (name && !available.has(name)) {
          local.push(name);
          available.add(name);
        }
      }
      for (const name of local) available.delete(name);
    } else ts.forEachChild(node, visit);
    if (enter) available.delete(guard);
  }
  visit(file);

  const semantic = program.getSemanticDiagnostics(file);
  const skipUnused = new Set(semantic.filter(d => semanticErrors.has(d.code)).map(d => d.start));
  // Panel is invoked by the host, even if the script never references it directly.
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === 'Panel') skipUnused.add(statement.name.getStart(file));
    if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === 'Panel') {
          skipUnused.add(decl.name.getStart(file));
          skipUnused.add(statement.getStart(file));
        }
      }
    }
  }

  function add(issue: ts.Diagnostic) {
    const { start, code, length = 0 } = issue;
    if (start === undefined) return;
    if ((code === 2349 || code === 2351) && !calls.has(start)) return;
    const warning = unused.has(code);
    if (warning && skipUnused.has(start)) return;
    const from = file.getLineAndCharacterOfPosition(start);
    const to = file.getLineAndCharacterOfPosition(Math.min(file.end, start + length));
    const message = ts.flattenDiagnosticMessageText(issue.messageText, '\n');
    problems.push({
      severity: warning ? 'warning' : 'error', code: 'TS' + code,
      message: [2583, 2584, 2591].includes(code) ? message.split(' Do you need')[0] : message,
      line: from.line + 1, column: from.character + 1,
      endColumn: from.line === to.line && length > 0 ? to.character + 1 : undefined,
    });
  }

  for (const issue of program.getSyntacticDiagnostics(file)) add(issue);
  for (const issue of semantic) {
    if (issue.start !== undefined && ignoredReferences.has(issue.start)) continue;
    if (semanticErrors.has(issue.code) || unused.has(issue.code)) add(issue);
  }
  return problems.concat(sdkProblems(file, checker));
}
