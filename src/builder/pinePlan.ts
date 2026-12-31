import { fail, palette, rgb, withTransparency, type Parameter, type PlotOptions } from './pine.ts';
import { isSeriesView, seriesViews, windowLength, type Widget } from './panel.ts';

export type Node = {
  id: number; op: string; args: Node[]; name?: string; keys?: string[];
  value?: string | number | boolean | null; decimal?: boolean; color?: boolean;
};
export type Statement = {
  line: number; kind: string; expr?: Node; name?: string; type?: string; persistent?: boolean;
  end?: Node; step?: Node; body?: Statement[]; otherwise?: Statement[]; index?: number; names?: string[];
};
export type Plan = {
  body: Statement[]; functions: Map<string, { params: string[]; types: string[]; defaults: (Node | undefined)[]; body: Statement[] }>; history: Set<string>;
  types: Map<string, { name: string; type: string; initial: Node }[]>;
  dynamic: boolean;
  fills: { from: number; to: number }[];
  outputs: (PlotOptions & { label: string; widget?: Widget; horizontal?: boolean; histogram?: true })[];
  panel: boolean; overlay: boolean; title?: string; inputs: Parameter[];
  limits?: { box: number; line: number; label: number };
  timeframe?: { period: string; gaps: boolean };
};

const precedence = new Map(Object.entries({
  or: 1, and: 2, '==': 3, '!=': 3, '>': 4, '<': 4, '>=': 4, '<=': 4,
  '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
}));
const types = new Set(['bool', 'int', 'float', 'color', 'string', 'box', 'line', 'linefill', 'label', 'table', 'array']);
const assignments = new Set(['=', ':=', '+=', '-=', '*=', '/=', '%=']);
const variables = new Set(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'bar_index', 'time', 'time_close',
  'last_bar_index', 'barstate.isfirst', 'barstate.islast', 'barstate.isconfirmed', 'barstate.ishistory',
  'barstate.isrealtime', 'barstate.islastconfirmedhistory', 'ta.tr', 'ta.obv']);
const arrays = new Set('push pop shift unshift size get set remove clear sum avg max min first last includes indexof insert copy stdev variance sort sort_indices reverse'.split(' '));
const maps = new Set('put put_all get contains keys values size remove clear copy'.split(' '));
const panelCalls = new Set(['metric','card','gauge','ranking','watchlist','scatter',...Object.keys(seriesViews)]);
const builtins = new Set((
  'indicator panel plot hline plotshape barcolor fill card gauge metric alertcondition nz na int float bool str.tostring color.new ' +
  'math.min math.max math.abs math.floor math.ceil math.round math.pow math.sqrt math.sum ' +
  'ta.atr ta.tr ta.sma ta.ema ta.rma ta.rsi ta.roc ta.change ta.lowest ta.highest ta.crossover ta.crossunder ta.cross ta.sum ta.stdev ' +
  'input input.int input.float input.bool input.source input.string input.color input.enum ' +
  'ta.linreg ta.wma ta.vwma ta.correlation color.rgb label.set_xy label.set_text linefill.new linefill.delete request.security ' +
  'ta.macd ta.bb ta.bbw ta.pivothigh ta.pivotlow input.timeframe bgcolor table.merge_cells ' +
  'ta.dmi ta.supertrend ta.kc ta.kcw ta.stoch ta.wpr ta.cmo ta.mfi ta.cci ta.hma ta.highestbars ta.lowestbars ' +
  'ta.range ta.variance ta.dev ta.swma ta.rising ta.falling ' +
  'input.symbol request.security_lower_tf timeframe.in_seconds ta.barssince ta.valuewhen ta.cum ta.mom ' +
  'box.get_left box.get_right box.get_top box.get_bottom ' +
  'array.new array.from box.new box.delete line.new line.delete label.new label.delete table.new table.cell ' +
  'box.set_text box.set_text_color box.set_text_size box.set_text_halign box.set_text_valign box.set_extend ' +
  'box.set_bgcolor box.set_border_color box.set_border_width box.set_border_style box.set_right'
).split(' '));
const identifier = /^[a-zA-Z_]\w*$/;
const signatures = new Map([
  ['ta.bb', ['series', 'length', 'mult']],
  ['ta.bbw', ['series', 'length', 'mult']],
  ['ta.macd', ['source', 'fastlen', 'slowlen', 'siglen']],
  ['ta.pivothigh', ['source', 'leftbars', 'rightbars']],
  ['ta.pivotlow', ['source', 'leftbars', 'rightbars']],
  ['ta.dmi',['diLength','adxSmoothing']],
  ['ta.supertrend',['factor','atrPeriod']],
  ['ta.kc',['series','length','mult','useTrueRange']],
  ['ta.kcw',['series','length','mult','useTrueRange']],
  ['ta.stoch',['source','high','low','length']],
  ['ta.mfi',['series','length']],
  ['ta.cmo',['series','length']],
  ['ta.wpr',['length']],
  ['ta.variance',['source','length','biased']],
  ['ta.swma',['source']],
]);
for (const name of ['ta.hma','ta.highestbars','ta.lowestbars','ta.cci','ta.dev','ta.range','ta.rising','ta.falling']) {
  signatures.set(name,['source','length']);
}

