import ts from 'typescript-js';
import { functions, historyFields, widgets } from '../eagle/contract.ts';
import { resolveField } from '../eagle/registry.ts';
import { marketFieldName } from '../eagle/market.ts';
import { resolveBatchField } from '../eagle/batchMetrics.ts';
import { simpleWindow } from '../metrics/historyDepth.ts';
import { MAX_HISTORY_LOOKBACK, reserveHistory, type HistoryDemand } from '../eagle/historyDemand.ts';
import { MAX_QUOTE_FIELDS, MAX_QUOTE_SYMBOLS, MAX_QUOTE_VALUES, profileFields } from '../eagle/quoteSpec.ts';
import { isIntradayTimeframe, intradayMinutes } from '../chart/intraday.ts';
import { minutes } from './pineMarket.ts';
import type { Problem, Severity } from './diagnostics.ts';

// Read signatures from the same catalog used by the VM and the SDK guide.
// In the current grammar a single options object may contain several keys.
const contracts = new Map([...functions, ...widgets].map(entry => {
  const signature = entry.signature!;
  const args = signature.slice(signature.indexOf('(') + 1, -1);
  const params = args ? args.replace(/\{[^}]*\}/, 'options').split(', ') : [];
  const keys = args.match(/\{([^}]*)\}/)?.[1].replaceAll('?', '').split(', ');
  return [entry.id, { signature, params, keys, min: params.filter(p => !p.endsWith('?')).length }];
}));
const roots = new Set(['eagle', 'ta', 'ui']);
const timeSeries = ['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4'];
const dataReads = new Set(['eagle.get', 'eagle.history', 'eagle.quotes', 'eagle.query', 'eagle.scan']);
const searchOptions = ['status', 'kind', 'mode', 'limit', 'offset'];

