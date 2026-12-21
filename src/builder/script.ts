import type { Metric } from './model.ts';
import { parsePine, type Plan } from './pinePlan.ts';
import { isSeriesView, windowLength, type Widget, type PanelView } from './panel.ts';
import { args, fail, literal, plotArgs, quoted, readInput, tokenize, type Parameter, type PlotOptions } from './pine.ts';

export const sources = { open: 'Abertura', close: 'Fechamento', high: 'Máxima', low: 'Mínima', volume: 'Volume' };
export const methods = {
  sma: 'Média móvel simples', ema: 'Média móvel exponencial', change: 'Variação percentual',
  max: 'Máxima do período', min: 'Mínima do período', value: 'Valor atual',
};
export const MAX_PERIOD = 200;
export const MAX_BLOCKS = 8;
export const MAX_CODE = 100000;

type Method = Exclude<Metric['method'], 'value'> | 'delta' | 'rsi' | 'rma' | 'pineEma' | 'history';
const aliases = new Map<string, Method>([
  ['ta.sma', 'sma'], ['ta.ema', 'pineEma'], ['ta.highest', 'max'], ['ta.lowest', 'min'],
  ['ta.roc', 'change'], ['ta.change', 'delta'], ['ta.rsi', 'rsi'], ['ta.rma', 'rma'],
]);
type Operator = '+' | '-' | '*' | '/' | '>' | '<' | '>=' | '<=' | '==' | '!=';
const comparisons = new Set(['>', '<', '>=', '<=', '==', '!=']);
export type Expr =
  | { kind: 'runtime'; plan: Plan; index: number }
  | { kind: 'source'; source: Metric['source'] }
  | { kind: 'trueRange'; handleNa: boolean }
  | { kind: 'number'; value: number }
  | { kind: 'binary'; op: Operator; left: Expr; right: Expr }
  | { kind: 'call'; method: Method; arg: Expr; period: number };
export type Formula = { method: 'formula'; expr: Expr; title: string; widget?: Widget };
export type Output = Metric | Formula;
export type Plot = PlotOptions & { metric: Output };
export type ChartOptions = { overlay?: boolean; plots?: Plot[]; plan?: Plan };
type Program = { title?: string; inputs: Parameter[]; plan?: Plan } & (
  | ({ type: 'indicator'; metric: Output } & ChartOptions)
  | { type: 'panel'; blocks: (Output & { label: string; view?: PanelView })[] }
);
type Result = { program: Program; error?: never } | { error: string; program?: never };

function output(expr: Expr, title: string): Output {
  if (expr.kind === 'source') return { method: 'value', source: expr.source, period: 1 };
  if (expr.kind === 'call' && expr.arg.kind === 'source' && Object.hasOwn(methods, expr.method)) {
    return { method: expr.method as Metric['method'], source: expr.arg.source, period: expr.period };
  }
  return { method: 'formula', expr, title };
}

// As fórmulas simples mantêm a representação original. Scripts com estado usam uma árvore por barra.
export function compile(code: string): Result {
  if (typeof code !== 'string' || code.length > MAX_CODE) return { error: 'Limite de 100.000 caracteres.' };
  if (code.split('\n').some(line => line.length > 6000)) return { error: 'Limite de 6.000 caracteres por linha.' };
  // Preserva o formato dos indicadores, tabelas e painéis já salvos.
  const simple = code.length <= 6000 ? compileSimple(code) : undefined;
  if (simple?.program) return simple;
  if (simple && !needsRuntime(code)) return simple;
  try {
    const plan = parsePine(code);
    const { inputs, title, overlay } = plan;
    const outputs = plan.outputs.map(({ label, widget }, index): Formula => ({
      method: 'formula', title: label, expr: { kind: 'runtime', plan, index }, ...(widget && { widget }),
    }));
    if (plan.panel) return { program: { type: 'panel', title, inputs, plan,
      blocks: outputs.map((metric, i) => ({ ...metric, label: plan.outputs[i].label })) } };
    const plots = outputs.map((metric, i) => ({ ...plan.outputs[i], metric }));
    return { program: { type: 'indicator', title, inputs, metric: outputs[0], plots, overlay, plan } };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Sintaxe inválida.' };
  }
}