type Row = { line: number; indent: number; tokens: string[] };
export function rowsOf(code: string) {
  const rows: Row[] = [];
  let depth = 0, continued = false, budget = 24000;
  for (const [i, raw] of code.split('\n').entries()) {
    const tokens = raw.match(/\/\/.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[a-fA-F0-9]+|[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*|\d+(?:\.\d*|\b)|\.\d+|=>|[:+\-*/%!<>=]=|\S/g) ?? [];
    if (tokens.at(-1)?.startsWith('//')) tokens.pop();
    if (!tokens.length) continue;
    if ((budget -= tokens.length) < 0) fail('Limite de 24.000 tokens.');
    if (!depth && !continued) rows.push({ line: i + 1, indent: raw.match(/^\s*/)![0].replaceAll('\t', '    ').length, tokens: [] });
    const row = rows.at(-1)!;
    row.tokens.push(...tokens);
    if (row.tokens.length > 512) fail('Linha ' + row.line + ' · Instrução longa demais.');
    for (const t of tokens) {
      if (t === '(' || t === '[') depth++;
      if (t === ')' || t === ']') depth--;
      if (depth < 0) fail('Linha ' + (i + 1) + ' · Fechamento inesperado.');
    }
    const last = tokens.at(-1)!;
    continued = last === '?' || last === ':' || precedence.has(last);
  }
  if (depth) fail('Linha ' + rows.at(-1)!.line + ' · Confira os parênteses e colchetes.');
  return rows;
}

export function parsePine(code: string): Plan {
  const rows = rowsOf(code);
  const plan: Plan = { body: [], functions: new Map(), history: new Set(), outputs: [], inputs: [], fills: [], panel: false, overlay: false,
    types: new Map(), dynamic: /^\s*\/\/@version=6\s*$/m.test(code) };
  const isType = (name: string) => types.has(name) || name === 'matrix' || name === 'map' || plan.types.has(name);
  const itemType = (name:string) => isType(name) && !['map','array','matrix'].includes(name);
  let at = 0, serial = 0, line = 1, drawings = false, paintsBars = false;
  const scopes = [new Set<string>()];
  const constants = new Map<string, Node>();
  const groupTitles = new Map<string, Node>();
  const immutable = new Set<string>();
  const enums = new Map<string, string[]>();
  const plotRefs = new Map<string, number>();
  let levels = 0;
  const known = (name: string) => scopes.some(s => s.has(name));
  const node = (op: string, args: Node[] = []): Node => ({ id: ++serial, op, args });
  const constant = (value: Node['value']): Node => ({ ...node('literal'), value });
  function declare(name: string) {
    if (!identifier.test(name) || variables.has(name) || scopes.at(-1)!.has(name)) fail('Nome inválido ou repetido “' + name + '”.');
    scopes.at(-1)!.add(name);
  }
  function block(indent: number, loop: boolean): Statement[] {
    if (scopes.length > 32) fail('Blocos muito profundos.');
    const body: Statement[] = [];
    while (at < rows.length && rows[at].indent >= indent) {
      const row = rows[at++];
      line = row.line;
      if (row.indent !== indent) fail('Recuo inesperado.');
      const t = row.tokens;
      let pos = 0;
      const peek = () => t[pos];
      const accept = (s: string) => {
        if (peek() !== s) return false;
        pos++;
        return true;
      };
      function take(expected?: string) {
        const s = t[pos++];
        if (!s || (expected && s !== expected)) fail(expected ? 'Esperado “' + expected + '”.' : 'Expressão incompleta.');
        return s;
      }
      function done() {
        accept(';');
        if (pos !== t.length) fail('Trecho inesperado “' + peek() + '”.');
      }
      function nested(names: string[] = [], inLoop = loop) {
        done();
        if (!rows[at] || rows[at].indent <= indent) fail('Adicione um bloco com recuo.');
        scopes.push(new Set());
        names.forEach(declare);
        const result = block(rows[at].indent, inLoop);
        scopes.pop();
        return result;
      }
      function mapTypes() {
        take('<');
        const key = take();
        take(',');
        const item = take();
        take('>');
        if (!['int','float','bool','string','color'].includes(key) || !itemType(item)) fail('Tipos de mapa inválidos.');
        return key+','+item;
      }
      function readType() {
        let type = take();
        if (!isType(type)) fail('Tipo desconhecido “' + type + '”.');
        if (type === 'map') return 'map<' + mapTypes() + '>';
        if ((type === 'array' || type === 'matrix') && accept('<')) {
          const item = take();
          if (!itemType(item)) fail('Tipo de elemento inválido.');
          take('>');
          type += '<' + item + '>';
        } else if (accept('[')) {
          take(']');
          type = 'array<' + type + '>';
        }
        return type;
      }
      function member(base: Node, name: string) {
        if (!identifier.test(name)) fail('Nome de campo inválido.');
        return { ...node('member', [base]), name };
      }
      function reference(parts: string[]) {
        return parts.slice(1).reduce<Node>((base, field) => member(base, field), { ...node('name'), name: parts[0] });
      }
      function argumentsOf(args: Node[], keys: string[], depth: number) {
        if (accept(')')) return;
        do {
          const key = t[pos + 1] === '=' && identifier.test(peek()) ? take() : '';
          if (key) {
            take('=');
            if (keys.includes(key)) fail('Parâmetro repetido “' + key + '”.');
          } else if (keys.at(-1)) fail('Informe o nome do parâmetro.');
          args.push(expr(0,depth+1));
          keys.push(key);
        } while (accept(','));
        take(')');
      }
      function expr(min = 0, depth = 0): Node {
        if (depth > 48) fail('Expressão muito profunda.');
        const sub = (rank = 0) => expr(rank, depth + 1);
        let token = take();
        let left: Node;
        if (token === '(') { left = sub(); take(')'); }
        else if (['not', '-', '+'].includes(token)) left = node('unary' + token, [sub(7)]);
        else if (token === '[') {
          const values: Node[] = [];
          if (!accept(']')) { do { values.push(sub()); } while (accept(',')); take(']'); }
          left = node('list', values);
        } else if (token.startsWith('"') || token.startsWith("'")) {
          const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"' };
          left = constant(token.startsWith('"') ? JSON.parse(token) :
            token.slice(1, -1).replace(/\\([nrt\\'"])/g, (_, key: string) => escapes[key]));
        } else if (/^(?:\d|\.\d)/.test(token)) {
          if (!Number.isFinite(Number(token))) fail('Número inválido.');
          left = constant(Number(token));
          if (token.includes('.')) left.decimal = true;
        } else if (/^#([\da-f]{6}|[\da-f]{8})$/i.test(token)) left = { ...constant(token), color: true };
        else if (token === 'true' || token === 'false') left = constant(token === 'true');
        else if (token === 'na' && peek() !== '(') left = constant(null);
        else {
          if (token === 'map.new') token += '<'+mapTypes()+'>';
          if (peek() === '(' && ['sma','ema','max','min','change'].includes(token) && !plan.functions.has(token))
            token = ({sma:'ta.sma',ema:'ta.ema',max:'ta.highest',min:'ta.lowest',change:'ta.roc'} as Record<string,string>)[token];
          if (token.startsWith('matrix.new_')) fail('Use matrix.new<tipo>().');
          if ((token === 'array.new' || token === 'matrix.new') && accept('<')) {
            const type = take();
            if (!itemType(type)) fail('Tipo de elemento inválido.');
            take('>');
            token += '_' + type;
          }
          if (accept('(')) {
            const parts = token.split('.');
            const method = parts.length > 1 && known(parts[0]);
            const collection = parts.length === 2 && (parts[0] === 'matrix' || (parts[0] === 'array' && arrays.has(parts[1])) ||
              (parts[0] === 'map' && (maps.has(parts[1]) || token.startsWith('map.new<'))));
            const construct = parts.length === 2 && plan.types.has(parts[0]) && ['new','copy'].includes(parts[1]);
            if (!builtins.has(token) && !panelCalls.has(token) && !method && !collection && !construct && !plan.functions.has(token) &&
              !(token.startsWith('array.new_') && itemType(token.slice(10)))) fail('Função desconhecida “' + token + '”.');
            const args: Node[] = [];
            const keys: string[] = [];
            if (method) {
              args.push(reference(parts.slice(0,-1)));
              keys.push('');
              token = '@' + parts.at(-1);
            }
            argumentsOf(args,keys,depth);
            if (/^(box|line|label|table)\.new$/.test(token) || token === 'plotshape') drawings = true;
            if (['alertcondition', 'plotshape', 'barcolor'].includes(token) && indent) fail('Declare ' + token + ' no escopo global.');
            if (token === 'barcolor') {
              const params = ['color', 'offset', 'editable', 'show_last', 'title', 'display'];
              const names = keys.map((key, i) => key || params[i]);
              if (!names.includes('color') || names.some(key => !params.includes(key)) || new Set(names).size !== names.length)
                fail('Confira os parâmetros de barcolor.');
              paintsBars = true;
            }
            if (token === 'plotshape' && (keys.filter(key => !key).length > 10 || keys.some(key => key &&
              !['series', 'title', 'style', 'location', 'color', 'offset', 'text', 'textcolor', 'editable', 'size'].includes(key)))) {
              fail('Opção de plotshape sem suporte.');
            }
            if (token === 'box.new' && args.length < 4) fail('Caixas exigem quatro coordenadas.');
            if (token === 'bgcolor') {
              if (indent) fail('Declare bgcolor no escopo global.');
              drawings = true;
            }
            const signature = signatures.get(token);
            if (signature) {
              const implicit=(token.startsWith('ta.pivot') || token==='ta.highestbars' || token==='ta.lowestbars')
                && args.length===signature.length-1;
              const omitted=(token==='ta.variance' || token==='ta.kc' || token==='ta.kcw') && args.length===signature.length-1;
              const names = implicit ? signature.slice(1) : omitted ? signature.slice(0,-1) : signature;
              if (args.length !== names.length) fail('Confira os parâmetros de ' + token + '.');
              const ordered = names.map((name, i) => {
                const index = keys.indexOf(name);
                if (index >= 0) return args[index];
                if (!keys[i]) return args[i];
                return fail('Falta o parâmetro ' + name + ' em ' + token + '.');
              });
              if (new Set(keys.map((key, i) => key || names[i])).size !== names.length) fail('Parâmetro duplicado em ' + token + '.');
              args.splice(0, args.length, ...ordered);
              keys.fill('');
            }
            if (keys.some(Boolean) && (token.startsWith('ta.') || token.startsWith('math.'))) {
              fail('Use argumentos posicionais em ' + token + '.');
            }
            if (token === 'color.rgb' && keys.some(Boolean)) fail('Use argumentos posicionais em color.rgb.');
            if (token === 'input' && (!args.length || (keys[0] && !keys.includes('defval')) ||
              (!keys[0] && keys.includes('defval')))) fail('Informe um valor inicial em input.');
            if (token === 'color.new' && (keys.some(Boolean) || args.length !== 2)) fail('Use cor e transparência em color.new.');
            left = token === 'color.new' && args.every(arg => arg.op === 'literal')
              ? { ...constant(withTransparency(args[0].value, args[1].value)), color: true }
              : token === 'color.rgb' && args.every(arg => arg.op === 'literal')
              ? { ...constant(rgb(args.map(arg => arg.value))), color: true }
              : { ...node('call', args), name: token, keys };
            if (token === 'request.security' || token === 'request.security_lower_tf') {
              const lower = token === 'request.security_lower_tf';
              const names = ['symbol', 'timeframe', 'expression', ...(lower ? ['ignore_invalid_symbol'] : ['gaps','lookahead','ignore_invalid_symbol'])];
              if (args.length > names.length + Number(lower) || keys.some((key, i) => key && (!(names.includes(key) || (lower && key === 'ignore_invalid_timeframe')) ||
                keys.slice(0, i).some((prev, n) => (prev || names[n]) === key)))) fail('Parâmetros inválidos em request.security.');
              if (lower && !keys[4] && args.length > 4) fail('Use ignore_invalid_timeframe por nome.');
              const symbol = field(left, 0, 'symbol') ?? fail('Falta o ativo da consulta.');
              const tf = field(left, 1, 'timeframe') ?? fail('Falta o intervalo em request.security.');
              const expression = field(left, 2, 'expression') ?? fail('Falta a expressão em request.security.');
              function verifyScope(arg: Node) {
                if (arg.op === 'name' && scopes.slice(1).some(scope=>scope.has(arg.name!)))
                  fail('A expressão da consulta não pode depender da variável local “' + arg.name + '”. Use-a no símbolo ou intervalo.');
                arg.args.forEach(verifyScope);
              }
              if (plan.dynamic && indent) verifyScope(expression);
              const option = (i: number) => {
                const arg = field(left, i, names[i]);
                if (!arg || arg.name === 'barmerge.' + names[i] + '_off') return false;
                if (arg.name !== 'barmerge.' + names[i] + '_on') fail('Opção inválida em ' + names[i] + '.');
                return true;
              };
              const ignoreSymbol = field(left, lower ? 3 : 5, 'ignore_invalid_symbol') ?? constant(false);
              const ignoreInterval = field(left, -1, 'ignore_invalid_timeframe') ?? constant(false);
              left = node(lower ? 'intrabar' : 'security', [tf, expression, constant(!lower && option(3)),
                constant(!lower && option(4)), symbol, ignoreSymbol, ignoreInterval]);
            }
          } else if (constants.has(token)) left = constants.get(token)!;
          else if (token === 'order.ascending' || token === 'order.descending') left = constant(token);
          else if (/^(syminfo\.(tickerid|ticker|prefix)|timeframe\.(period|multiplier|isminutes|isintraday|isdaily|isweekly|ismonthly|isdwm|isseconds|isticks)|barmerge\.(gaps|lookahead)_(on|off))$/.test(token)) left = { ...node('context'), name: token };
          else if (variables.has(token) || known(token)) left = { ...node('name'), name: token };
          else if (known(token.split('.')[0])) left = reference(token.split('.'));
          else if (token.startsWith('color.') && palette.has(token.slice(6))) left = { ...constant(palette.get(token.slice(6))), color: true };
          else if (/^(size|text|position|extend|yloc|xloc|label|line|format|plot|hline|display|location|shape)\.\w+$/.test(token)) left = constant(token);
          else fail('Nome desconhecido “' + token + '”.');
        }
        while (peek() === '[' || peek() === '.') {
          if (accept('[')) {
            if (left.op === 'name') plan.history.add(left.name!);
            left = node('history', [left, sub()]);
            take(']');
          } else {
            take('.');
            const path = take().split('.');
            if (!path.every(name => identifier.test(name))) fail('Campo inválido.');
            const call = accept('(');
            const method = call ? path.pop() : undefined;
            for (const field of path) left = member(left,field);
            if (method) {
              const args = [left], keys = [''];
              argumentsOf(args, keys, depth);
              left = { ...node('call',args), name:'@'+method, keys };
            }
          }
        }
        while ((precedence.get(peek()) ?? 0) > min) {
          const op = take();
          left = node(op, [left, sub(precedence.get(op))]);
        }
        if (!min && accept('?')) {
          const yes = sub();
          take(':');
          left = node('?', [left, yes, sub()]);
        }
        return left;
      }

      const stmt = (kind: string, fields: Partial<Statement> = {}): Statement => ({ line: row.line, kind, ...fields });
      function branch(depth: number): Statement {
        if (depth > 32) fail('Muitos blocos else if.');
        const condition = expr();
        const yes = nested();
        let otherwise: Statement[] = [];
        const next = rows[at];
        if (next?.indent === indent && next.tokens[0] === 'else') {
          at++;
          line = next.line;
          t.splice(0, t.length, ...next.tokens);
          pos = 1;
          otherwise = accept('if') ? [branch(depth + 1)] : nested();
        }
        return stmt('if', { expr: condition, body: yes, otherwise });
      }
      if (accept('if')) { body.push(branch(0)); continue; }
      if (accept('while')) {
        const condition = expr();
        body.push(stmt('while', { expr: condition, body: nested([], true) }));
        continue;
      }
      if (accept('for')) {
        const pair = accept('[');
        const name = take();
        if (pair || peek() === 'in') {
          const names = [name];
          if (pair) { take(','); names.push(take()); take(']'); }
          take('in');
          const source = expr();
          body.push(stmt('each', { names, expr:source, body:nested(names.filter(n=>n!=='_'),true) }));
          continue;
        }
        take('=');
        const start = expr();
        take('to');
        const end = expr();
        const step = accept('by') ? expr() : undefined;
        body.push(stmt('for', { name, expr: start, end, step, body: nested([name], true) }));
        continue;
      }
      if (peek() === 'break' || peek() === 'continue') {
        if (!loop) fail('Use break ou continue dentro de um laço.');
        body.push(stmt(take()));
        done();
        continue;
      }
      function switchValue() {
        const selector = expr();
        done();
        const level = rows[at]?.indent;
        if (!(level > indent)) fail('Faltam opções em switch.');
        const cases: Node[] = [];
        while (rows[at]?.indent === level) {
          const option = rows[at++];
          line = option.line;
          t.splice(0, t.length, ...option.tokens);
          pos = 0;
          cases.push(peek() === '=>' ? node('default') : expr());
          take('=>');
          cases.push(expr());
          done();
        }
        return node('switch', [selector, ...cases]);
      }
      if (accept('switch')) {
        body.push(stmt('eval', { expr: switchValue() }));
        continue;
      }
      if (accept('type')) {
        const name = take();
        done();
        if (indent || !identifier.test(name) || isType(name) || known(name) || ['ta','input','math','request'].includes(name)) fail('Tipo inválido ou duplicado.');
        const level = rows[at]?.indent;
        if (!(level > indent)) fail('Tipo sem campos.');
        const fields: { name: string; type: string; initial: Node }[] = [];
        plan.types.set(name, fields);
        while (rows[at]?.indent === level) {
          const field = rows[at++];
          line = field.line;
          t.splice(0, t.length, ...field.tokens);
          pos = 0;
          const type = readType(), key = take();
          if (fields.length >= 100 || !identifier.test(key) || fields.some(f => f.name === key)) fail('Campo inválido ou repetido. Use até 100 campos.');
          const initial = accept('=') ? expr() : constant(type === 'bool' ? false : null);
          if (initial.op !== 'literal' && !(['unary-','unary+'].includes(initial.op) && initial.args[0].op === 'literal'))
            fail('Use um valor literal como padrão de campo.');
          done();
          fields.push({ name:key, type, initial });
        }
        continue;
      }
      const method = accept('method');
      if (method || (t[1] === '(' && t.includes('=>'))) {
        if (indent) fail('Declare funções no escopo global.');
        const name = take();
        if (!identifier.test(name) || builtins.has(name)) fail('Nome de função inválido ou repetido.');
        take('(');
        const params: string[] = [];
        const paramTypes: string[] = [];
        const defaults: (Node | undefined)[] = [];
        let receiver = '';
        if (!accept(')')) {
          do {
            const type = isType(peek()) && (identifier.test(t[pos+1]) || ['<','['].includes(t[pos+1])) ? readType() : '';
            if (!params.length && method) receiver = type;
            paramTypes.push(type);
            params.push(take());
            defaults.push(accept('=') ? expr() : undefined);
          } while (accept(','));
          take(')');
        }
        if (method && (!receiver || defaults[0])) fail('O primeiro parâmetro de method exige um tipo.');
        const key = method ? receiver + '.' + name : name;
        if (plan.functions.has(key)) fail('Função ou método repetido.');
        take('=>');
        let instructions: Statement[];
        if (peek()) {
          scopes.push(new Set());
          params.forEach(declare);
          instructions = [stmt('eval', { expr: expr() })];
          scopes.pop();
          done();
        } else instructions = nested(params);
        plan.functions.set(key, { params, types:paramTypes, defaults, body: instructions });
        continue;
      }
      if (accept('enum')) {
        const name = take();
        done();
        if (indent || !identifier.test(name) || enums.has(name)) fail('Declare enum no escopo global com nome único.');
        const level = rows[at]?.indent;
        if (!(level > indent)) fail('Enum sem opções.');
        const members: string[] = [];
        while (rows[at]?.indent === level) {
          const option = rows[at++];
          const member = option.tokens[0];
          const key = name + '.' + member;
          if (!identifier.test(member) || constants.has(key)) fail('Opção de enum inválida ou repetida.');
          if (option.tokens.length !== 1 && (option.tokens.length !== 3 || option.tokens[1] !== '=' ||
            !/^["']/.test(option.tokens[2]))) fail('Título de enum inválido.');
          members.push(key);
          constants.set(key, constant(key));
        }
        enums.set(name, members);
        continue;
      }
      let plotBinding: string | undefined;
      if (peek() === '[' && t[t.indexOf(']') + 1] === '=') {
        take('[');
        const names: string[] = [];
        do { names.push(take()); } while (accept(','));
        take(']');
        take('=');
        const value = expr();
        done();
        if (names.length > 32) fail('Use até 32 elementos em uma tupla.');
        if (['ta.bb', 'ta.macd','ta.dmi','ta.kc'].includes(value.name ?? '') && names.length !== 3) fail('São esperadas três saídas.');
        if (value.name==='ta.supertrend' && names.length!==2) fail('São esperadas duas saídas.');
        for (const name of names) if (name !== '_') declare(name);
        body.push(stmt('tuple', { names, expr: value }));
        continue;
      }
      if (t[1] === '=' && (t[2] === 'plot' || t[2] === 'hline') && t[3] === '(') {
        plotBinding = take();
        take('=');
      }
      const fixed = accept('const');
      const persistent = accept('var');
      let type: string | undefined;
      if (isType(peek()) && (identifier.test(t[pos + 1]) || t[pos + 1] === '<' || t[pos + 1] === '[')) {
        type = readType();
      }
      if (assignments.has(t[pos + 1])) {
        const name = take(), kind = take();
        if (kind !== '=' && (!known(name.split('.')[0]) || persistent || fixed || type || immutable.has(name))) fail('Atribuição inválida a “' + name + '”.');
        const value = accept('switch') ? switchValue() : expr();
        done();
        if (kind === '=') declare(name);
        if (!indent && kind === '=' && typeof value.value === 'string') groupTitles.set(name, value);
        if (fixed) {
          if (indent || persistent) fail('Declare const no escopo global.');
          immutable.add(name);
          if (value.op === 'literal') constants.set(name, value);
        }
        if (value.op === 'call' && (value.name === 'input' || value.name?.startsWith('input.'))) {
          if (indent) fail('Declare parâmetros no escopo global.');
          const group = value.keys!.indexOf('group');
          const title = groupTitles.get(value.args[group]?.name ?? '');
          if (title) value.args[group] = title;
          readParameter(value, row.line, name, plan.inputs, enums);
        }
        body.push(stmt(kind, { expr: value, name, type, persistent }));
        continue;
      }
      if (type || persistent || fixed) fail('Falta declarar a variável.');
      const value = expr();
      done();
      const name = value.op === 'call' ? value.name : undefined;
      if (name === 'indicator' || name === 'panel') {
        if (indent || plan.title || body.some(statement => !immutable.has(statement.name ?? ''))) fail('Declare o título uma vez no início do script.');
        plan.title = textOf(field(value, 0, 'title'));
        if (plan.title.length > 80) fail('O título aceita até 80 caracteres.');
        plan.panel = name === 'panel';
        const dynamic = field(value,-1,'dynamic_requests');
        if (dynamic && typeof dynamic.value !== 'boolean') fail('Use true ou false em dynamic_requests.');
        if (dynamic) plan.dynamic = dynamic.value === true;
        const overlay = field(value, 2, 'overlay');
        if (overlay && typeof overlay.value !== 'boolean') fail('Use true ou false em overlay.');
        const timeframe = field(value, -1, 'timeframe');
        if (timeframe && timeframe.value !== '') {
          if (plan.panel || typeof timeframe.value !== 'string') fail('Use intervalo fixo em texto em indicator.');
          const gaps = field(value, -1, 'timeframe_gaps');
          if (gaps && typeof gaps.value !== 'boolean') fail('Use true ou false em timeframe_gaps.');
          plan.timeframe = { period: timeframe.value, gaps: gaps?.value !== false };
        }
        plan.overlay = overlay?.value === true;
        const limit = (key: string) => {
          const arg = field(value, -1, key);
          if (!arg) return 50;
          const n = numberOf(arg);
          if (!Number.isInteger(n) || n < 1 || n > 500) fail('Limite de desenhos entre 1 e 500.');
          return n;
        };
        plan.limits = { box: limit('max_boxes_count'), line: limit('max_lines_count'), label: limit('max_labels_count') };
        continue;
      }
      if (name && (name === 'plot' || name === 'hline' || panelCalls.has(name))) {
        const horizontal = name === 'hline';
        const panel = name !== 'plot' && !horizontal;
        if (indent || ((plan.title || plan.outputs.length) && plan.panel !== panel)) fail('Separe as saídas de gráfico e painel no escopo global.');
        plan.panel = panel;
        const index = plan.outputs.length;
        if (horizontal ? levels >= 4 : index - levels >= (panel ? 8 : 4)) fail('Limite de saídas excedido.');
        const title = field(value, panel ? 0 : 1, 'title');
        const label = title && title.value !== '' ? textOf(title) : horizontal ? 'Nível ' + (levels + 1) : 'Série ' + (index - levels + 1);
        let series = field(value, panel ? 1 : 0, horizontal ? 'price' : 'series') ?? fail('Falta a série.');
        const output: Plan['outputs'][number] = { label, title: label };
        if (!panel) {
          const allowed = horizontal ? ['price', 'title', 'color', 'linestyle', 'linewidth', 'editable', 'display']
            : ['series', 'title', 'color', 'linewidth', 'style', 'display', 'editable', 'force_overlay', 'linestyle'];
          if (value.args.filter((_, n) => !value.keys![n]).length > (horizontal ? 7 : 5) ||
            value.keys!.some(k => k && !allowed.includes(k))) fail('Opção de ' + name + ' não suportada.');
          if (horizontal) {
            levels++;
            output.horizontal = true;
            output.style = 'line';
            output.width = 1;
          }
          const lineStyle = field(value, horizontal ? 3 : -1, 'linestyle');
          if (lineStyle) {
            const prefix = horizontal ? 'hline.style_' : 'plot.linestyle_';
            if (lineStyle.value === prefix + 'dashed') output.lineStyle = 'dashed';
            else if (lineStyle.value === prefix + 'dotted') output.lineStyle = 'dotted';
            else if (lineStyle.value !== prefix + 'solid') fail('Estilo de linha sem suporte.');
          }
          const force = field(value, -1, 'force_overlay');
          if (force && force.value !== false && !(force.value === true && plan.overlay)) fail('Use overlay=true no indicador para forçar sobreposição.');
          const display = field(value, horizontal ? 6 : -1, 'display');
          if (display && !['display.none', 'display.all'].includes(String(display.value))) fail('Use display.none ou display.all.');
          if (display?.value === 'display.none') output.hidden = true;
          const width = field(value, horizontal ? 4 : 3, 'linewidth');
          if (width) {
            output.width = Number(width.value);
            if (!Number.isInteger(output.width) || output.width < 1 || output.width > 5) fail('Espessura de 1 a 5.');
          }
          const style = horizontal ? undefined : field(value, 4, 'style')?.value;
          if (style === 'plot.style_histogram') {
            output.style = 'bars';
            output.histogram = true;
          } else if (style === 'plot.style_columns') output.style = 'bars';
          else if (style === 'plot.style_area') output.style = 'area';
          else if (style === 'plot.style_circles') output.style = 'circles';
          else if (style === 'plot.style_linebr') output.breakGaps = true;
          else if (style && style !== 'plot.style_line') fail('Estilo de plot sem suporte.');
        } else if (name === 'ranking' || name === 'watchlist') {
          if (value.keys!.some(Boolean)) fail('Use argumentos posicionais na tabela.');
          if (name === 'ranking' ? value.args.length !== 3 : value.args.length < 4 || value.args.length > 12 || value.args.length % 2)
            fail('Use ranking com rótulos e valores, ou watchlist com rótulos e 1 a 5 pares de título e valores.');
          const columns = name === 'ranking' ? ['Valor'] : value.args.filter((_,i)=>i>=2 && i%2===0).map(textOf);
          output.widget = {kind:name, columns};
          plan.outputs.push(output);
          const data = name === 'ranking' ? value.args.slice(1) : value.args.filter((_,i)=>i%2===1);
          body.push(stmt('panelRows',{index,expr:node('columns',data)}));
          continue;
        } else if (name === 'scatter') {
          if (value.keys!.some(Boolean) || value.args.length < 3 || value.args.length > 4)
            fail('Use scatter com título, série X, série Y e janela opcional.');
          output.widget = {kind:name,length:windowLength(value.args[3] ? numberOf(value.args[3]) : 40)};
          plan.outputs.push(output);
          body.push(stmt('scatter',{index,expr:series,end:value.args[2]}));
          continue;
        } else if (isSeriesView(name)) {
          if (value.keys!.some(Boolean) || value.args.length > 3) fail('Use título, série e janela opcional.');
          output.widget = {kind:name,length:windowLength(value.args[2] ? numberOf(value.args[2]) : 40)};
        } else if (name === 'gauge') {
          const min = numberOf(value.args[2]), max = numberOf(value.args[3]);
          if (min >= max || !Number.isFinite(max-min) || value.args.length !== 4) fail('Intervalo de gauge inválido.');
          output.widget = { kind: 'gauge', min, max };
        } else if (series.op === '?' && typeof series.args[1].value === 'string') {
          if (series.args[0].op === 'name' && variables.has(series.args[0].name!) &&
            !series.args[0].name!.startsWith('barstate.')) fail('Use uma comparação antes de “?”.');
          output.widget = { kind: 'status', yes: textOf(series.args[1]), no: textOf(series.args[2]) };
          series = series.args[0];
        }
        plan.outputs.push(output);
        if (plotBinding) {
          declare(plotBinding);
          immutable.add(plotBinding);
          plotRefs.set(plotBinding, index);
        }
        // Séries visíveis sem cor definida usam o tema do Eagle. As ocultas preservam a cor do Pine.
        const defaultColor = horizontal ? palette.get('gray') : output.hidden ? palette.get('blue') : undefined;
        const paint = panel ? undefined : field(value, 2, 'color') ?? (defaultColor ? constant(defaultColor) : undefined);
        body.push(stmt('output', { index, expr: series, end: paint }));
      } else if (name === 'fill') {
        if (indent || plan.panel || plan.fills.length >= 8) fail('Use até oito preenchimentos no escopo global de um indicador.');
        const from = plotRefs.get((field(value, 0, 'plot1') ?? field(value, 0, 'hline1'))?.name ?? '');
        const to = plotRefs.get((field(value, 1, 'plot2') ?? field(value, 1, 'hline2'))?.name ?? '');
        if (from === undefined || to === undefined || plan.outputs[from].horizontal !== plan.outputs[to].horizontal)
          fail('fill espera duas referências a plot ou duas referências a hline.');
        const kind = plan.outputs[from].horizontal ? 'hline' : 'plot';
        if (value.keys!.some(key => key && ![kind+'1', kind+'2', 'color', 'title', 'editable'].includes(key))) fail('Opção de fill sem suporte.');
        const index = plan.fills.length;
        plan.fills.push({ from, to });
        body.push(stmt('fill', { index, expr: field(value, 2, 'color') ?? constant('#4285f426') }));
      } else body.push(stmt('eval', { expr: value }));
    }
    return body;
  }
  try {
    plan.body = block(0, false);
    if (levels) {
      // O primeiro plot continua sendo a métrica principal mesmo quando o autor declara os níveis antes.
      const order = plan.outputs.map((_, i) => i).sort((a, b) => Number(!!plan.outputs[a].horizontal) - Number(!!plan.outputs[b].horizontal));
      plan.outputs = order.map(i => plan.outputs[i]);
      for (const statement of plan.body) if (statement.kind === 'output') statement.index = order.indexOf(statement.index!);
      for (const fill of plan.fills) {
        fill.from = order.indexOf(fill.from);
        fill.to = order.indexOf(fill.to);
      }
    }
    if (plan.timeframe && drawings) fail('Para desenhos no gráfico, use request.security em vez de intervalo fixo no indicador.');
    if (paintsBars && plan.panel) fail('Use barcolor somente em indicadores de gráfico.');
    if (!plan.outputs.length) {
      if ((!drawings && !paintsBars) || plan.panel) fail('Falta uma saída de gráfico ou painel.');
      plan.outputs.push({ label: plan.title ?? 'Desenhos', hidden: paintsBars });
      plan.overlay = true;
    }
    return plan;
  } catch (e) {
    fail('Linha ' + line + ' · ' + (e instanceof Error ? e.message : 'Sintaxe inválida.'));
  }
}

function field(node: Node, index: number, name: string) {
  const pos = node.keys!.indexOf(name);
  return pos !== -1 ? node.args[pos] : node.keys![index] ? undefined : node.args[index];
}
function textOf(node?: Node) {
  if (!node || typeof node.value !== 'string' || !node.value.trim() || node.value.length > 120) fail('Use um texto entre aspas de até 120 caracteres.');
  return node.value;
}
function numberOf(node?: Node): number {
  const n = node?.op === 'unary-' ? -Number(node.args[0].value) : Number(node?.value);
  if (!Number.isFinite(n) || !node || (typeof node.value !== 'number' && node.op !== 'unary-')) fail('Use um valor numérico.');
  return n;
}
function readParameter(call: Node, line: number, fallback: string, inputs: Parameter[], enums: Map<string, string[]>) {
  const first = field(call, 0, 'defval') ?? fail('Parâmetro sem valor inicial.');
  const title = field(call, 1, 'title');
  const label = title ? textOf(title) : fallback;
  const get = (key: string) => field(call, -1, key);
  const generic = call.name === 'input';
  const literal = first.op === 'unary-' ? first.args[0] : first;
  const type = !generic ? call.name!.slice(6) : first.op === 'name' ? 'source' : first.color ? 'color'
    : typeof first.value === 'boolean' ? 'bool' : typeof first.value === 'string' ? 'string'
    : literal.decimal ? 'float' : 'int';
  if (generic) call.name = 'input.' + type;
  const group = field(call, generic ? 4 : -1, 'group');
  const param: Parameter = { line, title: label, value: '', source: type === 'source', group: group ? textOf(group) : undefined };
  if (type === 'source') {
    if (!['open','high','low','close','volume','hl2','hlc3','ohlc4'].includes(first.name!)) fail('Fonte inválida.');
    param.value = first.name!;
    param.options = ['open','high','low','close','volume','hl2','hlc3','ohlc4'];
  } else if (type === 'enum') {
    param.value = textOf(first);
    param.options = get('options')?.args.map(textOf) ?? enums.get(param.value.split('.')[0]);
    if (!param.options?.includes(param.value)) fail('Seleção fora das opções do enum.');
    param.control = 'enum';
  } else if (type === 'symbol') {
    if (typeof first.value !== 'string') fail('Use texto para o ativo.');
    param.value = first.value;
    param.control = 'string';
  } else if (type === 'timeframe') {
    if (typeof first.value !== 'string') fail('Use texto para o intervalo.');
    param.value = first.value;
    param.control = 'string';
    const options = field(call, 2, 'options');
    if (options) {
      param.options = options.args.map(option => option.value === '' ? '' : textOf(option));
      if (!param.options.includes(param.value)) fail('Intervalo fora das opções.');
    }
  } else if (type === 'string' || type === 'color') {
    param.value = textOf(first);
    param.control = type;
    if (get('options')) param.options = get('options')!.args.map(textOf);
    if (param.options && !param.options.includes(param.value)) fail('Seleção fora das opções.');
  } else if (type === 'bool') {
    if (typeof first.value !== 'boolean') fail('Use true ou false.');
    param.value = String(first.value);
    param.control = 'bool';
  } else {
    const n = numberOf(first);
    param.value = String(n);
    const min = field(call, generic ? -1 : 2, 'minval'), max = field(call, generic ? -1 : 3, 'maxval'), step = field(call, generic ? -1 : 4, 'step');
    if (min) param.min = numberOf(min);
    if (max) param.max = numberOf(max);
    param.step = step ? numberOf(step) : type === 'int' ? 1 : 'any';
    if ((type === 'int' && !Number.isInteger(n)) || n < (param.min ?? -Infinity) || n > (param.max ?? Infinity) ||
      (param.step !== 'any' && param.step <= 0)) fail('Parâmetro fora dos limites.');
  }
  // Avaliar apenas o valor padrão, sem recalcular metadados para cada barra.
  call.args = [first];
  call.keys = [''];
  inputs.push(param);
}