function isPanelInput(node: ts.Node) {
  if (!ts.isParameter(node) || node.parent.parameters[0] !== node) return false;
  const fn = node.parent;
  if (ts.isFunctionDeclaration(fn)) return fn.name?.text === 'Panel' && ts.isSourceFile(fn.parent);
  return (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isVariableDeclaration(fn.parent) &&
    ts.isIdentifier(fn.parent.name) && fn.parent.name.text === 'Panel' && ts.isSourceFile(fn.parent.parent.parent.parent);
}

function constant(node: ts.Node): node is ts.VariableDeclaration {
  return ts.isVariableDeclaration(node) && !!(ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const);
}

function keyName(name: ts.PropertyName) {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return name.text;
}

function interval(value: string) {
  if (isIntradayTimeframe(value)) return String(intradayMinutes(value));
  return value.replace(/^([1-9]\d{0,3})m$/, '$1');
}

// Analyze inert syntax only. Unresolved expressions are left for the runtime.
export function sdkProblems(file: ts.SourceFile, checker: ts.TypeChecker): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const changed = new Set<ts.Declaration>();
  function report(at: ts.Node, message: string, code = 'sdk.argument', severity: Severity = 'error') {
    if (problems.length >= 101) return;
    const start = at.getStart(file);
    const key = start + ':' + message;
    if (seen.has(key)) return;
    seen.add(key);
    const from = file.getLineAndCharacterOfPosition(start);
    const to = file.getLineAndCharacterOfPosition(at.end);
    problems.push({ message, severity, code, line: from.line + 1, column: from.character + 1,
      endColumn: from.line === to.line ? to.character + 1 : undefined });
  }

  function binding(id: ts.Identifier) {
    const symbol = ts.isShorthandPropertyAssignment(id.parent)
      ? checker.getShorthandAssignmentValueSymbol(id.parent) : checker.getSymbolAtLocation(id);
    return symbol?.declarations?.find(d => d.getSourceFile() === file);
  }

  // A const binding may still hold a mutable array or options object.
  const mutable = new Set<ts.Expression>();
  function markChanged(node: ts.Expression) {
    while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) ||
      ts.isParenthesizedExpression(node)) node = node.expression;
    mutable.add(node);
    if (ts.isIdentifier(node)) {
      const def = binding(node);
      if (def) changed.add(def);
    }
  }

  // A helper can change objects by reference, including through an alias or
  // wrapper such as configure({ fields }). Primitive constants stay checkable.
  function traceMutable(node: ts.Expression) {
    if (ts.isIdentifier(node)) {
      const def = binding(node);
      const owner = def && ts.isBindingElement(def) ? def.parent.parent : def;
      if (!owner || !ts.isVariableDeclaration(owner) || !owner.initializer) return;
      let value = owner.initializer;
      while (ts.isParenthesizedExpression(value)) value = value.expression;
      if (ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value)) changed.add(owner);
      mutable.add(value);
    } else if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop)) mutable.add(prop.initializer);
        else if (ts.isShorthandPropertyAssignment(prop)) mutable.add(prop.name);
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const item of node.elements) mutable.add(item);
    } else if (ts.isConditionalExpression(node)) {
      mutable.add(node.whenTrue).add(node.whenFalse);
    } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const owner = resolve(node.expression);
      const key = ts.isPropertyAccessExpression(node) ? node.name.text : literal(node.argumentExpression);
      if (ts.isArrayLiteralExpression(owner) && key === 'length') return;
      if (ts.isObjectLiteralExpression(owner) && typeof key === 'string') {
        const prop = owner.properties.findLast(p => p.name && keyName(p.name) === key);
        if (prop && ts.isPropertyAssignment(prop) && literal(prop.initializer) !== undefined) return;
      }
      mutable.add(node.expression);
    } else if (ts.isParenthesizedExpression(node) || ts.isSpreadElement(node)) mutable.add(node.expression);
  }

  // A local variable named "eagle" is not necessarily the SDK. Only follow
  // genuine globals, Panel props and immutable aliases, never arbitrary objects.
  function path(expr: ts.Expression, depth = 0): string | undefined {
    if (depth > 12) return;
    if (ts.isParenthesizedExpression(expr)) return path(expr.expression, depth + 1);
    if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)) {
      const field = ts.isPropertyAccessExpression(expr) ? expr.name.text :
        ts.isStringLiteralLike(expr.argumentExpression) ? expr.argumentExpression.text : undefined;
      const base = path(expr.expression, depth + 1);
      if (base !== undefined && field) return base ? base + '.' + field : field;
    }
    if (!ts.isIdentifier(expr)) return;
    const def = binding(expr);
    if (!def) return roots.has(expr.text) ? expr.text : undefined;
    if (changed.has(def)) return;
    if (isPanelInput(def)) return '';
    if (constant(def) && def.initializer) return path(def.initializer, depth + 1);
    if (!ts.isBindingElement(def) || def.dotDotDotToken || !ts.isObjectBindingPattern(def.parent)) return;
    const owner = def.parent.parent;
    const field = def.propertyName ? keyName(def.propertyName) : expr.text;
    if (!field) return;
    if (isPanelInput(owner) && roots.has(field)) return field;
    if (constant(owner) && owner.initializer) {
      const base = path(owner.initializer, depth + 1);
      if (base !== undefined) return base ? base + '.' + field : field;
    }
  }

  function resolve(expr: ts.Expression): ts.Expression {
    for (let depth = 0; depth < 12; depth++) {
      if (ts.isParenthesizedExpression(expr)) expr = expr.expression;
      else if (ts.isIdentifier(expr)) {
        const def = binding(expr);
        if (!def || changed.has(def) || !constant(def) || !def.initializer) break;
        expr = def.initializer;
      } else break;
    }
    return expr;
  }

  function literal(expr?: ts.Expression) {
    if (!expr) return;
    const node = resolve(expr);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand)) {
      if (node.operator === ts.SyntaxKind.MinusToken) return -Number(node.operand.text);
      if (node.operator === ts.SyntaxKind.PlusToken) return Number(node.operand.text);
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  }

  function integer(expr: ts.Expression, name: string, min: number, max: number) {
    const n = literal(expr);
    if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max))
      report(expr, name + ' exige um inteiro de ' + min + ' a ' + max + '.');
  }

  function checkPeriod(expr: ts.Expression) {
    const value = literal(expr);
    if (value === undefined) return;
    if (typeof value === 'string') {
      try { minutes(interval(value)); return; } catch { /* advise below */ }
    }
    report(expr, 'Intervalo inválido. Use minutos em texto, "D", "W" ou "M".');
  }

  function field(expr: ts.Node, value: ReturnType<typeof literal>, kind: string, batch: Set<string>) {
    if (value === undefined) return;
    if (typeof value !== 'string' || value.length > 256 || !value.trim()) {
      report(expr, 'Use um campo em texto.', 'sdk.field');
    } else if (kind === 'eagle.history') {
      if (!historyFields.some(f => f === value))
        report(expr, 'Campo de histórico inválido. Use ' + historyFields.join(', ') + '.', 'sdk.field');
    } else {
      try {
        if (!simpleWindow(value)) resolveField(marketFieldName(value));
      } catch (error) {
        report(expr, (error as Error).message, 'sdk.field');
        return;
      }
      if (kind === 'eagle.quotes') {
        try {
          const id = resolveBatchField(value);
          if (id !== 'symbol' && !profileFields.has(id)) batch.add(id);
        } catch {
          report(expr, '“' + value + '” não está disponível nas cotações diárias em lote.', 'sdk.batch', 'warning');
        }
      }
    }
  }

  function fields(expr: ts.Expression, id: string, batch: Set<string>) {
    const node = resolve(expr);
    const max = id === 'eagle.history' ? historyFields.length : 64;
    if (!ts.isArrayLiteralExpression(node)) {
      const value = literal(expr);
      if (id === 'eagle.get' && typeof value === 'string') field(expr, value, id, batch);
      else if (value !== undefined || ts.isObjectLiteralExpression(node))
        report(expr, id + ' espera uma lista de campos' + (id === 'eagle.get' ? ' ou um campo em texto.' : '.'));
      return;
    }
    if (!node.elements.length || node.elements.filter(item => !ts.isSpreadElement(item)).length > max)
      report(node, 'Use de 1 a ' + max + ' campos em ' + id + '.');
    const names = new Set<string>();
    for (const element of node.elements) {
      const value = literal(element);
      field(element, value, id, batch);
      if (typeof value !== 'string') continue;
      if (id === 'eagle.history' && names.has(value)) report(element, 'Campo de histórico repetido “' + value + '”.');
      names.add(value);
    }
  }

  function staticRead(expr: ts.Expression, depth = 0): boolean {
    if (depth > 4) return false;
    if (literal(expr) !== undefined) return true;
    if (ts.isArrayLiteralExpression(expr)) return expr.elements.every(item => staticRead(item, depth + 1));
    return ts.isObjectLiteralExpression(expr) && expr.properties.every(prop =>
      ts.isPropertyAssignment(prop) && keyName(prop.name) && staticRead(prop.initializer, depth + 1));
  }

  // Count a direct map/forEach over a literal list, never assume a loop
  // count for filtered lists, conditional reads or user-defined callbacks.
  function mappedList(call: ts.CallExpression) {
    const parent = call.parent;
    const fn = (ts.isReturnStatement(parent) || ts.isExpressionStatement(parent)) &&
      ts.isBlock(parent.parent) && parent.parent.statements.length === 1 ? parent.parent.parent : parent;
    if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return;
    if (!ts.isCallExpression(fn.parent) || fn.parent.arguments[0] !== fn) return;
    const method = fn.parent.expression;
    if (!ts.isPropertyAccessExpression(method) || !['map', 'forEach'].includes(method.name.text)) return;
    const list = resolve(method.expression);
    if (!ts.isArrayLiteralExpression(list) || list.elements.some(item => ts.isSpreadElement(item) || ts.isOmittedExpression(item))) return;
    const [arg] = call.arguments;
    const usesSymbol = arg && ts.isIdentifier(arg) && binding(arg) === fn.parameters[0] && !!fn.parameters[0];
    return { length: list.elements.length, symbols: usesSymbol ? list.elements.map(literal) : [] };
  }

  const blocks = new Map<ts.Node, { calls: Set<string>; history: Map<string, HistoryDemand>; count: number }>();
  function budget(call: ts.CallExpression, id: string, options: Map<string, ts.Expression>) {
    // Limit comparisons to adjacent execution scopes. Two alternative branches
    // or two callbacks should not be billed to a single execution.
    const mapped = mappedList(call);
    const decl = call.parent;
    const statement = ts.isVariableDeclaration(decl) ? decl.parent.parent : decl;
    if (!mapped && !ts.isVariableStatement(statement) && !ts.isExpressionStatement(statement) && !ts.isReturnStatement(statement)) return;
    const scope = mapped ? call : statement.parent;
    if (!mapped && !ts.isBlock(scope) && !ts.isSourceFile(scope)) return;
    let block = blocks.get(scope);
    if (!block) blocks.set(scope, block = { calls: new Set(), history: new Map(), count: 0 });
    block.count += mapped?.length ?? 1;
    if (block.count === 257 || (mapped && block.count > 256))
      report(call.expression, 'O SDK permite até 256 chamadas por execução. Agrupe os campos.', 'sdk.budget', 'warning');
    if (!dataReads.has(id)) return;
    const args = call.arguments;
    if (id === 'eagle.history') {
      const config = args[1] && resolve(args[1]);
      if (config && (!ts.isObjectLiteralExpression(config) || !config.properties.every(p => p.name && keyName(p.name)))) return;
      const period = options.has('period') ? literal(options.get('period')) : 'D';
      const limit = options.has('limit') ? literal(options.get('limit')) : 200;
      if (typeof period === 'string' && typeof limit === 'number') {
        for (const symbol of mapped?.symbols ?? [literal(args[0])]) {
          if (typeof symbol !== 'string' || !symbol.trim() || symbol.length > 60) continue;
          try { reserveHistory(block.history, { symbol, period: interval(period), limit }); }
          catch (error) {
            report(call.expression, (error as Error).message, 'sdk.budget', 'warning');
            break;
          }
        }
      }
    }
    if (!args.every(arg => staticRead(resolve(arg)))) return;
    const key = id + JSON.stringify(args.map(arg => arg.getText(file)));
    if ((mapped && mapped.length > 1) || block.calls.has(key)) report(call.expression, 'Consulta repetida. Reutilize o resultado de ' + id + '.', 'sdk.reuse', 'info');
    block.calls.add(key);
  }

  function check(call: ts.CallExpression) {
    const id = path(call.expression);
    if (!id || !id.includes('.') || !roots.has(id.split('.')[0])) return;
    const target = ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression;
    const contract = contracts.get(id);
    if (!contract) {
      // Optional invocation tests whether this SDK version has the method.
      if (call.questionDotToken) return;
      const parent = id.slice(0, id.lastIndexOf('.'));
      if (!contracts.has(parent) && !/\.(?:toString|valueOf|hasOwnProperty|constructor|toLocaleString)$/.test(id))
        report(target, 'Método desconhecido “' + id + '”. Consulte o guia do SDK.', 'sdk.method');
      return;
    }
    const args = call.arguments;
    if (args.some(ts.isSpreadElement)) return;
    if (args.length < contract.min || args.length > contract.params.length) {
      report(target, 'Use ' + contract.signature + '.', 'sdk.arity');
      return;
    }
    const before = problems.length;
    const batch = new Set<string>();
    const options = new Map<string, ts.Expression>();
    const [first, second, third] = args;
    if (id === 'eagle.get') fields(second, id, batch);
    if (id === 'eagle.security' || id === 'eagle.securityLowerTF') {
      checkPeriod(second);
      const source = literal(third);
      if (source !== undefined && (typeof source !== 'string' || ![...timeSeries, 'price', 'openTime', 'closeTime'].includes(source)))
        report(third, 'Use OHLCV, price, hl2, hlc3, ohlc4, openTime, closeTime ou {ta, args, output}.', 'sdk.field');
    }
    if (id === 'eagle.quotes' || id === 'eagle.universeInfo') {
      const list = resolve(first), name = literal(first);
      if (ts.isArrayLiteralExpression(list)) {
        if (list.elements.length > MAX_QUOTE_SYMBOLS) report(first, 'Use até 5.000 símbolos.');
        for (const symbol of list.elements) {
          const value = literal(symbol);
          if (value !== undefined && (typeof value !== 'string' || !value.trim() || value.length > 60))
            report(symbol, 'Use um símbolo de até 60 caracteres.');
        }
      } else if (ts.isObjectLiteralExpression(list) || (name !== undefined &&
        (typeof name !== 'string' || !name.trim() || name.length > 256))) report(first, 'Use um nome de universo ou uma lista de símbolos.');
    }
    for (const [i, arg] of args.entries()) {
      const param = contract.params[i].replace(/\?$/, '');
      const value = literal(arg);
      if (param === 'symbol' && (value !== undefined && (typeof value !== 'string' || value.length > 60) ||
          ts.isObjectLiteralExpression(resolve(arg)) || ts.isArrayLiteralExpression(resolve(arg)))) {
        report(arg, 'Use um símbolo em texto. ' + contract.signature);
      }
      if (id.startsWith('ta.')) {
        if (['period', 'left', 'right', 'fast', 'slow', 'signal', 'diLength', 'adxSmoothing', 'atrPeriod'].includes(param))
          integer(arg, param, 1, 5000);
        if (param === 'source' && typeof value === 'string' && !timeSeries.includes(value))
          report(arg, 'Fonte inválida. Use OHLCV, hl2, hlc3, ohlc4 ou uma série.', 'sdk.field');
      }
      if (param !== 'options' || !id.startsWith('eagle.')) continue;
      const obj = resolve(arg);
      if (!ts.isObjectLiteralExpression(obj)) {
        if (value !== undefined || ts.isArrayLiteralExpression(obj)) report(arg,
          id === 'eagle.history' ? 'Use um objeto em eagle.history, por exemplo eagle.history(symbol, { period: "D", limit: 63 }).' :
          'Use um objeto de opções. ' + contract.signature);
        continue;
      }
      const keys = contract.keys ?? searchOptions;
      for (const prop of obj.properties) {
        // A spread or a computed name can overwrite any earlier option.
        if (ts.isSpreadAssignment(prop) || ts.isComputedPropertyName(prop.name)) {
          options.clear();
          continue;
        }
        if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
        const key = keyName(prop.name);
        if (!key) continue;
        if (!keys.includes(key)) report(prop.name, 'Opção inválida “' + key + '”. Use ' + keys.join(', ') + '.', 'sdk.option');
        else options.set(key, ts.isPropertyAssignment(prop) ? prop.initializer : prop.name);
      }
      if ((id === 'eagle.query' || id === 'eagle.scan') && obj === arg && !options.has('fields') &&
        obj.properties.every(prop => prop.name && keyName(prop.name))) report(arg, id + ' exige fields.');
    }
    for (const [key, expr] of options) {
      const value = literal(expr);
      if (key === 'period') checkPeriod(expr);
      if (key === 'fields') fields(expr, id, batch);
      if (key === 'sort') field(expr, value, id, batch);
      if (key === 'limit') integer(expr, key, 1, id === 'eagle.history' ? MAX_HISTORY_LOOKBACK :
        id === 'eagle.stages' ? 260 : id === 'eagle.search' || id === 'eagle.list' ? 100 : 500);
      if (key === 'offset') integer(expr, key, 0, id === 'eagle.search' || id === 'eagle.list' ? Number.MAX_SAFE_INTEGER : 5000);
      if (key === 'order' && value !== undefined && value !== 'asc' && value !== 'desc') report(expr, 'Use "asc" ou "desc" em order.');
      if (key === 'filters') {
        const filter = resolve(expr);
        if (ts.isObjectLiteralExpression(filter)) {
          for (const prop of filter.properties) {
            if (prop.name) field(prop.name, keyName(prop.name), id, batch);
          }
        } else if (value !== undefined || ts.isArrayLiteralExpression(filter)) report(expr, 'Use um objeto em filters.');
      }
    }
    if (id === 'eagle.quotes') {
      const symbols = resolve(first);
      const size = ts.isArrayLiteralExpression(symbols) ? new Set(symbols.elements.map(literal).filter(s => typeof s === 'string')).size : 0;
      if (batch.size > MAX_QUOTE_FIELDS || size * batch.size > MAX_QUOTE_VALUES)
        report(target, 'A projeção pode ultrapassar 32 campos ou 120.000 valores. Reduza a seleção.', 'sdk.budget', 'warning');
    }
    if (problems.length === before && id.startsWith('eagle.') && id !== 'eagle.component' && !id.startsWith('eagle.events.'))
      budget(call, id, options);
  }
  const calls: ts.CallExpression[] = [];
  // Iteration exposes the elements by reference. Keep the list itself
  // available for the literal ticker count in mappedList.
  function exposeElements(expression: ts.Expression) {
    const list = resolve(expression);
    if (ts.isArrayLiteralExpression(list)) for (const item of list.elements) mutable.add(item);
  }
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      calls.push(node);
      const callee = node.expression;
      if (!contracts.has(path(callee) ?? '')) for (const arg of node.arguments) mutable.add(arg);
      if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
        const method = ts.isPropertyAccessExpression(callee) ? callee.name.text : literal(callee.argumentExpression);
        if (typeof method !== 'string') mutable.add(callee.expression);
        else if (/^(push|pop|shift|unshift|splice|fill|copyWithin|sort|reverse)$/.test(method)) markChanged(callee.expression);
        else if (method === 'assign' && node.arguments[0]) markChanged(node.arguments[0]);
        else if (/^(forEach|map|flatMap|filter|reduce|reduceRight|find|findLast|findIndex|findLastIndex|some|every)$/.test(method)) {
          exposeElements(callee.expression);
        }
      }
    } else if (ts.isForOfStatement(node)) {
      exposeElements(node.expression);
    } else if (ts.isNewExpression(node)) {
      for (const arg of node.arguments ?? []) mutable.add(arg);
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      markChanged(node.left);
      if (node.operatorToken.kind === ts.SyntaxKind.EqualsToken) mutable.add(node.right);
    } else if (ts.isDeleteExpression(node)) markChanged(node.expression);
    else if (ts.isPostfixUnaryExpression(node) || (ts.isPrefixUnaryExpression(node) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken))) markChanged(node.operand);
    ts.forEachChild(node, visit);
  }
  visit(file);
  // Iterating the growing set also visits aliases once, even in cyclic chains.
  for (const node of mutable) traceMutable(node);
  for (const call of calls) {
    if (problems.length > 100) break;
    check(call);
  }
  return problems;
}