function needsRuntime(code: string) {
  let singleQuote = false;
  const clean = code.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/[^\n]*/g, token => {
    if (token.startsWith("'")) singleQuote = true;
    return ' ';
  });
  return singleQuote || /\b(?:matrix|map)\.|\b(?:ranking|watchlist|scatter|sparkline|columns|heatmap|distribution|historyTable|ta\.barssince|ta\.valuewhen|ta\.cum)\s*\(|^\s*(?:if\s+(?!barstate\.islast)|(?:for|while|switch|bool|string|color|const|enum|type|method)\s+|var\s+(?!table\s))/m.test(clean)
    || /\b(?:input\s*\(|input\.(?:timeframe|symbol)|timeframe\s*=|time(?:_close)?\b|request\.security|ta\.(?:mom|macd|bb|pivothigh|pivotlow|linreg|wma|vwma|correlation)|bgcolor|color\.rgb|plot\.style_(?:area|circles|linebr)|force_overlay|linefill\.)/.test(clean)
    || /\bta\.(?:dmi|supertrend|kc|kcw|stoch|wpr|cmo|mfi|cci|hma|highestbars|lowestbars|range|variance|dev|swma|rising|falling)\b/.test(clean)
    || /\b(?:hline\s*\(|plot\.linestyle_)/.test(clean)
    || /=>|[:+*/%-]=|\b(?:array|label|box|line|math|timeframe|syminfo)\.|\bbarstate\.(?:isrealtime|islastconfirmedhistory)\b|\?|[(,]\s*\n/.test(clean)
    || /\b(?:bar_index|last_bar_index|hl2|hlc3|ohlc4|barstate\.(?:isfirst|ishistory|isconfirmed)|alertcondition|plotshape|fill|display\.none|nz|na|input\.(?:bool|string|color|enum)|color\.new|ta\.(?:obv|stdev|sum|cross|crossover|crossunder))\b/.test(clean);
}

function compileSimple(code: string): Result {
  const names = new Map<string, Expr>();
  const tr: Expr = { kind: 'trueRange', handleNa: false };
  const trWithFallback: Expr = { kind: 'trueRange', handleNa: true };
  const blocks: (Output & { label: string; view?: PanelView })[] = [];
  const plots: Plot[] = [];
  const inputs: Parameter[] = [];
  let title: string | undefined;
  let declaredPanel = false;
  let overlay: boolean | undefined;
  let table: { name: string; rows: { label?: string; value?: Output }[] } | undefined;
  let lastBar = false;
  let line = 0;
  let budget = 512;
  try {
    for (const raw of code.split('\n')) {
      line++;
      let tokens = tokenize(raw);
      if (!tokens.length) continue;
      budget -= tokens.length;
      if (budget < 0) fail('O código excede o limite de 512 tokens.');
      if (['indicator', 'panel'].includes(tokens[0]) && tokens[1] === '(') {
        if (title || names.size || plots.length || blocks.length || table) fail('Declare indicator ou panel uma vez no início do código.');
        if (tokens[0] === 'panel') {
          title = quoted(args(tokens, ['title'])('title'));
          declaredPanel = true;
          continue;
        }
        const get = args(tokens, ['title', 'shorttitle', 'overlay']);
        title = quoted(get('title'));
        if (get('shorttitle')) quoted(get('shorttitle'));
        const flag = literal(get('overlay')) ?? 'false';
        if (!['true', 'false'].includes(flag)) fail('overlay deve ser true ou false.');
        overlay = flag === 'true';
        continue;
      }
      if (tokens.join(' ') === 'if barstate.islast') {
        if (!table || lastBar) fail('Use if barstate.islast antes das células da tabela.');
        lastBar = true;
        continue;
      }
      if (lastBar && (tokens[0] !== 'table.cell' || !/^\s/.test(raw))) fail('Após if barstate.islast, use table.cell com recuo.');
      if (tokens[0] === 'var' && tokens[1] !== '=') {
        if (!tokens.includes('table.new')) fail('var é aceito apenas na declaração de tabelas.');
        tokens.shift();
      }
      if (['int', 'float', 'table'].includes(tokens[0]) && tokens[2] === '=') tokens.shift();
      if (tokens[2] === 'table.new' && tokens[1] === '=') {
        if (table || plots.length || blocks.length) fail('Declare apenas uma tabela, sem plot ou metric.');
        const get = args(tokens.slice(2), ['position', 'columns', 'rows']);
        if (!/^position\.(top|middle|bottom)_(left|center|right)$/.test(literal(get('position')) ?? '')) fail('Posição inválida para a tabela.');
        const rows = Number(literal(get('rows')));
        if (literal(get('columns')) !== '2' || !Number.isInteger(rows) || rows < 1 || rows > MAX_BLOCKS) {
          fail('O painel aceita duas colunas e de uma a oito linhas.');
        }
        table = { name: tokens[0], rows: Array.from({ length: rows }, () => ({})) };
        continue;
      }
      let cell: { value?: Output } | undefined;
      if (tokens[0] === 'table.cell') {
        const get = args(tokens, ['table_id', 'column', 'row', 'text']);
        if (!table || literal(get('table_id')) !== table.name) fail('Tabela desconhecida.');
        const row = table.rows[Number(literal(get('row')))];
        const column = literal(get('column'));
        if (!row || (column !== '0' && column !== '1')) fail('Célula fora da tabela. Os índices começam em zero.');
        if (column === '0') {
          row.label = quoted(get('text'));
          continue;
        }
        const text = get('text') ?? [];
        if (text[0] !== 'str.tostring') fail('Use str.tostring(expressão) na segunda coluna.');
        const value = args(text, ['value'])('value') ?? fail('Falta o valor da célula.');
        tokens = ['cell', '(', ...value, ')'];
        cell = row;
      }
      let options: PlotOptions = {};
      if (tokens[0] === 'plot') {
        if (declaredPanel) fail('Use card ou gauge dentro de panel.');
        const parsed = plotArgs(tokens);
        options = parsed.options;
        tokens = ['plot', '(', ...parsed.series, ')'];
      }
      let i = 0;
      function take(expected?: string) {
        const token = tokens[i++];
        if (expected && token !== expected) fail('Esperado “' + expected + '”.');
        if (!token) fail('Expressão incompleta.');
        return token;
      }
      function periodNumber(allowZero = false) {
        const parameter = take();
        const variable = names.get(parameter);
        const period = variable?.kind === 'number' ? variable.value : Number(parameter);
        if (!Number.isInteger(period) || period < (allowZero ? 0 : 1) || period > MAX_PERIOD) fail('Período inválido. Use um inteiro até 200.');
        return period;
      }
      function atom(depth: number): Expr {
        if (depth > 24) fail('Expressão muito profunda.');
        const token = take();
        if (token === '(') {
          const result = expression(0, depth + 1);
          take(')');
          return result;
        }
        if (token === '-') return { kind: 'binary', op: '-', left: { kind: 'number', value: 0 }, right: atom(depth + 1) };
        if (/^\d/.test(token)) {
          const value = Number(token);
          if (!Number.isFinite(value)) fail('Número inválido.');
          return { kind: 'number', value };
        }
        if (Object.hasOwn(sources, token)) return { kind: 'source', source: token as Metric['source'] };
        if (token === 'ta.tr') {
          if (tokens[i] !== '(') return tr;
          take('(');
          const handleNa = take();
          if (handleNa !== 'true' && handleNa !== 'false') fail('Use true ou false em ta.tr.');
          take(')');
          return handleNa === 'true' ? trWithFallback : tr;
        }
        if (token === 'ta.atr') {
          take('(');
          const period = periodNumber();
          take(')');
          return { kind: 'call', method: 'rma', arg: trWithFallback, period };
        }
        const method = aliases.get(token) ?? (Object.hasOwn(methods, token) && token !== 'value' ? token as Method : undefined);
        if (method) {
          take('(');
          const arg = expression(0, depth + 1);
          let period = 1;
          if (method !== 'delta' || tokens[i] !== ')') {
            take(',');
            period = periodNumber();
          }
          take(')');
          return { kind: 'call', method, arg, period };
        }
        return names.get(token) ?? fail('Nome desconhecido “' + token + '”.');
      }
      function expression(min = 0, depth = 0): Expr {
        let left = atom(depth);
        if (tokens[i] === '[') {
          i++;
          left = { kind: 'call', method: 'history', arg: left, period: periodNumber(true) };
          take(']');
        }
        while (true) {
          const op = tokens[i] as Operator;
          const precedence = comparisons.has(op) ? 1 : op === '+' || op === '-' ? 2 : op === '*' || op === '/' ? 3 : 0;
          if (precedence <= min) return left;
          i++;
          const right = expression(precedence, depth + 1);
          left = { kind: 'binary', op, left, right };
        }
      }
      function gaugeLimit() {
        take(',');
        const negative = tokens[i] === '-';
        if (negative) take('-');
        const token = take();
        const variable = names.get(token);
        const n = (negative ? -1 : 1) * (variable?.kind === 'number' ? variable.value : Number(token));
        if (!Number.isFinite(n)) fail('Use limites numéricos em gauge.');
        return n;
      }
      const command = take();
      const panelOutput = command === 'metric' || ((command === 'card' || command === 'gauge' || isSeriesView(command)) && tokens[i] === '(');
      if (command === 'plot' || panelOutput || cell) {
        if (!cell && (table || (command === 'plot' ? blocks.length : plots.length))) fail('Separe gráficos e métricas em criações diferentes.');
        if (command === 'plot' && plots.length >= (title ? 4 : 1)) fail('Use indicator no início para desenhar até quatro séries.');
        take('(');
        let label = '';
        if (panelOutput) {
          if (blocks.length >= MAX_BLOCKS) fail('O painel aceita até oito métricas.');
          try { label = JSON.parse(take()); } catch { fail('Use aspas duplas no rótulo.'); }
          if (typeof label !== 'string' || !label.trim() || label.length > 80) fail('Use um rótulo de 1 a 80 caracteres.');
          take(',');
        }
        const start = i;
        const expr = expression();
        const expressionTitle = tokens.slice(start, i).join('');
        let widget: Widget | undefined;
        let view: PanelView | undefined;
        if (isSeriesView(command)) {
          const length = tokens[i] === ',' ? (take(','), periodNumber()) : 40;
          view = {kind:command, length:windowLength(length)};
        } else if (command === 'gauge') {
          const min = gaugeLimit();
          const max = gaugeLimit();
          if (min >= max || !Number.isFinite(max - min)) fail('O máximo de gauge deve ser maior que o mínimo.');
          view = { kind: 'gauge', min, max };
        } else if (command === 'card' && tokens[i] === '?') {
          if (expr.kind !== 'binary' || !comparisons.has(expr.op)) fail('Use uma comparação antes de “?”.');
          take('?');
          const yes = quoted([take()]);
          take(':');
          widget = { kind: 'status', yes, no: quoted([take()]) };
        }
        const metric: Output = widget ? { method: 'formula', expr, title: expressionTitle, widget } : output(expr, expressionTitle);
        take(')');
        if (cell) cell.value = metric;
        else if (panelOutput) blocks.push({ ...metric, label, ...(view && {view}) });
        else plots.push({ metric, ...options });
      } else {
        if (!/^[a-zA-Z_]\w*$/.test(command) || names.has(command) || Object.hasOwn(sources, command) ||
          Object.hasOwn(methods, command)) fail('Nome de variável inválido ou já utilizado.');
        take('=');
        if (['input.int', 'input.float', 'input.source'].includes(tokens[i])) {
          const parameter = readInput(tokens.slice(i), line, command);
          if (parameter.source && !Object.hasOwn(sources, parameter.value)) fail('Fonte de input.source inválida.');
          inputs.push(parameter);
          names.set(command, parameter.source ? { kind: 'source', source: parameter.value as Metric['source'] }
            : { kind: 'number', value: Number(parameter.value) });
          continue;
        }
        names.set(command, expression());
      }
      if (tokens[i] === ';') i++;
      if (i !== tokens.length) fail('Trecho inesperado “' + tokens[i] + '”. Use um comando por linha.');
    }
    if (table) {
      for (const [index, row] of table.rows.entries()) {
        if (!row.label && !row.value) continue;
        if (!row.label || !row.value) fail('Complete o rótulo e o valor da linha ' + index + ' da tabela.');
        blocks.push({ ...row.value, label: row.label });
      }
    }
    if (plots.length) return { program: { type: 'indicator', metric: plots[0].metric, plots, overlay, title, inputs } };
    if (blocks.length) return { program: { type: 'panel', blocks, title, inputs } };
    return { error: declaredPanel ? 'Adicione ao painel um card ou gauge.' : 'Use plot(expressão) ou metric("Rótulo", expressão).' };
  } catch (error) {
    return { error: 'Linha ' + line + ' · ' + (error instanceof Error ? error.message : 'Sintaxe inválida.') };
  }
}
