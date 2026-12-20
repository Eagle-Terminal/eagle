// Sintaxe de chamadas suportadas no editor. O interpretador só aceita parâmetros conhecidos.
export function fail(message: string): never { throw new Error(message); }

export function tokenize(raw: string): string[] {
  const tokens = raw.match(/\/\/.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[a-fA-F0-9]+|[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*|\d+(?:\.\d+)?|[<>=!]=|\S/g) ?? [];
  if (tokens.at(-1)?.startsWith('//')) tokens.pop();
  if (tokens.at(-1) === ';') tokens.pop();
  return tokens;
}

export function args(tokens: string[], keys: string[]) {
  if (tokens[1] !== '(' || tokens.at(-1) !== ')') fail('Confira os parênteses de ' + tokens[0] + '.');
  const result = new Map<string, string[]>();
  let start = 2;
  let depth = 0;
  let named = false;
  for (let i = 2; i < tokens.length; i++) {
    const token = tokens[i];
    if (depth === 0 && (token === ',' || token === ')')) {
      if (token === ')' && i !== tokens.length - 1) fail('Use um comando por linha.');
      const part = tokens.slice(start, i);
      let key = keys[result.size];
      if (part[1] === '=') {
        named = true;
        key = part.splice(0, 2)[0];
      } else if (named) fail('Indique o nome dos parâmetros seguintes.');
      if (!key || !keys.includes(key)) fail('Parâmetro não suportado em ' + tokens[0] + ' (' + (key ?? result.size + 1) + ').');
      if (!part.length || result.has(key)) fail('Parâmetro vazio ou repetido (' + key + ').');
      result.set(key, part);
      start = i + 1;
    } else if (token === '(') depth++;
    else if (token === ')') depth--;
  }
  if (depth) fail('Falta fechar um parêntese.');
  return (key: string) => result.get(key);
}

export function literal(part?: string[]) {
  if (part && part.length !== 1) fail('Esperado um valor simples.');
  return part?.[0];
}

export function quoted(part?: string[]) {
  let text: unknown;
  try { text = JSON.parse(literal(part) ?? ''); } catch { fail('Use texto entre aspas duplas.'); }
  if (typeof text !== 'string' || !text.trim() || text.length > 80) fail('Use um texto de 1 a 80 caracteres.');
  return text;
}

export const palette = new Map(Object.entries({
  aqua: '#00bcd4', blue: '#2962ff', black: '#363a45', gray: '#787b86', green: '#4caf50',
  lime: '#00e676', orange: '#ff9800', purple: '#9c27b0', red: '#f23645', teal: '#089981',
  white: '#ffffff', yellow: '#fdd835', fuchsia: '#e040fb', navy: '#311b92', maroon: '#880e4f',
  silver: '#b2b5be', olive: '#808000',
}));

export type PlotOptions = { title?: string; color?: string; width?: number; style?: 'line' | 'bars' | 'area' | 'circles';
  lineStyle?: 'dashed' | 'dotted'; hidden?: boolean; breakGaps?: boolean };

export function rgb(channels: unknown[]) {
  if (channels.length < 3 || channels.length > 4) fail('Use três canais RGB e transparência opcional.');
  if (channels.includes(null)) return null;
  return '#' + channels.map((channel, i) => {
    if (typeof channel !== 'number' || !Number.isFinite(channel)) fail('Canal de cor inválido.');
    const value = i === 3 ? 255 * (1 - channel / 100) : channel;
    return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
  }).join('');
}

export function withTransparency(color: unknown, transparency: unknown) {
  if (color === null || transparency === null) return null;
  if (typeof color !== 'string' || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(color) ||
      typeof transparency !== 'number' || !Number.isFinite(transparency)) fail('Cor ou transparência inválida.');
  const alpha = Math.round(255 * (100 - Math.min(100, Math.max(0, transparency))) / 100);
  return color.slice(0, 7) + alpha.toString(16).padStart(2, '0');
}
export function plotArgs(tokens: string[]) {
  const get = args(tokens, ['series', 'title', 'color', 'linewidth', 'style']);
  const series = get('series') ?? fail('Informe a série de plot.');
  const options: PlotOptions = {};
  if (get('title')) options.title = quoted(get('title'));
  const color = literal(get('color'));
  if (color) {
    options.color = /^#[a-fA-F0-9]{6}$/.test(color) ? color : color.startsWith('color.') && palette.get(color.slice(6)) || undefined;
    if (!options.color) fail('Cor não suportada. Use color.orange ou #RRGGBB.');
  }
  if (get('linewidth')) {
    options.width = Number(literal(get('linewidth')));
    if (!Number.isInteger(options.width) || options.width < 1 || options.width > 5) fail('Use linewidth entre 1 e 5.');
  }
  const style = literal(get('style'));
  if (style) {
    if (style === 'plot.style_line') options.style = 'line';
    else if (style === 'plot.style_columns' || style === 'plot.style_histogram') options.style = 'bars';
    else fail('Estilo de plot não suportado.');
  }
  return { series, options };
}

export type Parameter = {
  title: string; line: number; value: string; min?: number; max?: number; step?: number | 'any'; source: boolean;
  control?: 'bool' | 'string' | 'color' | 'enum'; group?: string; options?: string[];
};

export function readInput(tokens: string[], line: number, name: string): Parameter {
  const source = tokens[0] === 'input.source';
  const decimal = tokens[0] === 'input.float';
  const get = args(tokens, source ? ['defval', 'title'] : ['defval', 'title', 'minval', 'maxval', ...(decimal ? ['step'] : [])]);
  function numberText(key: string) {
    const part = get(key);
    if (!part) return;
    const raw = part.length === 2 && part[0] === '-' ? part.join('') : literal(part)!;
    if (!/^-?\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) fail('Número inválido em ' + key + '.');
    return raw;
  }
  const value = (decimal ? numberText('defval') : literal(get('defval'))) ?? fail('Falta o valor inicial de ' + name + '.');
  const title = get('title') ? quoted(get('title')) : name;
  if (decimal) {
    const min = get('minval') ? Number(numberText('minval')) : undefined;
    const max = get('maxval') ? Number(numberText('maxval')) : undefined;
    const step = get('step') ? Number(numberText('step')) : 'any';
    if ((min !== undefined && Number(value) < min) || (max !== undefined && Number(value) > max) ||
      (step !== 'any' && step <= 0)) fail('Confira os limites e o passo de input.float.');
    return { title, line, value, min, max, step, source };
  }
  const min = Number(literal(get('minval')) ?? 1);
  const max = Number(literal(get('maxval')) ?? 200);
  if (!source && (![min, max, Number(value)].every(Number.isInteger) || min < 1 || max > 200 ||
    Number(value) < min || Number(value) > max)) fail('Confira o período e os limites de input.int (1 a 200).');
  return { title, line, value, min, max, source };
}

export function setParameter(code: string, input: Parameter, value: string) {
  let base = 0;
  for (let i = 1; i < input.line; i++) {
    base = code.indexOf('\n', base) + 1;
    if (!base) return code;
  }
  // Localiza somente a chamada desta declaração, preservando comentários e recuos.
  const tokens: RegExpMatchArray[] = [];
  let depth = 0, pos = -1;
  for (const match of code.slice(base).matchAll(/\/\/.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[a-fA-F0-9]+|[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*|\d+(?:\.\d+)?|\S/g)) {
    const token = match[0];
    if (token.startsWith('//')) continue;
    tokens.push(match);
    if (token === '(' && ++depth === 1) {
      if (!/^input(?:\.\w+)?$/.test(tokens.at(-2)?.[0] ?? '')) return code;
      pos = tokens.length;
    }
    if (token === 'defval' && depth === 1) pos = tokens.length + 1;
    if (token === ')' && --depth === 0) break;
  }
  if (depth || pos < 0 || !tokens[pos]) return code;
  let end = pos;
  if (tokens[pos][0] === '-') end++;
  if (['color.rgb', 'color.new'].includes(tokens[pos][0])) {
    let nested = 0;
    do {
      end++;
      if (tokens[end]?.[0] === '(') nested++;
      if (tokens[end]?.[0] === ')') nested--;
    } while (tokens[end] && nested > 0);
  }
  if (!tokens[end]) return code;
  const raw = tokens.slice(pos, end + 1).map(t => t[0]).join('');
  if (raw !== input.value && !input.control && Number(raw) !== Number(input.value)) return code;
  if (input.control === 'string') value = JSON.stringify(value);
  if (input.control === 'color' && input.value.length === 9 && value.length === 7) value += input.value.slice(7);
  if (input.step === 'any' && raw.includes('.') && /^-?\d+$/.test(value)) value += '.0';
  return code.slice(0, base + tokens[pos].index!) + value + code.slice(base + tokens[end].index! + tokens[end][0].length);
}
